import { clock } from './ride.js';
import { powerZone, zones } from './power-zones.js';
import { drawProfile, profileCeiling } from './workout-profiles.js';

export function rideStats(samples) {
  let watts = 0, bpm = 0, powerCount = 0, heartCount = 0;
  const secondsInZone = Array(zones.length).fill(0);
  for (const [, power, heart, ftp] of samples) {
    if (power !== null) {
      watts += power;
      powerCount++;
      if (ftp) secondsInZone[zones.indexOf(powerZone(100 * power / ftp))]++;
    }
    if (heart !== null) { bpm += heart; heartCount++; }
  }
  return {power: powerCount ? Math.round(watts / powerCount) : null,
    heart: heartCount ? Math.round(bpm / heartCount) : null, secondsInZone};
}

function historyGraph(ride) {
  const duration = ride.sections.reduce((total, section) => total + section.seconds, 0);
  const workout = {duration, sections:ride.sections};
  const ceiling = profileCeiling([workout]);
  const maxima = [ride.ftp ? ride.ftp * ceiling / 100 : 250, 200];
  for (const row of ride.samples) {
    maxima[0] = Math.max(maxima[0], row[1] ?? 0);
    maxima[1] = Math.max(maxima[1], row[2] ?? 0);
  }
  maxima[0] = 25 * Math.ceil(maxima[0] / 25);
  maxima[1] = 20 * Math.ceil(maxima[1] / 20);
  const chart = drawProfile(workout, ride.ftp ? maxima[0] * 100 / ride.ftp : ceiling, 'history-free');
  for (let i = 0; i < 2; i++) {
    const points = [];
    let previous = -2;
    for (const row of ride.samples) {
      const [second] = row, value = row[i+1];
      if (value === null) continue;
      const connected = second === previous + 1 && !(row[4] & (1 << i));
      points.push((connected ? 'L' : 'M') + (1000*second/duration).toFixed(2) + ' ' +
        (100-100*value/maxima[i]).toFixed(2) + (connected ? '' : 'l0 0'));
      previous = second;
    }
    const path = document.createElementNS(chart.namespaceURI, 'path');
    path.setAttribute('class', i ? 'history-heart' : 'history-power');
    path.setAttribute('d', points.join(''));
    chart.append(path);
  }
  const legend = document.createElement('figcaption');
  legend.className = 'history-key';
  for (const [style,text] of [
    ['power-key','Power 0–' + maxima[0] + ' W'],
    ['heart-key','Heart rate 0–' + maxima[1] + ' bpm'],
    ['target-key',(ride.ftp ? 'Target power' : 'Target 0–' + ceiling + '% FTP') + ' · 0:00–' + clock(duration)]
  ]) {
    const label = document.createElement('span');
    label.className = style;
    label.textContent = text;
    legend.append(label);
  }
  const figure = document.createElement('figure');
  figure.append(chart, legend);
  return figure;
}

export function initHistory(onSeriesSaved) {
  const get = id => document.getElementById(id);
  const picker = get('pastRide'), output = get('pastSummary'), status = get('archiveStatus');
  const retry = get('retryRide');
  const unsaved = new Map();
  let selection = 0;
  function show(ride) {
    const stats = rideStats(ride.samples);
    const info = document.createElement('p');
    info.textContent = [clock(ride.seconds) + ' riding', (stats.power ?? '—') + ' W average',
      (stats.heart ?? '—') + ' bpm average', ride.demo ? 'Demo ride' : 'Trainer ride'].join(' · ');
    const zoneTime = document.createElement('p');
    zoneTime.textContent = stats.secondsInZone.some(Boolean) ? 'Time in power zones · ' +
      stats.secondsInZone.map((s,i) => zones[i].label.split(' ')[0] + ' ' + clock(s)).join(' · ') :
      'Time in power zones needs power readings and an FTP.';
    output.replaceChildren(info, historyGraph(ride), zoneTime);
    if (ride.effort) {
      const rating = document.createElement('p');
      rating.textContent = 'How it felt · ' + ride.effort;
      output.append(rating);
    }
  }
  function addOption(ride, prepend) {
    if ([...picker.options].some(o => o.value === ride.id)) return;
    const label = new Date(ride.started).toLocaleString() + ' · ' + ride.name + (ride.demo ? ' (demo)' : '');
    const option = new Option(label, ride.id);
    picker.add(option, prepend ? picker.options[1] ?? null : null);
  }
  picker.onchange = async () => {
    const version = ++selection;
    output.replaceChildren();
    if (!picker.value) return;
    if (unsaved.has(picker.value)) { show(unsaved.get(picker.value)); return; }
    try {
      const response = await fetch('/api/rides/' + picker.value);
      if (!response.ok) throw new Error();
      const ride = await response.json();
      if (version === selection) show(ride);
    } catch { if (version === selection) output.textContent = 'Could not open this ride.'; }
  };
  fetch('/api/rides').then(r => r.json()).then(list => {
    for (const ride of list) addOption(ride, false);
    if (!picker.value && list.length) {
      picker.value = list[0].id;
      picker.dispatchEvent(new Event('change'));
    } else if (!picker.value) output.textContent = 'Your first ride will appear here when you finish.';
  }).catch(() => { status.textContent = 'Open the app with the local Mac server to use ride history.'; });
  async function save(ride) {
    try {
      const response = await fetch('/api/rides', {method:'POST', headers:{'Content-Type':'application/json'},
        body:JSON.stringify(ride), signal:AbortSignal.timeout(15000)});
      if (!response.ok || (await response.json()).id !== ride.id) throw new Error();
      unsaved.delete(ride.id);
      if (ride.seriesId) onSeriesSaved?.();
      addOption(ride, true);
      status.textContent = unsaved.size ? 'An earlier ride still needs to be saved.' : 'Saved on this Mac.';
    } catch {
      unsaved.set(ride.id, ride);
      status.textContent = 'Could not save to the Mac. Keep this tab open and retry.';
    }
    retry.hidden = !unsaved.size;
  }
  retry.onclick = async () => {
    retry.disabled = true;
    for (const ride of [...unsaved.values()]) await save(ride);
    retry.disabled = false;
  };
  return ride => {
    selection++;
    addOption(ride, true);
    picker.value = ride.id;
    show(ride);
    status.textContent = 'Saving ride…';
    save(ride);
  };
}
