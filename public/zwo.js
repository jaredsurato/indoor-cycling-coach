import { importedSectionVoice } from './coach-lines.js';

export const maxFileBytes = 512 * 1024;
const maxSections = 1000;
const maxSeconds = 24 * 3600;

function number(block, attr, {min = 0, max = 5, whole = false} = {}) {
  const raw = block.getAttribute(attr)?.trim() ?? '';
  const value = Number(raw);
  if (!/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(raw) || value < min || value > max || (whole && !Number.isInteger(value))) {
    throw new Error(`Check ${attr} in ${block.tagName}. Expected ${whole ? 'a whole number' : 'a number'} from ${min} to ${max}.`);
  }
  return value;
}

function seconds(block, key) {
  return number(block, key, {min: 1, max: maxSeconds, whole: true});
}

function cadence(block, key) {
  const read = attr => number(block, attr, {min: 1, max: 250, whole: true});
  if (block.hasAttribute(key + 'Low') || block.hasAttribute(key + 'High')) {
    const range = [read(key + 'Low'), read(key + 'High')];
    if (range[0] > range[1]) throw new Error('Check the cadence range in ' + block.tagName + '.');
    return range;
  }
  if (!block.hasAttribute(key)) return null;
  const rpm = read(key);
  return [rpm, rpm];
}

function fixedTarget(block, key, rangeKey) {
  if (block.hasAttribute(rangeKey + 'Low') || block.hasAttribute(rangeKey + 'High')) {
    const low = number(block, rangeKey + 'Low'), high = number(block, rangeKey + 'High');
    if (high < low) throw new Error('Check the power range in ' + block.tagName + '.');
    return {ftpPercent: (low + high) * 50, range: [low * 100, high * 100]};
  }
  return {ftpPercent: number(block, key) * 100};
}

const cadenceKeys = ['Cadence','CadenceLow','CadenceHigh'];
const attributes = {
  Warmup: ['Duration','PowerLow','PowerHigh'], Cooldown: ['Duration','PowerLow','PowerHigh'],
  Ramp: ['Duration','PowerLow','PowerHigh'], SteadyState: ['Duration','Power','PowerLow','PowerHigh'],
  FreeRide: ['Duration','FlatRoad'],
  IntervalsT: ['Repeat','OnDuration','OffDuration','OnPower','OffPower','PowerOnLow','PowerOnHigh',
    'PowerOffLow','PowerOffHigh','CadenceResting','CadenceRestingLow','CadenceRestingHigh']
};

export function parseZwo(xml, filename) {
  if (xml.length > maxFileBytes || /<!DOCTYPE/i.test(xml)) throw new Error('Choose a ZWO file under 512 KB without a document type declaration.');
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  const root = doc.documentElement;
  if (root.tagName !== 'workout_file' || doc.getElementsByTagName('parsererror').length) throw new Error('Choose a valid ZWO workout file.');
  const field = name => root.querySelector(':scope > ' + name)?.textContent.trim();
  if (field('sportType') && field('sportType').toLowerCase() !== 'bike') throw new Error('Choose a cycling workout.');
  const units = field('durationType')?.toLowerCase();
  if (units && units !== 'time' && units !== 'seconds') throw new Error('Choose a time-based workout.');
  if (field('ftpOverride') && Number(field('ftpOverride')) !== 0) throw new Error('This file overrides FTP. Export it with targets relative to rider FTP.');
  const workouts = root.querySelectorAll(':scope > workout');
  if (workouts.length !== 1) throw new Error('The file must contain one workout.');
  const sections = [];
  let duration = 0, textCues = false;
  function add(label, seconds, rpm, target, extra = {}) {
    duration += seconds;
    if (sections.length >= maxSections || duration > maxSeconds) throw new Error('Choose a workout under 24 hours with at most 1,000 sections.');
    sections.push({name: label, ...importedSectionVoice(label, target.ftpPercent), seconds, rpm,
      vibe: 'Drive', ...target, ...extra});
  }
  for (const block of workouts[0].children) {
    const type = block.tagName;
    if (type === 'textevent') { textCues = true; continue; }
    if (!Object.hasOwn(attributes, type)) throw new Error('Unsupported workout step: ' + type + '.');
    const allowed = [...attributes[type], ...cadenceKeys, 'show_avg'];
    for (const key of block.getAttributeNames()) {
      if (key === 'pace' && block.getAttribute(key) === '0') continue;
      if (!allowed.includes(key)) throw new Error('Unsupported ' + type + ' setting: ' + key + '.');
    }
    for (const child of block.children) {
      if (child.tagName !== 'textevent') throw new Error('Unsupported workout step: ' + child.tagName + '.');
      textCues = true;
    }
    const rpm = cadence(block, 'Cadence');
    if (type === 'IntervalsT') {
      const repeat = number(block, 'Repeat', {min: 1, max: maxSections / 2, whole: true});
      const on = seconds(block, 'OnDuration'), off = seconds(block, 'OffDuration');
      const effort = fixedTarget(block, 'OnPower', 'PowerOn'), recovery = fixedTarget(block, 'OffPower', 'PowerOff');
      const resting = cadence(block, 'CadenceResting');
      const musicGroup = {end: duration + repeat * (on + off)};
      for (let i = 1; i <= repeat; i++) {
        const rep = ' ' + i + ' of ' + repeat;
        add('Effort', on, rpm, effort, {name: 'Effort' + rep, musicGroup});
        add('Recovery', off, resting, recovery, {name: 'Recovery' + rep, musicGroup});
      }
    } else {
      const length = seconds(block, 'Duration');
      if (type === 'FreeRide') add('Free ride', length, rpm, {ftpPercent: null});
      else if (type === 'SteadyState') add('Steady effort', length, rpm, fixedTarget(block, 'Power', 'Power'));
      else {
        const low = number(block, 'PowerLow') * 100, high = number(block, 'PowerHigh') * 100;
        const cooldown = type === 'Cooldown';
        add(cooldown ? 'Cool-down' : type === 'Warmup' ? 'Warm-up' : 'Ramp', length, rpm,
          {ftpPercent: cooldown ? Math.max(low, high) : low, endPercent: cooldown ? Math.min(low, high) : high});
      }
    }
  }
  if (!sections.length) throw new Error('This file has no timed cycling steps.');
  return {name: field('name') || filename.replace(/\.zwo$/i, '') || 'Imported workout',
    description: field('description') || '', sections, duration, textCues};
}

export function targetPercent(section, within) {
  if (section.endPercent === undefined) return section.ftpPercent;
  return section.ftpPercent + (section.endPercent - section.ftpPercent) * Math.min(1, Math.max(0, within / section.seconds));
}
