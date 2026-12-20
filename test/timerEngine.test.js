import test from 'node:test';
import assert from 'node:assert/strict';
import { PHASES, TimerEngine } from '../src/engine/timerEngine.js';

function createFakeClock() {
  let monoNow = 1000;
  let wallNow = Date.UTC(2026, 0, 1, 8, 0, 0);
  let nextHandle = 1;
  const tasks = new Map();

  return {
    clock: {
      now: () => monoNow,
      wallNow: () => wallNow,
    },
    schedule(fn, ms) {
      const handle = nextHandle++;
      tasks.set(handle, { fn, runAt: monoNow + ms });
      return handle;
    },
    cancelSchedule(handle) {
      tasks.delete(handle);
    },
    advance(ms) {
      const target = monoNow + ms;
      while (true) {
        let earliestHandle = null;
        let earliestTask = null;
        for (const [handle, task] of tasks.entries()) {
          if (task.runAt <= target && (!earliestTask || task.runAt < earliestTask.runAt)) {
            earliestHandle = handle;
            earliestTask = task;
          }
        }
        if (!earliestTask) {
          break;
        }
        const delta = Math.max(0, earliestTask.runAt - monoNow);
        monoNow += delta;
        wallNow += delta;
        tasks.delete(earliestHandle);
        earliestTask.fn();
      }
      const remaining = target - monoNow;
      if (remaining > 0) {
        monoNow += remaining;
        wallNow += remaining;
      }
    },
    triggerEarly(msElapsed) {
      // Simulate a timer callback waking up early before the monotonic deadline.
      monoNow += msElapsed;
      wallNow += msElapsed;
      const entries = [...tasks.entries()];
      for (const [handle, task] of entries) {
        tasks.delete(handle);
        task.fn();
      }
    },
    pendingCount() {
      return tasks.size;
    },
  };
}

test('cook presets enforce 360/480/660s deadlines and never auto-start ice bath', () => {
  const fake = createFakeClock();
  const cookDone = [];
  const iceDone = [];

  const engine = new TimerEngine({
    clock: fake.clock,
    schedule: fake.schedule,
    cancelSchedule: fake.cancelSchedule,
    onCookComplete: (t) => cookDone.push(t),
    onIceComplete: (t) => iceDone.push(t),
  });

  const soft = engine.startCook({ platform: 'slack', channelId: 'C1', userId: 'U1', presetId: 'soft' });
  const medium = engine.startCook({ platform: 'slack', channelId: 'C1', userId: 'U2', presetId: 'medium' });
  const hard = engine.startCook({ platform: 'slack', channelId: 'C1', userId: 'U3', presetId: 'hard' });

  assert.equal(soft.ok, true);
  assert.equal(medium.ok, true);
  assert.equal(hard.ok, true);

  fake.advance(359_000);
  assert.equal(cookDone.length, 0);
  assert.equal(engine.getStatus({ platform: 'slack', channelId: 'C1', userId: 'U1' }).own.remainingSec, 1);

  fake.advance(1_000);
  assert.equal(cookDone.length, 1);
  assert.equal(cookDone[0].userId, 'U1');
  assert.equal(cookDone[0].phase, PHASES.AWAITING_ICE);

  // Even after advancing another 5 minutes, U1's ice bath must NOT auto-start.
  fake.advance(120_000);
  assert.equal(cookDone.length, 2);
  assert.equal(cookDone[1].userId, 'U2');
  assert.equal(iceDone.length, 0);
  assert.equal(engine.getStatus({ platform: 'slack', channelId: 'C1', userId: 'U1' }).own.phase, PHASES.AWAITING_ICE);

  // Hard completes at 660s (180s after medium at 480s).
  fake.advance(180_000);
  assert.equal(cookDone.length, 3);
  assert.equal(cookDone[2].userId, 'U3');
  assert.equal(iceDone.length, 0);
});

test('explicit ice bath runs for 120s and clears timer on completion', () => {
  const fake = createFakeClock();
  const iceDone = [];

  const engine = new TimerEngine({
    clock: fake.clock,
    schedule: fake.schedule,
    cancelSchedule: fake.cancelSchedule,
    onIceComplete: (t) => iceDone.push(t),
  });

  engine.startCook({ platform: 'discord', channelId: 'CH1', userId: 'U1', presetId: 'soft' });

  // Cannot start ice bath while cooking is still in progress.
  const tooEarly = engine.startIce({ platform: 'discord', channelId: 'CH1', userId: 'U1' });
  assert.equal(tooEarly.ok, false);
  assert.equal(tooEarly.reason, 'cooking_in_progress');

  fake.advance(360_000);
  const ice = engine.startIce({ platform: 'discord', channelId: 'CH1', userId: 'U1' });
  assert.equal(ice.ok, true);
  assert.equal(ice.wasAwaitingIce, true);
  assert.equal(ice.timer.durationSec, 120);

  fake.advance(119_000);
  assert.equal(iceDone.length, 0);
  fake.advance(1_000);
  assert.equal(iceDone.length, 1);
  assert.equal(iceDone[0].cookPreset.id, 'soft');
  assert.equal(engine.getStatus({ platform: 'discord', channelId: 'CH1', userId: 'U1' }).own, null);
});

test('early timer wakeup reschedules against monotonic deadline without firing early', () => {
  const fake = createFakeClock();
  const cookDone = [];

  const engine = new TimerEngine({
    clock: fake.clock,
    schedule: fake.schedule,
    cancelSchedule: fake.cancelSchedule,
    onCookComplete: (t) => cookDone.push(t),
  });

  engine.startCook({ platform: 'cli', channelId: 'kitchen', userId: 'alice', presetId: 'soft' });
  fake.triggerEarly(100_000);
  assert.equal(cookDone.length, 0);
  assert.equal(fake.pendingCount(), 1);
  assert.equal(engine.getStatus({ platform: 'cli', channelId: 'kitchen', userId: 'alice' }).own.remainingSec, 260);

  fake.advance(260_000);
  assert.equal(cookDone.length, 1);
});

test('per-user and per-channel concurrent timers are isolated and cancellable', () => {
  const fake = createFakeClock();
  const engine = new TimerEngine({
    clock: fake.clock,
    schedule: fake.schedule,
    cancelSchedule: fake.cancelSchedule,
  });

  assert.equal(
    engine.startCook({ platform: 'slack', channelId: 'C1', userId: 'U1', presetId: 'soft' }).ok,
    true
  );
  // Same user in a different channel is independent.
  assert.equal(
    engine.startCook({ platform: 'slack', channelId: 'C2', userId: 'U1', presetId: 'hard' }).ok,
    true
  );
  // Duplicate timer for same user in same channel is rejected.
  const dup = engine.startCook({ platform: 'slack', channelId: 'C1', userId: 'U1', presetId: 'medium' });
  assert.equal(dup.ok, false);
  assert.equal(dup.reason, 'already_running');

  // Cancel in C1 does not affect C2.
  const cancelled = engine.cancel({ platform: 'slack', channelId: 'C1', userId: 'U1' });
  assert.equal(cancelled.ok, true);
  assert.equal(engine.getStatus({ platform: 'slack', channelId: 'C1', userId: 'U1' }).own, null);
  assert.equal(engine.getStatus({ platform: 'slack', channelId: 'C2', userId: 'U1' }).own.preset.id, 'hard');

  engine.shutdown();
  assert.equal(fake.pendingCount(), 0);
  assert.equal(engine.listActiveTimers().length, 0);
});

test('setSpeedFactor recalculates active deadlines from remaining logical time', () => {
  const fake = createFakeClock();
  const cookDone = [];
  const engine = new TimerEngine({
    clock: fake.clock,
    schedule: fake.schedule,
    cancelSchedule: fake.cancelSchedule,
    onCookComplete: (t) => cookDone.push(t),
  });

  engine.startCook({ platform: 'cli', channelId: 'kitchen', userId: 'alice', presetId: 'soft' });
  // Advance 60s at 1x -> 300s logical time remaining.
  fake.advance(60_000);
  assert.equal(engine.getStatus({ platform: 'cli', channelId: 'kitchen', userId: 'alice' }).own.remainingSec, 300);

  // Switch to 60x -> 300s logical time should complete in 5s real time.
  engine.setSpeedFactor(60);
  assert.equal(engine.getStatus({ platform: 'cli', channelId: 'kitchen', userId: 'alice' }).own.remainingSec, 300);

  fake.advance(4_000);
  assert.equal(cookDone.length, 0);
  fake.advance(1_000);
  assert.equal(cookDone.length, 1);
});

test('timer IDs do not collide across separate TimerEngine instances (restarts)', () => {
  const firstEngine = new TimerEngine();
  const secondEngine = new TimerEngine();

  const beforeRestart = firstEngine.startCook({
    platform: 'slack',
    channelId: 'C1',
    userId: 'U1',
    presetId: 'soft',
  }).timer;
  const afterRestart = secondEngine.startCook({
    platform: 'slack',
    channelId: 'C1',
    userId: 'U1',
    presetId: 'hard',
  }).timer;

  assert.notEqual(beforeRestart.id, afterRestart.id);
  const staleCancel = secondEngine.cancel({
    platform: 'slack',
    channelId: 'C1',
    userId: 'U1',
    expectedTimerId: beforeRestart.id,
  });
  assert.equal(staleCancel.ok, false);
  assert.equal(staleCancel.reason, 'stale_timer');

  firstEngine.shutdown();
  secondEngine.shutdown();
});
