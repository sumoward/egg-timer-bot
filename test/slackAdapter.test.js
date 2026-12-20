import test from 'node:test';
import assert from 'node:assert/strict';
import { createSlackAdapter, formatSlackMessage } from '../src/adapters/slack.js';
import { ACTIONS } from '../src/engine/commandRouter.js';
import { TimerEngine } from '../src/engine/timerEngine.js';

function createMockBoltApp() {
  const commands = new Map();
  const actions = [];
  return {
    command(name, handler) {
      commands.set(name, handler);
    },
    action(pattern, handler) {
      actions.push({ pattern, handler });
    },
    async invokeCommand(name, payload) {
      const handler = commands.get(name);
      assert.ok(handler, `No command handler registered for ${name}`);
      let acked = false;
      const responses = [];
      await handler({
        command: payload,
        ack: async () => {
          acked = true;
        },
        respond: async (msg) => {
          responses.push(msg);
        },
      });
      return { acked, responses };
    },
    async invokeAction(actionId, body, value = '*:*') {
      const match = actions.find((entry) =>
        entry.pattern instanceof RegExp ? entry.pattern.test(actionId) : entry.pattern === actionId
      );
      assert.ok(match, `No action handler registered for ${actionId}`);
      let acked = false;
      const responses = [];
      await match.handler({
        action: { action_id: actionId, value },
        body,
        ack: async () => {
          acked = true;
        },
        respond: async (msg) => {
          responses.push(msg);
        },
      });
      return { acked, responses };
    },
  };
}

test('Slack adapter handles /egg slash command, cook completion button, and ice bath click', async () => {
  const posted = [];
  const app = createMockBoltApp();
  const engine = new TimerEngine();
  const adapter = createSlackAdapter({
    app,
    engine,
    postMessage: async (channel, payload) => {
      posted.push({ channel, payload });
    },
  });

  const startRes = await app.invokeCommand('/egg', {
    channel_id: 'C_KITCHEN',
    user_id: 'U_BRIAN',
    text: 'medium',
  });
  assert.equal(startRes.acked, true);
  assert.equal(startRes.responses.length, 1);
  assert.match(startRes.responses[0].text, /Medium egg timer started \(08:00\)/);
  assert.equal(startRes.responses[0].response_type, 'in_channel');

  // Simulate cooking completion notification.
  const activeTimer = engine.getStatus({
    platform: 'slack',
    channelId: 'C_KITCHEN',
    userId: 'U_BRIAN',
  }).own;
  await adapter.notifyCookComplete(activeTimer);
  assert.equal(posted.length, 1);
  assert.equal(posted[0].channel, 'C_KITCHEN');
  const actionBlock = posted[0].payload.blocks.find((b) => b.type === 'actions');
  assert.equal(actionBlock.elements[0].action_id, ACTIONS.START_ICE);
  assert.equal(actionBlock.elements[0].style, 'primary');

  // Another user clicking U_BRIAN's Cancel button must be rejected and not cancel their own timer.
  const cancelBtnValue = startRes.responses[0].blocks[1].elements[1].value;
  await app.invokeCommand('/egg', {
    channel_id: 'C_KITCHEN',
    user_id: 'U_SAM',
    text: 'soft',
  });
  const otherClick = await app.invokeAction(
    ACTIONS.CANCEL,
    { channel: { id: 'C_KITCHEN' }, user: { id: 'U_SAM' } },
    cancelBtnValue
  );
  assert.equal(otherClick.responses[0].response_type, 'ephemeral');
  assert.match(otherClick.responses[0].text, /belongs to <@U_BRIAN>/);
  assert.ok(engine.getStatus({ platform: 'slack', channelId: 'C_KITCHEN', userId: 'U_SAM' }).own);

  // Owner clicking Cancel succeeds, and clicking the stale button after starting a new timer is rejected.
  const cancelRes = await app.invokeAction(
    ACTIONS.CANCEL,
    { channel: { id: 'C_KITCHEN' }, user: { id: 'U_BRIAN' } },
    cancelBtnValue
  );
  assert.equal(cancelRes.acked, true);
  assert.match(cancelRes.responses[0].text, /Timer cancelled/);

  await app.invokeCommand('/egg', {
    channel_id: 'C_KITCHEN',
    user_id: 'U_BRIAN',
    text: 'hard',
  });
  const staleRes = await app.invokeAction(
    ACTIONS.CANCEL,
    { channel: { id: 'C_KITCHEN' }, user: { id: 'U_BRIAN' } },
    cancelBtnValue
  );
  assert.match(staleRes.responses[0].text, /Button expired/);
  assert.equal(
    engine.getStatus({ platform: 'slack', channelId: 'C_KITCHEN', userId: 'U_BRIAN' }).own.preset.id,
    'hard'
  );

  engine.shutdown();
});

test('formatSlackMessage omits non-Slack secondary button style', () => {
  const payload = formatSlackMessage({
    title: 'Test',
    text: 'Hello',
    actions: [
      { id: ACTIONS.STATUS, label: 'Status', style: 'secondary' },
      { id: ACTIONS.CANCEL, label: 'Cancel', style: 'danger' },
    ],
    ephemeral: true,
  });
  assert.equal(payload.response_type, 'ephemeral');
  const buttons = payload.blocks[1].elements;
  assert.equal('style' in buttons[0], false);
  assert.equal(buttons[1].style, 'danger');
});

test('Slack adapter falls back to slash-command respond when chat.postMessage fails in an unjoined channel', async () => {
  const app = createMockBoltApp();
  const engine = new TimerEngine();
  const adapter = createSlackAdapter({
    app,
    engine,
    postMessage: async () => {
      throw new Error('not_in_channel');
    },
  });

  const startRes = await app.invokeCommand('/egg', {
    channel_id: 'C_UNJOINED',
    user_id: 'U_BRIAN',
    text: 'soft',
  });
  assert.equal(startRes.responses.length, 1);

  const activeTimer = engine.getStatus({
    platform: 'slack',
    channelId: 'C_UNJOINED',
    userId: 'U_BRIAN',
  }).own;
  await adapter.notifyCookComplete(activeTimer);

  // Fallback delivered the completion alert via the slash-command respond callback.
  assert.equal(startRes.responses.length, 2);
  assert.match(startRes.responses[1].text, /Soft egg cooking complete!/);

  engine.shutdown();
});
