import assert from 'node:assert/strict';
import test from 'node:test';
import { position } from '../public/ride.js';
import { targetPercent } from '../public/zwo.js';

test('imported ramps follow elapsed time and switch to the next target at the boundary', () => {
  const sections = [
    {seconds: 40, ftpPercent: 50, endPercent: 100},
    {seconds: 15, ftpPercent: 85},
    {seconds: 10, ftpPercent: null},
    {seconds: 30, ftpPercent: 65, endPercent: 45}
  ];
  for (const [time, expected] of [[0,50], [20,75], [40,85], [55,null], [65,65], [80,55], [95,45]]) {
    const {section, within} = position(time, sections);
    assert.equal(targetPercent(section, within), expected);
  }
});
