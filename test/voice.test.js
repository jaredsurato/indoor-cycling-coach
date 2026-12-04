import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { sections } from '../public/ride.js';
import { lines, countdownCue, importedSectionVoice, importedVoiceLines } from '../public/coach-lines.js';

const index = JSON.parse(readFileSync(new URL('../public/voice/index.json', import.meta.url)));

test('every class cue has audio and leaves power and cadence numbers on screen', () => {
  const countdowns = sections.flatMap((_, i) => [30, 10].map(s => countdownCue(sections[i+1], s)));
  const cues = [...sections.map(s => s.cue), ...countdowns, ...Object.values(lines), ...importedVoiceLines()];
  assert.deepEqual(Object.keys(index).sort(), [...new Set(cues)].sort());
  for (const cue of cues) {
    assert.doesNotMatch(cue, /\b(watts?|rpm|revolutions|ftp)\b/i);
    assert.ok(index[cue][1] > 0.2);
  }
});

test('countdowns name the next section or the end of the ride', () => {
  assert.equal(countdownCue(sections[1], 10), 'Rolling flat starts in ten.');
  assert.equal(countdownCue(sections[3], 30), 'Thirty seconds until recovery.');
  assert.equal(countdownCue(undefined, 10), 'Last ten seconds.');
  assert.equal(countdownCue(sections[1], 29), null);
});

test('imported fixed targets name the upcoming zone and have matching recordings', () => {
  const targets = [[55, 'Recovery'], [55.1, 'Endurance'], [90, 'Tempo'],
    [100, 'Threshold effort'], [110, 'VO₂ max effort'], [130, 'Anaerobic effort'], [160, 'Sprint']];
  for (const [percent, expected] of targets) {
    for (const step of ['Steady effort', 'Effort', 'Recovery']) {
      const voice = importedSectionVoice(step, percent);
      assert.equal(voice.cueName, expected);
      assert.ok(index[voice.cue]);
      assert.equal(countdownCue(voice, 30), expected + ' coming up in thirty seconds.');
      assert.equal(countdownCue(voice, 10), expected + ' starts in ten.');
      for (const seconds of [30, 10]) assert.ok(index[countdownCue(voice, seconds)]);
    }
  }
  for (const step of ['Warm-up', 'Ramp', 'Cool-down', 'Free ride']) {
    assert.equal(importedSectionVoice(step, step === 'Free ride' ? null : 50).cueName, step);
  }
});
