import { randomBytes } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { COOK_PRESETS, ICE_BATH_PRESET, getCookPreset } from './presets.js';

export const PHASES = Object.freeze({
  COOKING: 'cooking',
  AWAITING_ICE: 'awaiting_ice',
  ICE_BATH: 'ice_bath',
});

export function makeScopeKey(platform, channelId, userId) {
  return `${platform}:${channelId}:${userId}`;
}

export class TimerEngine {
  constructor(options = {}) {
    this.clock = options.clock ?? {
      now: () => performance.now(),
      wallNow: () => Date.now(),
    };
    this.schedule = options.schedule ?? ((fn, ms) => setTimeout(fn, ms));
    this.cancelSchedule = options.cancelSchedule ?? ((handle) => clearTimeout(handle));
    this.onCookComplete = options.onCookComplete ?? (() => {});
    this.onIceComplete = options.onIceComplete ?? (() => {});
    this.speedFactor = Math.max(1, Number(options.speedFactor ?? 1) || 1);

    this._timers = new Map();
  }

  setSpeedFactor(factor) {
    const parsed = Number(factor);
    if (!Number.isFinite(parsed) || parsed < 1) {
      throw new RangeError('speedFactor must be a finite number >= 1');
    }
    const snapshots = [];
    for (const entry of this._timers.values()) {
      if (entry.phase === PHASES.COOKING || entry.phase === PHASES.ICE_BATH) {
        snapshots.push({ entry, remainingMs: this._getRemainingLogicalMs(entry) });
      }
    }
    this.speedFactor = parsed;
    for (const { entry, remainingMs } of snapshots) {
      entry.startedAtMonoMs = this.clock.now();
      entry.logicalDurationMs = remainingMs;
      entry.deadlineMonoMs = entry.startedAtMonoMs + remainingMs / this.speedFactor;
      entry.endsAtWallMs = this.clock.wallNow() + Math.round(remainingMs / this.speedFactor);
      this._armTimeout(entry);
    }
  }

  startCook({ platform, channelId, userId, presetId }) {
    const preset = getCookPreset(presetId);
    if (!preset) {
      return { ok: false, reason: 'invalid_preset' };
    }

    const scopeKey = makeScopeKey(platform, channelId, userId);
    const existing = this._timers.get(scopeKey);
    if (existing && (existing.phase === PHASES.COOKING || existing.phase === PHASES.ICE_BATH)) {
      return {
        ok: false,
        reason: 'already_running',
        existing: this._snapshot(existing),
      };
    }

    if (existing) {
      this._clearTimeout(existing);
      this._timers.delete(scopeKey);
    }

    const logicalDurationMs = preset.durationSec * 1000;
    const realDurationMs = logicalDurationMs / this.speedFactor;
    const startedAtMonoMs = this.clock.now();
    const startedAtWallMs = this.clock.wallNow();

    const entry = {
      id: `egg-${randomBytes(6).toString('hex')}`,
      scopeKey,
      platform,
      channelId,
      userId,
      phase: PHASES.COOKING,
      preset,
      cookPreset: preset,
      durationSec: preset.durationSec,
      logicalDurationMs,
      startedAtMonoMs,
      startedAtWallMs,
      deadlineMonoMs: startedAtMonoMs + realDurationMs,
      endsAtWallMs: startedAtWallMs + Math.round(realDurationMs),
      timeoutHandle: null,
    };

    this._timers.set(scopeKey, entry);
    this._armTimeout(entry);

    return { ok: true, timer: this._snapshot(entry) };
  }

  startIce({ platform, channelId, userId, expectedTimerId = null }) {
    const scopeKey = makeScopeKey(platform, channelId, userId);
    const existing = this._timers.get(scopeKey);

    if (expectedTimerId && (!existing || existing.id !== expectedTimerId)) {
      return { ok: false, reason: 'stale_timer' };
    }

    if (existing && existing.phase === PHASES.COOKING) {
      return {
        ok: false,
        reason: 'cooking_in_progress',
        existing: this._snapshot(existing),
      };
    }

    if (existing && existing.phase === PHASES.ICE_BATH) {
      return {
        ok: false,
        reason: 'ice_already_running',
        existing: this._snapshot(existing),
      };
    }

    const wasAwaitingIce = Boolean(existing && existing.phase === PHASES.AWAITING_ICE);
    const cookPreset = existing?.cookPreset ?? null;

    if (existing) {
      this._clearTimeout(existing);
      this._timers.delete(scopeKey);
    }

    const logicalDurationMs = ICE_BATH_PRESET.durationSec * 1000;
    const realDurationMs = logicalDurationMs / this.speedFactor;
    const startedAtMonoMs = this.clock.now();
    const startedAtWallMs = this.clock.wallNow();

    const entry = {
      id: `ice-${randomBytes(6).toString('hex')}`,
      scopeKey,
      platform,
      channelId,
      userId,
      phase: PHASES.ICE_BATH,
      preset: ICE_BATH_PRESET,
      cookPreset,
      durationSec: ICE_BATH_PRESET.durationSec,
      logicalDurationMs,
      startedAtMonoMs,
      startedAtWallMs,
      deadlineMonoMs: startedAtMonoMs + realDurationMs,
      endsAtWallMs: startedAtWallMs + Math.round(realDurationMs),
      timeoutHandle: null,
    };

    this._timers.set(scopeKey, entry);
    this._armTimeout(entry);

    return { ok: true, wasAwaitingIce, timer: this._snapshot(entry) };
  }

  cancel({ platform, channelId, userId, expectedTimerId = null }) {
    const scopeKey = makeScopeKey(platform, channelId, userId);
    const existing = this._timers.get(scopeKey);
    if (!existing) {
      return { ok: false, reason: expectedTimerId ? 'stale_timer' : 'no_timer' };
    }
    if (expectedTimerId && existing.id !== expectedTimerId) {
      return { ok: false, reason: 'stale_timer' };
    }

    const snapshot = this._snapshot(existing);
    this._clearTimeout(existing);
    this._timers.delete(scopeKey);
    return { ok: true, cancelled: snapshot };
  }

  getStatus({ platform, channelId, userId }) {
    const scopeKey = makeScopeKey(platform, channelId, userId);
    const ownEntry = this._timers.get(scopeKey) ?? null;

    const channelActive = [];
    for (const entry of this._timers.values()) {
      if (entry.platform === platform && entry.channelId === channelId) {
        channelActive.push(this._snapshot(entry));
      }
    }

    return {
      own: ownEntry ? this._snapshot(ownEntry) : null,
      channelActive,
    };
  }

  listActiveTimers() {
    const result = [];
    for (const entry of this._timers.values()) {
      result.push(this._snapshot(entry));
    }
    return result;
  }

  shutdown() {
    for (const entry of this._timers.values()) {
      this._clearTimeout(entry);
    }
    this._timers.clear();
  }

  _armTimeout(entry) {
    this._clearTimeout(entry);
    const delayMs = Math.max(0, Math.ceil(entry.deadlineMonoMs - this.clock.now()));
    entry.timeoutHandle = this.schedule(() => {
      this._onTick(entry.scopeKey, entry.id);
    }, delayMs);
  }

  _clearTimeout(entry) {
    if (entry.timeoutHandle !== null && entry.timeoutHandle !== undefined) {
      this.cancelSchedule(entry.timeoutHandle);
      entry.timeoutHandle = null;
    }
  }

  _onTick(scopeKey, timerId) {
    const entry = this._timers.get(scopeKey);
    if (!entry || entry.id !== timerId) {
      return;
    }

    entry.timeoutHandle = null;
    const remainingRealMs = entry.deadlineMonoMs - this.clock.now();
    if (remainingRealMs > 1) {
      this._armTimeout(entry);
      return;
    }

    if (entry.phase === PHASES.COOKING) {
      // Never auto-start the ice bath; transition to awaiting_ice for explicit user trigger.
      entry.phase = PHASES.AWAITING_ICE;
      entry.completedAtWallMs = this.clock.wallNow();
      entry.deadlineMonoMs = this.clock.now();
      const snapshot = this._snapshot(entry);
      this.onCookComplete(snapshot);
      return;
    }

    if (entry.phase === PHASES.ICE_BATH) {
      entry.completedAtWallMs = this.clock.wallNow();
      const snapshot = this._snapshot(entry);
      this._timers.delete(scopeKey);
      this.onIceComplete(snapshot);
    }
  }

  _getRemainingLogicalMs(entry) {
    if (entry.phase === PHASES.AWAITING_ICE) {
      return 0;
    }
    const remainingRealMs = Math.max(0, entry.deadlineMonoMs - this.clock.now());
    return remainingRealMs * this.speedFactor;
  }

  _snapshot(entry) {
    const remainingLogicalMs = this._getRemainingLogicalMs(entry);
    return {
      id: entry.id,
      platform: entry.platform,
      channelId: entry.channelId,
      userId: entry.userId,
      phase: entry.phase,
      preset: entry.preset,
      cookPreset: entry.cookPreset,
      durationSec: entry.durationSec,
      remainingSec: Math.ceil(remainingLogicalMs / 1000),
      startedAtWallMs: entry.startedAtWallMs,
      endsAtWallMs: entry.endsAtWallMs,
      completedAtWallMs: entry.completedAtWallMs ?? null,
    };
  }
}

export { COOK_PRESETS, ICE_BATH_PRESET };
