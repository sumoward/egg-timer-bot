import test from 'node:test';
import assert from 'node:assert/strict';
import {
  COOK_PRESETS,
  ICE_BATH_PRESET,
  formatDuration,
  getCookPreset,
} from '../src/engine/presets.js';

test('presets match the shared egg, exactly. specification', () => {
  assert.equal(COOK_PRESETS.soft.durationSec, 360);
  assert.equal(COOK_PRESETS.soft.description, 'runny & golden');

  assert.equal(COOK_PRESETS.medium.durationSec, 480);
  assert.equal(COOK_PRESETS.medium.description, 'jammy centre');

  assert.equal(COOK_PRESETS.hard.durationSec, 660);
  assert.equal(COOK_PRESETS.hard.description, 'firm all the way');

  assert.equal(ICE_BATH_PRESET.durationSec, 120);
});

test('getCookPreset normalizes case and rejects invalid names', () => {
  assert.equal(getCookPreset('SOFT').id, 'soft');
  assert.equal(getCookPreset('  Medium ').id, 'medium');
  assert.equal(getCookPreset('hard').id, 'hard');
  assert.equal(getCookPreset('ice'), null);
  assert.equal(getCookPreset('poached'), null);
  assert.equal(getCookPreset(null), null);
});

test('formatDuration formats MM:SS cleanly and clamps negative values', () => {
  assert.equal(formatDuration(360), '06:00');
  assert.equal(formatDuration(480), '08:00');
  assert.equal(formatDuration(660), '11:00');
  assert.equal(formatDuration(120), '02:00');
  assert.equal(formatDuration(5.2), '00:06');
  assert.equal(formatDuration(0), '00:00');
  assert.equal(formatDuration(-10), '00:00');
});
