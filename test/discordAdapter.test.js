import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { MessageFlags } from 'discord.js';
import {
  buildSlashCommandData,
  createDiscordAdapter,
  encodeButtonId,
} from '../src/adapters/discord.js';
import { ACTIONS } from '../src/engine/commandRouter.js';
import { TimerEngine } from '../src/engine/timerEngine.js';

test('buildSlashCommandData exposes all required /egg subcommands', () => {
  const json = buildSlashCommandData().toJSON();
  assert.equal(json.name, 'egg');
  const names = json.options.map((o) => o.name);
  assert.deepEqual(names, ['soft', 'medium', 'hard', 'ice', 'status', 'cancel', 'help']);
});

test('Discord adapter handles slash commands, button ownership checks, and notifications', async () => {
  const client = new EventEmitter();
  const sent = [];
  const engine = new TimerEngine();
  const adapter = createDiscordAdapter({
    client,
    engine,
    sendToChannel: async (channelId, payload) => {
      sent.push({ channelId, payload });
    },
  });

  const replies = [];
  await adapter.handleInteraction({
    isChatInputCommand: () => true,
    isButton: () => false,
    commandName: 'egg',
    channelId: 'D_CH_1',
    user: { id: 'U_1' },
    options: { getSubcommand: () => 'hard' },
    reply: async (payload) => replies.push(payload),
  });

  assert.equal(replies.length, 1);
  assert.match(replies[0].embeds[0].toJSON().title, /Hard egg timer started \(11:00\)/);

  // Another user clicking U_1's cancel button is rejected ephemerally.
  const otherReplies = [];
  await adapter.handleInteraction({
    isChatInputCommand: () => false,
    isButton: () => true,
    customId: encodeButtonId(ACTIONS.CANCEL, 'U_1'),
    channelId: 'D_CH_1',
    user: { id: 'U_2' },
    reply: async (payload) => otherReplies.push(payload),
  });
  assert.equal(otherReplies.length, 1);
  assert.equal(otherReplies[0].flags, MessageFlags.Ephemeral);
  assert.match(otherReplies[0].content, /belongs to <@U_1>/);

  // Notify cook completion posts a pingable plain-text alert (no Embed Links required) with the Start 2:00 Ice Bath button.
  const activeTimer = engine.getStatus({
    platform: 'discord',
    channelId: 'D_CH_1',
    userId: 'U_1',
  }).own;
  await adapter.notifyCookComplete(activeTimer);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].channelId, 'D_CH_1');
  assert.match(sent[0].payload.content, /<@U_1>/);
  assert.equal(sent[0].payload.embeds, undefined);
  const buttonJson = sent[0].payload.components[0].toJSON().components[0];
  assert.equal(buttonJson.custom_id, `${ACTIONS.START_ICE}:U_1:${activeTimer.id}`);

  // Owner clicking cancel with matching timerId succeeds.
  const ownerCancelReplies = [];
  await adapter.handleInteraction({
    isChatInputCommand: () => false,
    isButton: () => true,
    customId: encodeButtonId(ACTIONS.CANCEL, 'U_1', activeTimer.id),
    channelId: 'D_CH_1',
    user: { id: 'U_1' },
    reply: async (payload) => ownerCancelReplies.push(payload),
  });
  assert.match(ownerCancelReplies[0].embeds[0].toJSON().title, /Timer cancelled/);

  // Clicking the old Cancel button after starting a new timer does not cancel the new timer.
  await adapter.handleInteraction({
    isChatInputCommand: () => true,
    isButton: () => false,
    commandName: 'egg',
    channelId: 'D_CH_1',
    user: { id: 'U_1' },
    options: { getSubcommand: () => 'soft' },
    reply: async () => {},
  });
  const staleReplies = [];
  await adapter.handleInteraction({
    isChatInputCommand: () => false,
    isButton: () => true,
    customId: encodeButtonId(ACTIONS.CANCEL, 'U_1', activeTimer.id),
    channelId: 'D_CH_1',
    user: { id: 'U_1' },
    reply: async (payload) => staleReplies.push(payload),
  });
  assert.match(staleReplies[0].embeds[0].toJSON().title, /Button expired/);
  assert.equal(
    engine.getStatus({ platform: 'discord', channelId: 'D_CH_1', userId: 'U_1' }).own.preset.id,
    'soft'
  );

  engine.shutdown();
});
