export const sections = [
  { name: 'Warm-up', seconds: 180, rpm: [75,85], load: 1, ftpPercent: 50, vibe: 'Easy', cue: 'Let’s warm up. Stay seated and pedal easy.' },
  { name: 'Rolling flat', seconds: 240, rpm: [85,95], load: 3, ftpPercent: 70, vibe: 'Drive', cue: 'Rolling flat. Pick up the pace a little.' },
  { name: 'First climb', seconds: 180, rpm: [65,75], load: 6, ftpPercent: 80, vibe: 'Climb', cue: 'Here’s your first climb. Start seated and find a steady rhythm.' },
  { name: 'Recovery', seconds: 120, rpm: [75,85], load: 1, ftpPercent: 50, vibe: 'Easy', cue: 'Time to recover. Ease up and catch your breath.' },
  { name: 'Summit climb', seconds: 240, rpm: [70,80], load: 7, ftpPercent: 90, vibe: 'Climb', cue: 'Last climb. Settle into the heavier gear.' },
  { name: 'Cool-down', seconds: 240, rpm: [65,80], load: 0, ftpPercent: 45, vibe: 'Easy', cue: 'Time to cool down. Let your legs slow down.' }
];
export const duration = sections.reduce((sum, s) => sum + s.seconds, 0);
export const clamp = (n, min, max) => Math.max(min, Math.min(max,n));
export function position(time, program = sections) {
  let start = 0;
  for (const [index, section] of program.entries()) {
    if (time < start + section.seconds || index === program.length - 1) {
      return { index, section, within: clamp(time - start, 0, section.seconds), start };
    }
    start += section.seconds;
  }
}
export function clock(time) {
  const s = Math.max(0, Math.floor(time));
  return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
}
export function trackScore(track, section) {
  const target = section.rpm ? (section.rpm[0] + section.rpm[1]) / 2 : 85;
  const delta = track.bpm ? Math.min(Math.abs(track.bpm - target), Math.abs(track.bpm / 2 - target)) : 24;
  const musicMood = section.vibe === 'Easy' ? 'Drive' : section.vibe;
  return delta + (track.vibe === musicMood ? 0 : track.vibe === 'Any' ? 3 : 7);
}
