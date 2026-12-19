import assert from 'node:assert/strict';
import { test } from 'node:test';
import { advance, bearing, boost, tilt, foreshortening } from '../src/drive.ts';

test('projected orbit maps pointer directions back to the rim', () => {
  for (const angle of [-2.7, -1.9, -1, 0, 0.37, 1.8, 3]) {
    const u = Math.cos(angle) * foreshortening;
    const v = Math.sin(angle);
    const contact = bearing(u * Math.cos(tilt) - v * Math.sin(tilt), u * Math.sin(tilt) + v * Math.cos(tilt));
    assert.ok(Math.abs(angle - contact) < 1e-10);
  }
});

test('orbit boost is bounded and integrates identically at different frame rates', () => {
  const start = { angle: 0, energy: 0 };
  const first = boost(start);
  assert.ok(first.energy > 0);
  const full = boost(boost(first));
  assert.equal(full.energy, 1);
  assert.deepEqual(advance(first, -1), first);
  const expected = advance(full, 3);
  for (const fps of [24, 30, 60, 90, 120, 144]) {
    let v = full;
    for (let frame = 0; frame < fps * 3; frame++) v = advance(v, 1 / fps);
    assert.ok(Math.abs(v.energy - expected.energy) < 1e-10);
    assert.ok(Math.abs(v.angle - expected.angle) < 1e-10);
  }
});
