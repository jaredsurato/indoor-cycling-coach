export const zones = [
  {label: 'Z1 Recovery', cueName: 'Recovery',  max: 55,       color: '#a5b1bd'},
  {label: 'Z2 Endurance', cueName: 'Endurance', max: 75,       color: '#59aadd'},
  {label: 'Z3 Tempo', cueName: 'Tempo',     max: 90,       color: '#4cbd8b'},
  {label: 'Z4 Threshold', cueName: 'Threshold effort', max: 105,      color: '#efd255'},
  {label: 'Z5 VO₂ max', cueName: 'VO₂ max effort',   max: 120,      color: '#f59a45'},
  {label: 'Z6 Anaerobic', cueName: 'Anaerobic effort', max: 150,      color: '#eb6165'},
  {label: 'Z7 Sprint', cueName: 'Sprint',    max: Infinity, color: '#bc85da'}
];

// ZWO stores power as a fraction. Multiplying 0.55 by 100 can overshoot 55.
function percent(value) {
  return Math.round(value * 1e8) / 1e8;
}

export function powerZone(target) {
  if (target === null) return null;
  const value = percent(target);
  return zones.find(zone => value <= zone.max);
}

export function zoneSpans(startPercent, endPercent = startPercent) {
  const start = percent(startPercent), end = percent(endPercent);
  const inside = zones.map(zone => zone.max).filter(limit =>
    limit > Math.min(start, end) && limit < Math.max(start, end));
  if (end < start) inside.reverse();
  const levels = [start, ...inside, end];
  return levels.slice(1).map((to, i) => {
    const from = levels[i];
    return {
      from, to,
      left: start === end ? 0 : (from - start) / (end - start),
      right: start === end ? 1 : (to - start) / (end - start),
      zone: powerZone((from + to) / 2)
    };
  });
}
