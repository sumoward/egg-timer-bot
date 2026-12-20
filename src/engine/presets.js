export const COOK_PRESETS = Object.freeze({
  soft: Object.freeze({
    id: 'soft',
    label: 'Soft',
    durationSec: 360,
    description: 'runny & golden',
  }),
  medium: Object.freeze({
    id: 'medium',
    label: 'Medium',
    durationSec: 480,
    description: 'jammy centre',
  }),
  hard: Object.freeze({
    id: 'hard',
    label: 'Hard',
    durationSec: 660,
    description: 'firm all the way',
  }),
});

export const ICE_BATH_PRESET = Object.freeze({
  id: 'ice',
  label: 'Ice bath',
  durationSec: 120,
  description: 'chill to stop cooking & peel cleanly',
});

export const PRESET_ORDER = Object.freeze(['soft', 'medium', 'hard']);

export function getCookPreset(name) {
  if (typeof name !== 'string') {
    return null;
  }
  const key = name.trim().toLowerCase();
  return Object.prototype.hasOwnProperty.call(COOK_PRESETS, key)
    ? COOK_PRESETS[key]
    : null;
}

export function formatDuration(totalSeconds) {
  const safe = Math.max(0, Math.ceil(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function formatWallTime(epochMs) {
  const date = new Date(epochMs);
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  const ss = String(date.getSeconds()).padStart(2, '0');
  return `${hh}:${mm}:${ss}`;
}
