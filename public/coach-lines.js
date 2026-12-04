import { powerZone } from './power-zones.js';

export const lines = {
  resume: 'Ride resumed.',
  stand: 'If it feels good, stand for twenty seconds.',
  sit: 'Ease back into the saddle.',
  faster: 'Pick up the pace a little if you feel comfortable.',
  slower: 'Ease the pace a little.'
};

export function countdownCue(next, seconds) {
  if (seconds !== 30 && seconds !== 10) return null;
  if (!next) return seconds === 30 ? 'Thirty seconds left in your ride.' : 'Last ten seconds.';
  const label = next.cueName ?? next.name;
  if (seconds === 30 && next.cueName) return label + ' coming up in thirty seconds.';
  const name = label.toLowerCase();
  return seconds === 30 ? 'Thirty seconds until ' + name + '.' : label + ' starts in ten.';
}

export const importedCues = {
  'Warm-up': 'Let’s warm up. Stay seated and pedal easy.',
  Recovery: 'Time to recover. Ease up and catch your breath.',
  'Cool-down': 'Time to cool down. Let your legs slow down.',
  Endurance: 'Endurance. Find a rhythm you can hold.',
  Tempo: 'Tempo now. Keep a strong, steady rhythm.',
  'Threshold effort': 'Threshold effort. Settle in and hold it steady.',
  'VO₂ max effort': 'VO₂ max effort. Keep your legs turning.',
  'Anaerobic effort': 'Anaerobic effort. Push hard through this interval.',
  Sprint: 'Sprint. Pick it up!',
  Ramp: 'Stay smooth as the resistance changes.',
  'Free ride': 'Choose your own pace for this section.'
};

export function importedSectionVoice(label, ftpPercent) {
  const byZone = label === 'Steady effort' || label === 'Effort' || label === 'Recovery';
  const cueName = byZone ? powerZone(ftpPercent).cueName : label;
  return {cueName, cue: importedCues[cueName]};
}

export function importedVoiceLines() {
  return Object.entries(importedCues).flatMap(([name, cue]) =>
    [cue, countdownCue({cueName: name}, 30), countdownCue({cueName: name}, 10)]);
}
