import assert from 'node:assert/strict';
import test from 'node:test';
import { powerZone, zoneSpans, zones } from '../public/power-zones.js';

test('zone limits include the upper endpoint and tolerate fractional FTP conversions', () => {
  for (const [i, zone] of zones.slice(0, -1).entries()) {
    assert.equal(powerZone(zone.max / 100 * 100), zone);
    assert.equal(powerZone(zone.max + 0.01), zones[i+1]);
    assert.equal(zoneSpans(zone.max)[0].zone, zone);
  }
  assert.equal(powerZone(null), null);
  assert.equal(powerZone(0), zones[0]);
});

test('climbing and descending ramps change color at the corresponding time', () => {
  for (const [start, end] of [[50,160],[160,50]]) {
    const spans = zoneSpans(start, end);
    assert.deepEqual(spans.map(span => span.zone), start < end ? zones : [...zones].reverse());
    assert.equal(Math.abs(spans[0].left), 0);
    assert.equal(spans.at(-1).right, 1);
    spans.forEach(({from, to, left, right}) => {
      assert.ok(right > left);
      assert.ok(Math.abs(start + (end - start) * left - from) < 1e-8);
      assert.ok(Math.abs(start + (end - start) * right - to) < 1e-8);
    });
  }
  assert.equal(zoneSpans(0.55 * 100, 75).length, 1);
});
