import test from 'node:test';
import assert from 'node:assert/strict';
import { ThreeSecondAverage } from '../public/telemetry.js';
import { heartRateBpm } from '../public/heart-rate.js';

test('only samples from the trailing three seconds count, including zero watts', () => {
  const power = new ThreeSecondAverage();
  power.add(0, 0);
  power.add(180, 1100);
  power.add(240, 2600);
  assert.equal(power.read(2999), 140);
  assert.equal(power.read(3000), 210);
  assert.equal(power.read(4200), 240);
  assert.equal(power.read(5600), null);
  power.add(155, 8000);
  assert.equal(power.read(8000), 155);
  power.clear();
  assert.equal(power.read(8000), null);
});

test('heart-rate notifications accept both BPM widths and ignore extra fields', () => {
  const bpm = (...bytes) => heartRateBpm(new DataView(Uint8Array.from(bytes).buffer));
  assert.equal(bpm(0, 145), 145);
  assert.equal(bpm(0x1f, 1, 1, 0, 0, 50, 4), 257);
  assert.equal(bpm(4, 135), null);
  assert.equal(bpm(0, 0), null);
  assert.equal(bpm(1, 150), null);
  assert.equal(bpm(), null);
});
