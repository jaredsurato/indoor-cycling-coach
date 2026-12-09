import { importedSectionVoice } from './coach-lines.js';

export const effortRatings = ['Easy', 'About right', 'Too hard'];

function section(name, minutes, percent, endPercent) {
  return {name, seconds:minutes * 60, ftpPercent:percent, endPercent, vibe:'Drive',
    ...importedSectionVoice(name === 'Warm-up' || name === 'Cool-down' ? name : 'Steady effort', percent)};
}

function ride(name, description, work, warmup = 7) {
  return {name, description, sections:[
    section('Warm-up', warmup, 45, 75), ...work, section('Cool-down', 5, 65, 45)
  ]};
}

// Keep the last work block next to the cool-down. Recoveries go between blocks.
function withRecoveries(blocks, minutes) {
  return blocks.flatMap((block, index) => index ? [section('Recovery', minutes, 52), ...block] : block);
}

const benchmark = ride('Sweet spot repeats',
  'Three six-minute efforts at 88%, 90%, and 92% of FTP, with two minutes easy between them.',
  withRecoveries([88, 90, 92].map((power, i) => [section('Sweet spot ' + (i + 1), 6, power)]), 2));

const ladder = ride('Threshold ladder',
  'Ride up and down a 2–3–4–3–2 minute ladder near FTP. Recover for two minutes between rungs.',
  withRecoveries([[2,100], [3,98], [4,95], [3,98], [2,103]].map(
    ([minutes, power], i) => [section('Rung ' + (i + 1), minutes, power)]), 2));

const climbs = ride('Three rising climbs',
  'Each eight-minute climb builds from 82% through 88% to 94% of FTP. Recover for three minutes between climbs.',
  withRecoveries([1,2,3].map(n => [
    section('Climb ' + n + ' · base', 3, 82), section('Climb ' + n + ' · middle', 3, 88),
    section('Climb ' + n + ' · crest', 2, 94)
  ]), 3));

const threshold = ride('Five above threshold',
  'Five three-minute efforts at 105% of FTP with two minutes easy between efforts.',
  withRecoveries([1,2,3,4,5].map(n => [section('Threshold effort ' + n, 3, 105)]), 2));

const overUnders = ride('Threshold over-unders',
  'Three six-minute sets. Alternate two minutes at 93% of FTP with one at 103%, twice per set. Recover for three minutes between sets.',
  withRecoveries([1,2,3].map(n => [
    section('Set ' + n + ' · under', 2, 93), section('Over', 1, 103),
    section('Under', 2, 93), section('Over', 1, 103)
  ]), 3));

const surgeSet = () => withRecoveries(Array.from({length:6}, (_, i) => [section('Surge ' + (i + 1), 1, 112)]), 1);
const surges = ride('One-minute surges',
  'Two sets of six one-minute efforts at 112% of FTP. Take one minute easy between efforts and four minutes between sets.',
  withRecoveries([surgeSet(), surgeSet()], 4));

const finish = ride('Threshold finish',
  'Hold 95% of FTP for ten minutes, then ride five minutes at 98% and five at 100%. Finish with three minutes at 103%. Take three minutes easy between blocks.',
  withRecoveries([[section('First hold', 10, 95)], [section('Second hold', 5, 98), section('At threshold', 5, 100)],
    [section('Final effort', 3, 103)]], 3));

function easyEndurance(minutes) {
  const steadyMinutes = minutes - 10;
  return {
    name:'Easy endurance · ' + minutes + ' min',
    description:'Ride ' + steadyMinutes + ' minutes at 60% of FTP. Keep a pace where you can talk comfortably.',
    sections:[section('Warm-up', 5, 45, 60), section('Endurance', steadyMinutes, 60), section('Cool-down', 5, 60, 45)]
  };
}

const weeks = [
  [benchmark, ladder, easyEndurance(30)],
  [climbs, threshold, easyEndurance(40)],
  [overUnders, surges, easyEndurance(50)],
  [benchmark, finish, easyEndurance(60)]
];

function hourIntervals(label, minutes, powers, recovery, warmup = 7) {
  const blocks = powers.map((power, i) => [section(label + ' ' + (i + 1), minutes, power)]);
  const work = withRecoveries(blocks, recovery);
  const endurance = 60 - warmup - 5 - minutes * powers.length - recovery * (powers.length - 1);
  if (endurance > 0) work.push(section('Endurance', endurance, 68));
  const targets = powers.every(p => p === powers[0]) ? powers[0] + '%' : powers.join('%, ') + '%';
  return ride(label + ' · ' + powers.length + ' × ' + minutes + ' min',
    'Ride ' + powers.length + ' × ' + minutes + ' minutes at ' + targets + ' of FTP, with ' + recovery +
    ' minutes easy between intervals.', work, warmup);
}

const longBenchmark = hourIntervals('Sweet spot', 12, [90,90,90], 6);
const crisscross = ride('Tempo crisscross · 3 × 10 min',
  'In each ten-minute block, ride four minutes at 82% of FTP and one at 90%, twice. Take four minutes easy between blocks.',
  [...withRecoveries([1,2,3].map(n => [
    section('Tempo ' + n, 4, 82), section('Sweet spot lift', 1, 90),
    section('Tempo ' + n, 4, 82), section('Sweet spot lift', 1, 90)
  ]), 4), section('Endurance', 10, 68)]);
const hourWeeks = [
  [longBenchmark, hourIntervals('Tempo', 10, [82,82,82], 4)],
  [hourIntervals('Sweet spot', 10, [90,90,90,90], 3, 6), crisscross],
  [hourIntervals('Sweet spot', 9, [92,92,92,92], 4), hourIntervals('Tempo', 12, [84,84,84], 4)],
  [longBenchmark, hourIntervals('Progressive tempo', 12, [80,83,86], 4)]
];

export const seriesClasses = new Map();
function register(weeks, length) {
  weeks.forEach((rides, index) => {
    for (const [slot, workout] of rides.entries()) {
      const week = index + 1, day = slot + 1, slotId = 'four-weeks-v1-' + week + '-' + day;
      const seriesId = length === 'hour' ? slotId + '-hour' : slotId;
      seriesClasses.set(seriesId, {...workout, seriesId, slotId, length, week, day, needsPower:true,
        duration:workout.sections.reduce((sum,s) => sum + s.seconds, 0)});
    }
  });
}
register(weeks, 'standard');
register(hourWeeks, 'hour');

export function seriesSchedule(weekly, length = 'standard') {
  const schedule = [];
  for (const slot of seriesClasses.values()) {
    if (slot.length !== 'standard' || slot.day > weekly) continue;
    schedule.push(length === 'hour' && slot.day <= 2 ? seriesClasses.get(slot.slotId + '-hour') : slot);
  }
  return schedule;
}

export function nextClass(rides, weekly, length = 'standard') {
  const finished = new Set();
  let twoRideWeek = 0;
  for (const ride of rides) {
    const workout = seriesClasses.get(ride.seriesId);
    if (!ride.seriesComplete || !workout) continue;
    finished.add(workout.slotId);
    // Older records omitted the schedule and skipped optional rides in past weeks.
    if (ride.seriesWeekly !== 3) twoRideWeek = Math.max(twoRideWeek, workout.week);
  }
  const schedule = seriesSchedule(weekly, length);
  // Only skip past optional rides once the main rides reach a later week in order.
  let reachedWeek = 0;
  for (const slot of schedule) {
    if (slot.day === 3) continue;
    if (!finished.has(slot.slotId)) break;
    reachedWeek = slot.week;
  }
  return schedule.find(slot =>
    !finished.has(slot.slotId) && (slot.day !== 3 || slot.week >= Math.min(twoRideWeek, reachedWeek))
  ) ?? null;
}
