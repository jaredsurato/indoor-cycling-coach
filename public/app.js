import { sections as studioSections, duration as studioDuration, clamp, position as locate, clock } from './ride.js';
import { ThreeSecondAverage } from './telemetry.js';
import { connectHeartRate } from './heart-rate.js';
import { Trainer, supportedWatts } from './trainer.js';
import { Music, storeAction } from './music.js';
import { CoachVoice } from './voice.js';
import { lines, countdownCue } from './coach-lines.js';
import { initSeriesCard } from './series-card.js';
import { initNavigation } from './navigation.js';
import { seriesClasses } from './class-series.js';
import { initHistory } from './ride-history.js';
import { initAudioLevels } from './audio-levels.js';
import { RideGraph } from './ride-graph.js';
import { drawProfile, profileCeiling, showProfiles, showZoneKey } from './workout-profiles.js';

import { initWorkoutBuilder } from './workout-builder.js';
import { sharedWorkouts, saveSharedWorkout, browserWorkouts, saveBrowserWorkout } from './workout-store.js';
import { powerZone } from './power-zones.js';
import { parseZwo, maxFileBytes, targetPercent } from './zwo.js';

const studio = {name: 'The Switchback', description: 'Two climbs, a rolling flat and room to recover.',
  sections: studioSections, duration: studioDuration};
const trainerCheck = readWorkout(`<workout_file><name>1-minute ERG check</name>
  <description>Take 30 seconds to get on the bike and pedal easily. Keep a steady cadence as the target rises for 15 seconds, then eases for 15 seconds.</description>
  <workout><Warmup Duration="30" PowerLow="0.45" PowerHigh="0.45"/>
  <SteadyState Duration="15" Power="0.80"/><SteadyState Duration="15" Power="0.45"/></workout></workout_file>`, 'trainer-check.zwo');
const library = new Map([['studio', studio], ['trainer-check', trainerCheck]]);
let workout = studio, sections = studio.sections, duration = studio.duration;
let chartCeiling;
const position = time => locate(time, sections);
const el = id => document.getElementById(id);
const tell = message => { el('status').textContent = message; };
const musicTell = message => { el('musicStatus').textContent = message; };
const music = new Music(musicTell, section => {
  const here = position(timeNow());
  if (section.musicGroup && section.musicGroup === here.section.musicGroup) return section.musicGroup.end - here.start - here.within;
  return here.section === section ? section.seconds - here.within : 0;
}, renderNow);
let state = 'ready', trainer = null, liveRide = false, busy = false;
let showDetails = false, importing = false, sentPower = false;
let elapsed = 0, began = 0, base = 0, sectionIndex = 0, sentLoad = 0;
let rampBusy = false, rampTime = 0, enabledVoice = true, wakeLock = null;
let sample = {}, rpmAt = 0, driftStart = 0, lastHint = -60, stoodAt = null;
const measuredPower = new ThreeSecondAverage();
const demoPower = new ThreeSecondAverage();
const heartRate = new ThreeSecondAverage();
const rideGraph = new RideGraph(el('rideProfile'));
let lastDemoSecond = -1, monitor = null;
const navigation = initNavigation(() => {
  seriesCard.placeFeedback();
  render();
});
const seriesCard = initSeriesCard(async (selected, startNow = false) => {
  if (busy || importing || state === 'running' || state === 'paused') return;
  chooseWorkout(selected.seriesId);
  rememberSelection(selected.seriesId);
  navigation.go('ride');
  const ride = el('ride');
  if (startNow && !ride.disabled) {
    await start();
    if (state === 'running') ride.focus({preventScroll:true});
    return;
  }
  const control = !ftp || !ftpField.validity.valid ? ftpField : ride.disabled ? el('manageEquipment') : ride;
  control.scrollIntoView({block:'center'});
  control.focus({preventScroll:true});
});
const finishHistory = initHistory(seriesCard.refresh);
let recording = null, ridingSeconds = 0, graphBreak = 0, acknowledged = '';
const fired = new Set();
const ftpField = el('ftp');
const ftpKey = 'cycling-coach.ftp';
let ftp = null;
try {
  const saved = Number(localStorage.getItem(ftpKey));
  if (Number.isInteger(saved) && saved >= 1 && saved <= 1000) {
    ftp = saved;
    ftpField.value = saved;
  }
} catch { /* The setting still works for this ride. */ }

const usePower = () => ftp !== null && (!trainer || Boolean(trainer.powerRange));
function sectionWatts(section, within = 0) {
  return supportedWatts(ftp * targetPercent(section, within) / 100, trainer?.powerRange);
}

function importRequirement() {
  if (workout === studio) return '';
  if (workout.needsPower && !ftp) return 'Enter your FTP in watts to ride this workout.';
  if (workout.needsPower && trainer && !trainer.powerRange) return 'This workout needs an ERG-capable trainer.';
  if (workout.needsFree && trainer && !trainer.mode) return 'Free-ride steps need a trainer with grade or resistance control.';
  return '';
}

function cadenceText(section) {
  if (!section.rpm) return '';
  return [...new Set(section.rpm)].join('–');
}

const percentText = value => Number(value.toFixed(1)) + '% FTP';

function powerText(section, within = 0) {
  return ftp ? sectionWatts(section, within) + ' W' : percentText(targetPercent(section, within));
}

function planPowerTitle(section) {
  const start = powerText(section);
  const zone = powerZone(section.ftpPercent).label;
  if (section.endPercent === undefined || section.endPercent === section.ftpPercent) return start + ' · ' + zone;
  const end = powerText(section, section.seconds);
  const endZone = powerZone(section.endPercent).label;
  return start + ' → ' + end + ' · ' + (endZone === zone ? zone : zone.split(' ')[0] + ' → ' + endZone.split(' ')[0]);
}

function planPowerDetail(section) {
  if (workout === studio) return ftp ? sectionWatts(section) + ' W' : '';
  if (section.ftpPercent === null) return '';
  if (section.range) return section.range.map(n => Number(n.toFixed(1))).join('–') + '% FTP · ERG midpoint';
  if (!ftp) return '';
  const start = Number(section.ftpPercent.toFixed(1));
  return section.endPercent === undefined || section.endPercent === section.ftpPercent ?
    percentText(section.ftpPercent) : start + ' → ' + percentText(section.endPercent);
}

function ftpHelp() {
  if (!ftpField.validity.valid) return 'Enter a whole number from 1 to 1000 watts.';
  if (importRequirement()) return importRequirement();
  if (workout !== studio && !workout.needsPower) return 'Free ride. Choose your effort throughout this workout.';
  if (trainer && !trainer.mode && !ftp) return 'Enter your FTP to ride with this power-only trainer.';
  if (!ftp) return 'Optional. Enter your functional threshold power to set watt targets.';
  if (trainer && !trainer.powerRange) return 'Use the watts as a guide. This trainer uses resistance levels.';
  if (trainer) return 'ERG mode adjusts resistance to hold your target watts.';
  return 'These are your target watts. A compatible trainer can hold them in ERG mode.';
}
ftpField.addEventListener('input', () => {
  if (ftpField.validity.valid) {
    ftp = ftpField.value === '' ? null : ftpField.valueAsNumber;
    try {
      if (ftp === null) localStorage.removeItem(ftpKey);
      else localStorage.setItem(ftpKey, String(ftp));
    } catch { /* Storage may be disabled. */ }
  }
  rideGraph.setScale(ftp);
  render();
});
const timeNow = () => state === 'running' ? Math.min(duration,base + (performance.now()-began)/1000) : elapsed;
const newElement = (tag, text) => Object.assign(document.createElement(tag),{ textContent:text });

const preview = el('previewVoice');
const voice = new CoachVoice(
  speaking => applyAudio(speaking),
  () => { preview.textContent = 'Preview voice'; },
  tell
);
const applyAudio = initAudioLevels(music, voice);
function cue(text) {
  el('cue').textContent = text;
  if (enabledVoice) voice.play(text);
}
preview.onclick = () => {
  if (voice.active) { voice.stop(); return; }
  voice.play(sections[sectionIndex].cue);
  preview.textContent = 'Stop preview';
};
function render() {
  const running = state === 'running', paused = state === 'paused', complete = state === 'complete';
  const onRide = navigation.current === 'ride';
  const focused = onRide && running && !showDetails;
  const viewChanged = document.body.classList.contains('ride-focus') !== focused;
  document.body.classList.toggle('ride-focus', focused);
  el('studio').dataset.state = state;
  el('viewToggle').hidden = !running && !(paused && !onRide);
  el('viewToggle').textContent = focused ? 'Class details' : paused ? 'Ride paused' : 'Back to ride';
  el('workoutChoice').disabled = el('buildWorkout').disabled = el('importWorkout').disabled = busy || running || paused || importing;
  el('openClass').disabled = el('workoutChoice').disabled;
  el('setUpCheck').disabled = el('workoutChoice').disabled;
  el('prepareWorkout').disabled = el('workoutChoice').disabled || Boolean(workout.seriesId || workout === trainerCheck);
  const seriesAction = !ftp || !ftpField.validity.valid ? 'Set FTP to ride' :
    trainer && !trainer.powerRange ? 'Set up trainer' : trainer ? 'Start ride' : 'Start demo ride';
  seriesCard.setRideAction(seriesAction, el('workoutChoice').disabled);
  el('consoleTitle').textContent = focused ? workout.name : state === 'ready' ? 'Ride setup' : 'Ride console';
  if (viewChanged && focused) window.scrollTo(0, 0);
  const now = performance.now();
  preview.disabled = running || busy;
  ftpField.disabled = running || busy;
  el('ftpHint').textContent = ftpHelp();
  el('mode').textContent = trainer ? 'Live · ' + (trainer.device.name || 'KICKR') : liveRide ? 'Trainer offline' : 'Demo trainer';
  el('mode').classList.toggle('live',Boolean(trainer));
  el('connect').textContent = trainer ? 'Disconnect trainer' : 'Connect trainer';
  el('connect').disabled = busy || running;
  el('rideSensors').textContent = monitor ? 'Heart rate · ' + monitor.name : 'Heart rate · Unpaired';
  if (navigation.current === 'equipment') {
    const trainerName = trainer?.device.name || 'Smart trainer';
    const control = trainer?.powerRange ? 'ERG available' : 'Resistance control';
    el('trainerDevice').textContent = trainer ? trainerName + ' · ' + control : 'No trainer connected';
    const bpm = heartRate.read(now);
    el('heartDevice').textContent = monitor ? monitor.name + (bpm === null ? ' · Waiting for a reading' : ' · ' + bpm + ' bpm (3s avg)') : 'No monitor connected';
  }
  const rideTime = timeNow();
  el('time').textContent = clock(rideTime);
  const here = position(rideTime);
  const profile = el('rideProfile');
  profile.hidden = state === 'ready';
  if (!profile.hidden) {
    const zone = powerZone(targetPercent(here.section, here.within));
    const label = el('rideZone');
    label.hidden = !zone;
    if (zone && label.textContent !== zone.label) {
      label.textContent = zone.label;
      label.style.setProperty('--zone-color', zone.color);
    }
    el('rideMarker').style.left = (100 * rideTime / duration) + '%';
    profile.setAttribute('aria-valuenow', Math.floor(rideTime));
    profile.setAttribute('aria-valuetext', clock(rideTime) + ' of ' + clock(duration) + ' · ' + here.section.name + (zone ? ' · ' + zone.label : ''));
  }
  const sim = running && !trainer && !liveRide, section = sections[sectionIndex];
  const within = here.within;
  const showPowerTitle = !complete && workout !== studio && section.ftpPercent !== null;
  el('current').textContent = complete ? 'Ride finished' : showPowerTitle ? powerText(section, within) : section.name;
  el('currentType').textContent = showPowerTitle ? section.name : '';
  el('currentZone').textContent = showPowerTitle ? powerZone(targetPercent(section, within)).label : '';
  const sectionLeft = clock(Math.ceil(section.seconds - within));
  const cadence = cadenceText(section);
  const watts = ftp && section.ftpPercent !== null ? sectionWatts(section, within) : null;
  el('target').textContent = complete ? clock(elapsed) + ' ridden' : sectionLeft + ' left' + (cadence ? ' · ' + cadence + ' rpm' : '');
  el('sectionCount').textContent = 'Section ' + (sectionIndex + 1) + ' of ' + sections.length;
  el('sectionLeft').textContent = sectionLeft;
  const nextSection = sections[sectionIndex + 1];
  const nextPower = workout !== studio && nextSection && nextSection.ftpPercent !== null;
  el('sectionDestination').textContent = nextSection ? 'until ' + (nextPower ? powerText(nextSection) : nextSection.name) : 'until ride ends';
  el('nextType').textContent = nextPower ? nextSection.name : '';
  el('cadenceGoal').textContent = cadence ? 'Aim for ' + cadence : '';
  el('powerGoal').textContent = watts !== null && (!usePower() || workout !== studio) ? 'Aim for ' + watts + ' W' : '';
  const progress = el('progress');
  progress.max = focused ? section.seconds : duration;
  progress.value = focused ? within : rideTime;
  progress.setAttribute('aria-label', focused ? 'Section progress' : 'Class progress');
  el('rpm').textContent = sim ? Math.round((section.rpm ? (section.rpm[0]+section.rpm[1])/2 : 85) + 2*Math.sin(timeNow()/4)) : rpmAt && now-rpmAt<5500 ? Math.round(sample.rpm) : '—';
  const second = Math.floor(rideTime);
  if (sim && second !== lastDemoSecond) {
    const target = watts ?? (65 + (section.load ?? 3) * 14);
    demoPower.add(Math.max(0, target + 5 * Math.sin(rideTime / 3)), now);
    lastDemoSecond = second;
  }
  const powerReading = (sim ? demoPower : measuredPower).read(now);
  const heartReading = heartRate.read(now);
  el('watts').textContent = powerReading ?? '—';
  el('bpm').textContent = heartReading ?? '—';
  if (running && second !== rideGraph.second) {
    rideGraph.record(rideTime, powerReading, heartReading, ftp);
    recording?.samples.push([second, powerReading === null ? null : Math.max(0, powerReading), heartReading, ftp, graphBreak]);
    graphBreak = 0;
  }
  const checkStatus = el('trainerCheckStatus');
  checkStatus.hidden = !workout.reportsErgCommands || state === 'ready';
  if (!checkStatus.hidden) {
    const command = acknowledged || 'Demo · no trainer command';
    checkStatus.textContent = command + ' · Measured ' + (powerReading ?? '—') + ' W';
  }
  el('ride').textContent = running ? 'Ⅱ  Pause ride' : paused ? '▶  Resume ride' : complete ? '↻  New ride' : trainer ? '▶  Start ride' : '▶  Start demo ride';
  const missingFtp = trainer && !trainer.mode && !ftp;
  el('ride').disabled = busy || importing || (paused && liveRide && !trainer) || (!running && !complete && (!ftpField.validity.valid || missingFtp || Boolean(importRequirement())));
  el('end').hidden = !(paused || running);
  el('end').disabled = busy;
  el('summaryLink').hidden = !complete;
  el('next').disabled = busy || !running || sectionIndex >= sections.length-1;
  const freeRide = section.ftpPercent === null;
  const powerControl = usePower() && !freeRide;
  el('loadLabel').textContent = freeRide ? 'Free ride' : powerControl || workout !== studio ? 'Target power' : 'Resistance';
  el('load').textContent = freeRide ? 'Choose your effort' : powerControl ? watts + ' W · ' + Math.round(watts * 100 / ftp) + '% FTP' :
    workout !== studio ? powerText(section, within) : 'Level ' + section.load + ' / 10';
  if (watts !== null && !powerControl && !complete) el('target').textContent += ' · Aim for ' + watts + ' W';
  updatePlan(complete);

}
let lastPlan = {};

function revealPlanRow(list, row) {
  if (!list.clientHeight || !row) return;
  const top = row.offsetTop - list.scrollTop;
  if (top < 0) list.scrollTop = row.offsetTop;
  else if (top + row.offsetHeight > list.clientHeight) list.scrollTop += top + row.offsetHeight - list.clientHeight;
}

function makePlanRow(section, index) {
  const row = document.createElement('li');
  const number = newElement('span', String(index + 1).padStart(2, '0'));
  number.className = 'index';
  const info = document.createElement('div');
  const powerFirst = workout !== studio && section.ftpPercent !== null;
  const title = powerFirst ? planPowerTitle(section) : section.name;
  const rpm = cadenceText(section);
  const meta = newElement('div', [powerFirst && section.name, rpm && rpm + ' rpm',
    workout === studio && (section.vibe === 'Climb' ? 'Optional standing' : 'Seated')].filter(Boolean).join(' · '));
  meta.className = 'sectionMeta';
  const power = newElement('div', planPowerDetail(section));
  power.className = 'planPower';
  power.hidden = !power.textContent;
  info.append(newElement('b', title), meta, power);
  row.append(number, info, newElement('time', clock(section.seconds)));
  return row;
}

function updatePlan(complete) {
  const list = el('plan');
  const riding = state === 'running' || state === 'paused';
  const visibleRidePlan = riding && navigation.current === 'ride' && !document.body.classList.contains('ride-focus');
  const rebuilt = lastPlan.workout !== workout || lastPlan.ftp !== ftp || lastPlan.trainer !== trainer;
  const long = sections.length > 6;
  el('followSection').hidden = !long || !riding;
  if (!rebuilt && lastPlan.index === sectionIndex && lastPlan.complete === complete &&
      lastPlan.visibleRidePlan === visibleRidePlan) return;

  const previous = list.children[lastPlan.index];
  const wasInView = previous && previous.offsetTop < list.scrollTop + list.clientHeight &&
    previous.offsetTop + previous.offsetHeight > list.scrollTop;
  if (rebuilt) {
    const savedScroll = lastPlan.workout === workout ? list.scrollTop : 0;
    list.classList.toggle('scroll-plan', long);
    if (long) list.tabIndex = 0;
    else list.removeAttribute('tabindex');
    list.replaceChildren(...sections.map(makePlanRow));
    list.scrollTop = savedScroll;
  } else if (previous) {
    previous.classList.remove('active');
    previous.removeAttribute('aria-current');
  }

  const current = list.children[sectionIndex];
  if (!complete) {
    current.classList.add('active');
    current.setAttribute('aria-current', 'step');
    if (long && visibleRidePlan && (!lastPlan.visibleRidePlan || (lastPlan.index !== sectionIndex && wasInView))) {
      revealPlanRow(list, current);
    }
  }
  if (state === 'ready' && lastPlan.complete) list.scrollTop = 0;
  lastPlan = {workout, ftp, trainer, complete, index: sectionIndex, visibleRidePlan};
}

el('followSection').onclick = () => {
  const list = el('plan');
  revealPlanRow(list, list.children[sectionIndex]);
  list.focus({preventScroll: true});
};

async function keepAwake() {
  try { const lock = await navigator.wakeLock?.request('screen'); if (state === 'running') wakeLock = lock; else await lock?.release(); } catch {}
}
function stopClock() {
  ridingSeconds += Math.min(duration - base, (performance.now() - began) / 1000);
  elapsed = timeNow(); state = 'paused';
  graphBreak = 3;
  rideGraph.breakLines();
  demoPower.clear(); lastDemoSecond = -1;
  voice.stop(); music.pause(); driftStart = 0;
  wakeLock?.release().catch(() => {}); wakeLock = null;
}
function trainerLost(message) {
  if (state === 'running') stopClock();
  trainer?.close(); trainer = null; sample = {}; rpmAt = 0; measuredPower.clear();
  el('trainerPairStatus').textContent = message;
  tell(message); render();
}
async function pair() {
  busy = true; render();
  const status = el('trainerPairStatus');
  try {
    if (trainer) {
      trainer.close(); trainer = null; rpmAt=0; measuredPower.clear();
      status.textContent = 'Trainer disconnected.';
      tell(status.textContent);
      return;
    }
    status.textContent = 'Choose your Bluetooth trainer.';
    const device = new Trainer(data => {
      if (trainer !== device) return;
      if (data.rpm !== undefined) rpmAt = performance.now();
      if (data.watts !== undefined) measuredPower.add(data.watts);
      Object.assign(sample,data);
    }, () => { if (trainer === device) trainerLost('Trainer disconnected. Reconnect to resume.'); });
    await device.connect();
    trainer = device; sentLoad = 0;
    status.textContent = 'Trainer connected.';
    tell('Trainer connected.');
  } catch (e) {
    status.textContent = e.name === 'NotFoundError' ? 'No trainer selected. Wake your trainer and try again.' : e.message;
    tell(status.textContent);
  }
  finally { busy=false; render(); }
}
function enterSection(index) {
  sectionIndex = index; stoodAt = null; driftStart = 0; lastHint = -60; fired.clear();
  const s = sections[index]; cue(s.cue);
  music.select(s); renderNow();
}
async function sendWatts(device, watts) {
  if (!workout.reportsErgCommands) return device.setPower(watts);
  acknowledged = 'Requesting ' + watts + ' W';
  render();
  try {
    await device.setPower(watts);
    acknowledged = 'Trainer accepted ' + watts + ' W';
  } catch (error) {
    acknowledged = 'Unconfirmed request for ' + watts + ' W';
    throw error;
  }
}
async function start() {
  voice.stop();
  if (enabledVoice) voice.unlock();
  const fresh = state === 'ready';
  busy=true; render();
  const device=trainer;
  try {
    let initial = 0;
    if (device) {
      await device.start();
      const here = position(elapsed);
      sentPower = usePower() && here.section.ftpPercent !== null;
      if (sentPower) {
        initial = workout === studio ? supportedWatts(Math.min(ftp * 0.35, sectionWatts(here.section)), device.powerRange) :
          sectionWatts(here.section, here.within);
        await sendWatts(device, initial);
      } else await device.setLoad(0);
      if (trainer !== device) throw new Error('Trainer disconnected.');
    }
    if (document.hidden) {
      if (device) await device.rest();
      tell('Keep the ride tab open, then start when ready.');
      return;
    }
    if (fresh) {
      recording = {id:crypto.randomUUID(), started:new Date().toISOString(), demo:!device, samples:[]};
      if (workout.seriesId) {
        recording.seriesId = workout.seriesId;
        recording.seriesWeekly = Number(el('seriesFrequency').value);
      }
      ridingSeconds = 0;
    } else if (!device && recording) recording.demo = true;
    liveRide = Boolean(device);
    showDetails = false;
    base = elapsed; began = performance.now(); state = 'running'; sentLoad=initial; rampTime=performance.now();
    tell(''); keepAwake();
    if (fresh) enterSection(0);
    else if (position(elapsed).index !== sectionIndex) enterSection(position(elapsed).index);
    else { cue(lines.resume); music.select(sections[sectionIndex]); }
  } catch (e) { trainerLost(e.message); }
  finally { busy=false; render(); }
}
async function stop(finish = false) {
  if (busy) return;
  const wasRunning = state === 'running';
  if (wasRunning) stopClock();
  busy=true; render();
  let restError = '';
  try { if (trainer && wasRunning) await trainer.rest(); }
  catch (e) { restError = ' Could not confirm the trainer paused. ' + e.message; trainerLost(restError); }
  if (finish) {
    voice.stop();
    state='complete'; liveRide=false; music.reset(); renderNow();
    el('cue').textContent = elapsed >= duration ? 'Class complete. Thanks for riding.' : 'Ride ended at ' + clock(elapsed) + '.';
  }
  if (finish && recording) {
    const sectionsForGraph = sections.map(({seconds, name, ftpPercent, endPercent}) =>
      ({seconds, name, ftpPercent, endPercent}));
    if (recording.seriesId) {
      recording.seriesComplete = elapsed >= duration && ridingSeconds >= duration - 0.01;
    }
    finishHistory({...recording, name:workout.name.slice(0,300), seconds:Math.min(duration,Math.round(ridingSeconds)),
      ftp, sections:sectionsForGraph});
    recording = null;
    navigation.go('history');
  }
  tell((finish ? 'Ride finished.' : 'Ride paused.') + restError);
  busy=false; render();
}
function reset() {
  recording = null; graphBreak = 0; acknowledged = '';
  state='ready'; elapsed=base=sectionIndex=0; liveRide=false;
  rideGraph.reset(workout, workout.seriesId || workout === trainerCheck ? profileCeiling([workout]) : chartCeiling, ftp);
  el('cue').textContent=sections[0].cue; tell(''); render();
}
async function ramp() {
  const device = trainer;
  if (!device || rampBusy) return;
  if (workout !== studio) {
    const here = position(timeNow());
    const power = here.section.ftpPercent !== null;
    const target = power ? sectionWatts(here.section, here.within) : 0;
    if (power === sentPower && target === sentLoad) return;
    rampBusy = true;
    try {
      if (power) await sendWatts(device, target);
      else await device.setLoad(0);
      if (device === trainer) { sentLoad = target; sentPower = power; }
    } catch (e) { if (device === trainer) trainerLost(e.message + ' Reconnect before resuming.'); }
    finally { rampBusy = false; }
    return;
  }
  if (performance.now()-rampTime < 1200) return;
  const power = usePower();
  const target = power ? sectionWatts(sections[sectionIndex]) : sections[sectionIndex].load;
  if (target === sentLoad) return;
  const step = power ? Math.max(device.powerRange.step, Math.round(ftp * 0.05)) : 1;
  const next = sentLoad + clamp(target - sentLoad, -step, step);
  rampBusy=true; rampTime=performance.now();
  try {
    if (power) await device.setPower(next);
    else await device.setLoad(next);
    if (trainer === device) sentLoad = power ? supportedWatts(next, device.powerRange) : next;
  }
  catch (e) { if (trainer === device) trainerLost(e.message + ' Reconnect before resuming.'); }
  finally { rampBusy=false; }
}
function tick() {
  if (state !== 'running') { render(); return; }
  const t = timeNow();
  if (t >= duration) { stop(true); return; }
  const {index,section,within} = position(t);
  if (index !== sectionIndex) enterSection(index);
  const remaining = section.seconds - within;
  const chorus = music.current?.chorus ?? music.current?.autoChorus;
  const chorusDue = chorus != null && music.audio.currentTime >= chorus && music.audio.currentTime < chorus+2;
  const secondsLeft = Math.ceil(remaining);
  const countdown = countdownCue(sections[index+1], secondsLeft);
  if (countdown && (workout === studio || within >= 4) && !fired.has(secondsLeft)) {
    fired.add(secondsLeft); cue(countdown);
  } else if (section.vibe === 'Climb' && within >= 20 && remaining > 55 && !fired.has('stand') && (chorusDue || within >= 60)) {
    fired.add('stand'); stoodAt=t; cue(lines.stand);
  } else if (stoodAt !== null && t-stoodAt >= 20) {
    stoodAt=null; cue(lines.sit);
  } else if (section.rpm && trainer && rpmAt && performance.now()-rpmAt < 5000 && sample.rpm > 0 && remaining > 35 && within > 20) {
    const low = sample.rpm < section.rpm[0]-4, high = sample.rpm > section.rpm[1]+4;
    if (!low && !high) driftStart=0;
    else if (!driftStart) driftStart=t;
    else if (t-driftStart > 14 && t-lastHint > 60 && !voice.active && stoodAt === null) {
      lastHint=t; driftStart=0;
      cue(low ? lines.faster : lines.slower);
    }
  } else driftStart=0;
  ramp(); render();
}
el('ride').onclick = () => state === 'running' ? stop() : state === 'complete' ? reset() : start();
el('connect').onclick=pair;
const heartButton = el('heartConnect');
function clearMonitor(message) {
  monitor = null;
  heartRate.clear();
  graphBreak |= 2;
  rideGraph.heart.breakLine();
  el('heartMetric').hidden = true;
  heartButton.textContent = 'Connect heart-rate monitor';
  el('heartStatus').textContent = message;
}
heartButton.onclick = async () => {
  if (monitor) {
    monitor.disconnect();
    clearMonitor('Heart-rate monitor disconnected.');
    return;
  }
  heartButton.disabled = true;
  el('heartStatus').textContent = 'Choose your Bluetooth heart-rate monitor.';
  try {
    monitor = await connectHeartRate(bpm => {
      if (bpm === null) heartRate.clear();
      else heartRate.add(bpm);
    }, () => {
      clearMonitor('Heart-rate monitor disconnected. Connect again to see BPM.');
      el('heartMetric').hidden = false;
      el('bpm').textContent = '—';
      el('heartSignal').textContent = 'Disconnected';
    });
    heartButton.textContent = 'Disconnect heart-rate monitor';
    el('heartMetric').hidden = false;
    el('heartSignal').textContent = '';
    el('heartStatus').textContent = 'Connected to ' + monitor.name + '.';
  } catch (error) {
    clearMonitor(error.name === 'NotFoundError'
      ? 'No monitor selected. Wake your sensor and check that it supports Bluetooth heart rate.'
      : error.message);
  } finally { heartButton.disabled = false; render(); }
};
el('viewToggle').onclick = () => {
  if (navigation.current !== 'ride') {
    showDetails = false;
    navigation.go('ride');
    return;
  }
  showDetails = !showDetails;
  render();
  window.scrollTo(0, 0);
};
el('next').onclick=() => { const p=position(timeNow()); if (p.index>=sections.length-1) return; ridingSeconds += (performance.now()-began)/1000; graphBreak=3; rideGraph.breakLines(); base=p.start+p.section.seconds; began=performance.now(); tick(); };
el('end').onclick=() => stop(true);
el('voice').onclick=() => {
  enabledVoice=!enabledVoice; el('voice').textContent=enabledVoice ? 'Voice on' : 'Voice off';
  el('voice').setAttribute('aria-pressed',String(enabledVoice));
  if (!enabledVoice) voice.stop(); else if (state === 'running') cue(el('cue').textContent);
};
document.addEventListener('visibilitychange',() => {
  if (!document.hidden) return;
  if (state === 'running') stop();
  else voice.stop();
});
window.addEventListener('pagehide',() => {
  if (monitor) { monitor.disconnect(); clearMonitor(''); }
  if (state === 'running') { stopClock(); trainer?.close(); }
});
el('prepareWorkout').onclick = () => navigation.go('ride');

function renderNow() {
  const now = el('now'); now.replaceChildren();
  if (!music.current) return;
  now.append(newElement('strong','Current track · ' + music.current.name));
  if (music.audio.paused && state==='running') {
    const btn=newElement('button','Resume music'); btn.onclick=() => music.play(); now.append(btn);
  }
}
function editLabel(title, input, row) {
  const label=newElement('label',title); label.append(input); row.append(label);
}
function renderLibrary() {
  const list=el('tracks'); list.replaceChildren();
  for (const track of music.tracks) {
    const row=document.createElement('div'); row.className='track';
    const title=newElement('strong',track.name);
    row.append(title);
    const bpm=document.createElement('input'); bpm.type='number'; bpm.min=40; bpm.max=300; bpm.value=track.bpm || ''; bpm.placeholder='BPM';
    const vibe=document.createElement('select');
    for (const name of ['Any','Easy','Drive','Climb']) vibe.add(new Option(name === 'Easy' ? 'Easy (skip in class)' : name, name));
    vibe.value=track.vibe;
    const chorus=document.createElement('input'); chorus.type='number'; chorus.min=0; chorus.step=1; chorus.value=track.chorus ?? ''; chorus.placeholder=track.autoChorus != null ? String(Math.round(track.autoChorus)) : 'sec';
    if (track.duration) chorus.max=Math.max(0,Math.ceil(track.duration)-1);
    chorus.title='Chorus starts this many seconds into the song. Leave blank to use the estimate.';
    editLabel('BPM',bpm,row); editLabel('Mood',vibe,row); editLabel('Chorus (s)',chorus,row);
    const save=async () => {
      if (!bpm.reportValidity() || !chorus.reportValidity()) return;
      Object.assign(track,{bpm:Number(bpm.value),vibe:vibe.value,chorus:chorus.value==='' ? null : Number(chorus.value)});
      if (state === 'running') {
        if (music.current === track && track.vibe === 'Easy') music.select(sections[sectionIndex], true);
        else if (!music.current && track.vibe !== 'Easy') music.select(sections[sectionIndex]);
      }
      try { await storeAction('put',track); } catch { musicTell('Edits apply to this session. Browser storage is unavailable.'); }
    };
    bpm.onchange=vibe.onchange=chorus.onchange=save;
    const remove = newElement('button','Remove');
    remove.setAttribute('aria-label','Remove ' + track.name);
    remove.onclick = async () => {
      remove.disabled = true;
      try {
        await music.remove(track);
        if (music.current === track) {
          music.reset();
          if (state === 'running') music.select(sections[sectionIndex]);
          renderNow();
        }
        renderLibrary();
      } catch (err) { musicTell(err.message); remove.disabled = false; }
    };
    row.append(remove); list.append(row);
  }
}
el('import').onclick=()=>el('files').click();
el('files').onchange=async e => {
  const files=[...e.target.files]; if(!files.length) return;
  el('import').disabled=true;
  let context;
  const errors=[];
  try {
    context=new AudioContext();
    for (const [i,file] of files.entries()) {
      musicTell('Reading song ' + (i+1) + ' of ' + files.length + '…');
      try { await music.add(file,context); } catch(err) { errors.push(file.name + ' — ' + err.message); }
    }
    renderLibrary();
    musicTell(errors.length ? errors.join(' · ') : music.tracks.length + ' tracks ready. Adjust tempo or mood below.');
    if (state==='running' && !music.current) { music.select(sections[sectionIndex]); renderNow(); }
  } catch(err) { musicTell(err.message); }
  finally { if(context) await context.close(); e.target.value=''; el('import').disabled=false; }
};
const selectedKey = 'cycling-coach.selected-workout';
function readWorkout(xml, filename) {
  const imported = parseZwo(xml, filename);
  imported.reportsErgCommands = /\b(?:erg|trainer)[ -]+(?:check|test)\b/i.test(imported.name);
  imported.needsPower = imported.sections.some(s => s.ftpPercent !== null);
  imported.needsFree = imported.sections.some(s => s.ftpPercent === null);
  return {...imported, xml};
}
function chooseWorkout(id) {
  voice.stop();
  workout = library.get(id) ?? seriesClasses.get(id);
  sections = workout.sections;
  duration = workout.duration;
  el('rideProfile').setAttribute('aria-valuemax', duration);
  el('profileDuration').textContent = clock(duration);
  el('rideFreeKey').hidden = !workout.needsFree;
  const length = duration % 60 ? clock(duration) : duration / 60 + ' min';
  el('workoutCards').querySelectorAll('input').forEach(radio => { radio.checked = radio.value === id; });
  el('className').textContent = workout.name;
  el('pickedName').textContent = workout.seriesId || workout === trainerCheck ? 'Choose a workout above' : workout.name;
  el('setupProfile').replaceChildren(drawProfile(workout, profileCeiling([workout]), 'setup-free'));
  el('classDescription').textContent = workout.description;
  el('planTime').textContent = length;
  el('studioDuration').textContent = ' / ' + clock(duration);
  el('rideDuration').textContent = 'of ' + clock(duration);
  el('workoutStatus').textContent = workout.textCues ? 'This file includes text notes. The coach uses Cycling Coach cues during the ride.' : '';
  reset();
}
function rememberSelection(id) {
  try { localStorage.setItem(selectedKey, id); } catch { /* Current selection still works. */ }
}
el('workoutChoice').onchange = event => {
  if (event.target.name !== 'workout' || event.currentTarget.disabled) return;
  chooseWorkout(event.target.value);
  rememberSelection(event.target.value);
};
el('checkProfile').replaceChildren(drawProfile(trainerCheck, profileCeiling([trainerCheck]), 'erg-check-profile'));
el('setUpCheck').onclick = () => {
  chooseWorkout('trainer-check');
  rememberSelection('trainer-check');
  navigation.go('ride');
};
async function storeWorkout(xml, filename, {allowSessionOnly = false} = {}) {
  const item = readWorkout(xml, filename);
  let id = [...library].find(([, saved]) => saved.xml === xml)?.[0];
  let notice = 'Saved to the shared library on this Mac.';
  try {
    const sharedId = await saveSharedWorkout(xml, filename);
    if (id && id !== sharedId) library.delete(id);
    id = sharedId;
  } catch {
    id ??= crypto.randomUUID();
    try {
      saveBrowserWorkout(id, xml, filename);
      notice = 'Saved in this browser only. Open it again with the Mac server running to copy this workout to disk.';
    } catch {
      if (!allowSessionOnly) throw new Error('Could not save the workout. Your draft is still open. Try again when the Mac server is available.');
      notice = 'This workout is available for this visit only. Keep the original ZWO file.';
    }
  }
  library.set(id, item);
  renderProfiles(id);
  chooseWorkout(id);
  rememberSelection(id);
  el('workoutStatus').textContent = [notice, el('workoutStatus').textContent].filter(Boolean).join(' ');

}

initWorkoutBuilder(async (xml, filename) => {
  importing = true; render();
  try { await storeWorkout(xml, filename); }
  finally { importing = false; render(); }
});
el('importWorkout').onclick = () => el('zwoFile').click();
el('zwoFile').onchange = async event => {
  const input = event.target, file = input.files[0];
  if (!file || busy || importing || state === 'running' || state === 'paused') return;
  importing = true; render();
  try {
    if (!/\.zwo$/i.test(file.name)) throw new Error('Choose a file with the .zwo extension.');
    if (file.size > maxFileBytes) throw new Error('Choose a ZWO file of 512 KB or less.');
    const xml = await file.text();
    await storeWorkout(xml, file.name, {allowSessionOnly: true});
  } catch (e) { el('workoutStatus').textContent = file.name + ' — ' + e.message; }
  finally { importing = false; input.value = ''; render(); }
};
function renderProfiles(id) {
  const workouts = new Map(library);
  workouts.delete('trainer-check');
  chartCeiling = profileCeiling(workouts);
  showProfiles(el('workoutCards'), workouts, id, chartCeiling);
  el('freeRideKey').hidden = ![...workouts.values()].some(item => item.needsFree);
}
async function loadWorkouts() {
  let sharedAvailable = false;
  let selected = 'studio', unreadable = 0, pending = 0, migrated = 0;
  let localRecords = [];
  try {
    selected = localStorage.getItem(selectedKey) ?? 'studio';
    const local = browserWorkouts();
    localRecords = local.records;
    unreadable = local.unreadable;
  } catch { /* The shared library also works with browser storage disabled. */ }

  const byXml = new Map();
  try {
    for (const {id, xml, filename} of await sharedWorkouts()) {
      try {
        library.set(id, readWorkout(xml, filename));
        byXml.set(xml, id);
      } catch { unreadable++; }
    }
    sharedAvailable = true;
  } catch { /* Keep existing browser imports available while the server is offline. */ }

  for (const record of localRecords) {
    let id = byXml.get(record.xml);
    if (!id) {
      let item;
      try { item = readWorkout(record.xml, record.filename); }
      catch { unreadable++; continue; }
      id = record.id;
      if (sharedAvailable) {
        try { id = await saveSharedWorkout(record.xml, record.filename); migrated++; }
        catch { pending++; }
      }
      library.set(id, item);
      byXml.set(record.xml, id);
    }
    if (selected === record.id) selected = id;
  }
  if (!library.has(selected) && !seriesClasses.has(selected)) selected = 'studio';
  renderProfiles(selected);
  chooseWorkout(selected);
  rememberSelection(selected);
  const notes = [];
  if (!sharedAvailable) notes.push('Shared library unavailable. Open this page with the Mac server running to load workouts from disk.');
  if (migrated) notes.push('Copied ' + migrated + (migrated === 1 ? ' workout' : ' workouts') + ' to the shared library on this Mac.');
  if (pending) notes.push('Some workouts are still in this browser only. Reload to retry the copy.');
  if (unreadable) notes.push('Some stored workouts could not be read.');
  el('workoutStatus').textContent = [...notes, el('workoutStatus').textContent].filter(Boolean).join(' ');
}
showZoneKey(el('zoneKey'));
importing = true;
renderProfiles('studio');
chooseWorkout('studio');
loadWorkouts().finally(() => { importing = false; render(); });
const ready=music.load().then(() => {
  renderLibrary();
  if (state === 'running' && !music.current) { music.select(sections[sectionIndex]); renderNow(); }
}).catch(()=> musicTell('Browser storage unavailable. You can still ride.'));
el('import').disabled=true; ready.finally(()=>{ el('import').disabled=false; });
setInterval(tick,300);
