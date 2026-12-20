import test from 'node:test';
import assert from 'node:assert/strict';
import { ACTIONS, createCommandRouter, parseCommandText } from '../src/engine/commandRouter.js';
import { TimerEngine } from '../src/engine/timerEngine.js';

test('parseCommandText handles slash commands, bare subcommands, and unknown inputs', () => {
  assert.equal(parseCommandText('/egg soft').command, 'soft');
  assert.equal(parseCommandText('  MEDIUM ').command, 'medium');
  assert.equal(parseCommandText('/egg hard').command, 'hard');
  assert.equal(parseCommandText('/egg ice').command, 'ice');
  assert.equal(parseCommandText('/egg status').command, 'status');
  assert.equal(parseCommandText('/egg cancel').command, 'cancel');
  assert.equal(parseCommandText('/egg help').command, 'help');
  assert.equal(parseCommandText('').command, 'help');
  assert.equal(parseCommandText('/egg scramble').command, 'unknown');
});

test('commandRouter coordinates cook, status, cancel, help, and ice actions', () => {
  const engine = new TimerEngine();
  const router = createCommandRouter(engine);

  const help = router.handleCommand({
    platform: 'cli',
    channelId: 'kitchen',
    userId: 'alice',
    text: '/egg help',
  });
  assert.match(help.text, /06:00/);
  assert.match(help.text, /08:00/);
  assert.match(help.text, /11:00/);
  assert.match(help.text, /02:00/);
  assert.equal(help.actions.length, 3);

  const started = router.handleCommand({
    platform: 'cli',
    channelId: 'kitchen',
    userId: 'alice',
    text: '/egg soft',
  });
  assert.match(started.title, /Soft egg timer started \(06:00\)/);
  assert.equal(started.ephemeral, false);

  const status = router.handleCommand({
    platform: 'cli',
    channelId: 'kitchen',
    userId: 'alice',
    text: '/egg status',
  });
  assert.match(status.text, /Soft \(runny & golden\)/);

  const cancelled = router.handleAction({
    platform: 'cli',
    channelId: 'kitchen',
    userId: 'alice',
    actionId: ACTIONS.CANCEL,
  });
  assert.match(cancelled.title, /Timer cancelled/);

  // Standalone ice bath is allowed when no cooking timer is active.
  const ice = router.handleAction({
    platform: 'cli',
    channelId: 'kitchen',
    userId: 'alice',
    actionId: ACTIONS.START_ICE,
  });
  assert.match(ice.title, /Ice bath started \(02:00\)/);

  engine.shutdown();
});
