import { clock } from './ride.js';
import { zones, zoneSpans } from './power-zones.js';

const svgNS = 'http://www.w3.org/2000/svg';
function svgElement(name, attributes) {
  const node = document.createElementNS(svgNS, name);
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
  return node;
}

function span(className, text) {
  const node = document.createElement('span');
  node.className = className;
  node.textContent = text;
  return node;
}

function peakPower(workout) {
  return workout.sections.reduce((peak, section) =>
    Math.max(peak, section.ftpPercent ?? 0, section.endPercent ?? 0), 0);
}

export function drawProfile(workout, ceiling, patternId) {
  const width = 1000, height = 100;
  const y = percent => height - height * percent / ceiling;
  const chart = svgElement('svg', {viewBox: '0 0 1000 100', preserveAspectRatio: 'none', 'aria-hidden': true});
  const pattern = svgElement('pattern', {id: patternId, patternUnits: 'userSpaceOnUse', width: 18, height: 12});
  pattern.append(svgElement('path', {d: 'M-9 6L9 -6M0 12L18 0M9 18L27 6', class: 'free-stripe'}));
  const defs = svgElement('defs', {});
  defs.append(pattern);
  chart.append(defs);
  let time = 0;
  for (const section of workout.sections) {
    const x1 = width * time / workout.duration;
    time += section.seconds;
    const x2 = width * time / workout.duration;
    if (section.ftpPercent === null) {
      chart.append(svgElement('rect', {x: x1, y: 0, width: x2-x1, height, fill: 'url(#' + patternId + ')'}));
      continue;
    }
    for (const band of zoneSpans(section.ftpPercent, section.endPercent)) {
      const left = x1 + (x2 - x1) * band.left, right = x1 + (x2 - x1) * band.right;
      const area = svgElement('path', {
        d: 'M' + left + ' ' + y(band.from) + 'L' + right + ' ' + y(band.to) + 'V100H' + left + 'Z',
        class: 'profile-fill', fill: band.zone.color
      });
      const title = svgElement('title', {});
      title.textContent = section.name + ' · ' + band.zone.label;
      area.append(title);
      chart.append(area);
    }
    chart.append(svgElement('path', {class: 'profile-edge',
      d: 'M' + x1 + ' ' + y(section.ftpPercent) + 'L' + x2 + ' ' + y(section.endPercent ?? section.ftpPercent)
    }));
  }
  chart.append(svgElement('line', {x1: 0, x2: width, y1: y(100), y2: y(100), class: 'ftp-line'}));
  return chart;
}

export function profileCeiling(library) {
  let peak = 100;
  for (const workout of library.values()) peak = Math.max(peak, peakPower(workout));
  return Math.ceil((peak + 5) / 10) * 10;
}

export function showProfiles(container, library, selected, ceiling) {
  const fragment = document.createDocumentFragment();
  let index = 0;
  for (const [id, workout] of library) {
    const card = document.createElement('label');
    card.className = 'workout-card';
    const radio = document.createElement('input');
    radio.type = 'radio';
    radio.name = 'workout';
    radio.value = id;
    radio.checked = id === selected;
    const title = span('workout-name', workout.name);
    const count = workout.sections.length;
    const hasTarget = workout.sections.some(s => s.ftpPercent !== null);
    const effort = hasTarget ? Math.round(peakPower(workout) * 10) / 10 + '% FTP peak' : 'Free ride';
    const description = span('workout-stats', count + (count === 1 ? ' section' : ' sections') + ' · ' + effort);
    const axis = span('profile-axis', '');
    axis.append(span('', '0:00'), span('', clock(workout.duration)));
    axis.setAttribute('aria-hidden', 'true');
    title.id = 'workout-name-' + index;
    radio.setAttribute('aria-labelledby', title.id);
    description.id = 'workout-stats-' + index;
    radio.setAttribute('aria-describedby', description.id);
    description.append(span('sr-only', ' · Duration ' + clock(workout.duration) +
      (hasTarget && workout.needsFree ? ' · Includes free ride' : '')));
    card.append(radio, title, description, drawProfile(workout, ceiling, 'free-stripes-' + index), axis);
    fragment.append(card);
    index++;
  }
  container.replaceChildren(fragment);
}

export function showZoneKey(container) {
  container.replaceChildren(...zones.map((zone, i) => {
    const item = span('zone-label', zone.label);
    item.style.setProperty('--zone-color', zone.color);
    const lower = i ? 'over ' + zones[i-1].max + '%' : '0%';
    const range = Number.isFinite(zone.max) ? lower + ' to ' + zone.max + '%' : lower;
    item.title = range + ' of FTP';
    item.append(span('sr-only', ', ' + item.title));
    return item;
  }));
}
