import { App } from '@slack/bolt';
import { ACTIONS, createCommandRouter } from '../engine/commandRouter.js';
import { TimerEngine } from '../engine/timerEngine.js';

export const SLACK_PLATFORM = 'slack';

const PUBLIC_ACTIONS = new Set([
  ACTIONS.PRESET_SOFT,
  ACTIONS.PRESET_MEDIUM,
  ACTIONS.PRESET_HARD,
]);

export function encodeSlackButtonValue(action, ownerUserId = null) {
  const owner = PUBLIC_ACTIONS.has(action.id) || !ownerUserId ? '*' : ownerUserId;
  const timerId = action.timerId ?? '*';
  return `${owner}:${timerId}`;
}

export function decodeSlackButtonValue(value) {
  const [ownerUserId = '*', timerId = '*'] = String(value ?? '').split(':');
  return {
    ownerUserId,
    timerId: timerId === '*' ? null : timerId,
  };
}

export function formatSlackMessage(response, ownerUserId = null) {
  const blocks = [
    {
      type: 'section',
      text: {
        type: 'mrkdwn',
        text: `*${response.title}*\n${response.text}`,
      },
    },
  ];

  if (Array.isArray(response.actions) && response.actions.length > 0) {
    blocks.push({
      type: 'actions',
      elements: response.actions.map((action) => {
        const element = {
          type: 'button',
          action_id: action.id,
          value: encodeSlackButtonValue(action, ownerUserId),
          text: {
            type: 'plain_text',
            text: action.label,
          },
        };
        if (action.style === 'primary' || action.style === 'danger') {
          element.style = action.style;
        }
        return element;
      }),
    });
  }

  return {
    text: `${response.title} — ${response.text}`,
    blocks,
    response_type: response.ephemeral ? 'ephemeral' : 'in_channel',
  };
}

export function createSlackAdapter({ app, engine, postMessage } = {}) {
  if (!app) {
    throw new Error('createSlackAdapter requires a Bolt app instance');
  }
  if (!engine) {
    throw new Error('createSlackAdapter requires a TimerEngine instance');
  }

  const router = createCommandRouter(engine, {
    mentionUser: (userId) => `<@${userId}>`,
  });

  const responders = new Map();

  const sendChannelMessage =
    postMessage ??
    (async (channel, payload) => {
      await app.client.chat.postMessage({
        channel,
        text: payload.text,
        blocks: payload.blocks,
      });
    });

  async function deliverAlert(timer, payload) {
    const scopeKey = `${timer.channelId}:${timer.userId}`;
    try {
      await sendChannelMessage(timer.channelId, payload);
    } catch (err) {
      const fallback = responders.get(scopeKey);
      if (!fallback) {
        throw err;
      }
      await fallback({
        ...payload,
        response_type: 'in_channel',
        replace_original: false,
      });
    }
  }

  app.command('/egg', async ({ command, ack, respond }) => {
    await ack();
    responders.set(`${command.channel_id}:${command.user_id}`, respond);
    const response = router.handleCommand({
      platform: SLACK_PLATFORM,
      channelId: command.channel_id,
      userId: command.user_id,
      text: command.text ?? '',
    });
    await respond(formatSlackMessage(response, command.user_id));
  });

  app.action(/^egg_/, async ({ action, body, ack, respond }) => {
    await ack();
    const channelId = body.channel?.id ?? body.container?.channel_id ?? 'unknown';
    const userId = body.user?.id ?? 'unknown';
    const { ownerUserId, timerId } = decodeSlackButtonValue(action.value);
    if (ownerUserId !== '*' && ownerUserId !== userId) {
      await respond({
        text: `That button belongs to <@${ownerUserId}>. Use /egg to manage your own timer.`,
        response_type: 'ephemeral',
        replace_original: false,
      });
      return;
    }
    responders.set(`${channelId}:${userId}`, respond);
    const response = router.handleAction({
      platform: SLACK_PLATFORM,
      channelId,
      userId,
      actionId: action.action_id,
      expectedTimerId: timerId,
    });
    if (action.action_id === ACTIONS.CANCEL && response.title === 'Timer cancelled') {
      responders.delete(`${channelId}:${userId}`);
    }
    await respond({
      ...formatSlackMessage(response, userId),
      replace_original: false,
    });
  });

  async function notifyCookComplete(timer) {
    if (timer.platform !== SLACK_PLATFORM) {
      return;
    }
    const payload = formatSlackMessage(router.buildCookCompleteMessage(timer), timer.userId);
    await deliverAlert(timer, payload);
  }

  async function notifyIceComplete(timer) {
    if (timer.platform !== SLACK_PLATFORM) {
      return;
    }
    const payload = formatSlackMessage(router.buildIceCompleteMessage(timer), timer.userId);
    try {
      await deliverAlert(timer, payload);
    } finally {
      responders.delete(`${timer.channelId}:${timer.userId}`);
    }
  }

  return {
    router,
    notifyCookComplete,
    notifyIceComplete,
  };
}

export async function startSlackBot(options = {}) {
  const token = options.token ?? process.env.SLACK_BOT_TOKEN;
  const appToken = options.appToken ?? process.env.SLACK_APP_TOKEN;
  const signingSecret = options.signingSecret ?? process.env.SLACK_SIGNING_SECRET;

  const missing = [];
  if (!token) missing.push('SLACK_BOT_TOKEN');
  if (!appToken) missing.push('SLACK_APP_TOKEN');
  if (!signingSecret) missing.push('SLACK_SIGNING_SECRET');
  if (missing.length > 0) {
    throw new Error(`Missing required Slack environment variables: ${missing.join(', ')}`);
  }

  let adapter = null;
  const engine =
    options.engine ??
    new TimerEngine({
      onCookComplete: (timer) => {
        adapter?.notifyCookComplete(timer).catch((err) => {
          console.error('[slack] failed to post cook completion:', err);
        });
      },
      onIceComplete: (timer) => {
        adapter?.notifyIceComplete(timer).catch((err) => {
          console.error('[slack] failed to post ice completion:', err);
        });
      },
    });

  const app = new App({
    token,
    appToken,
    signingSecret,
    socketMode: true,
  });

  adapter = createSlackAdapter({ app, engine });
  await app.start();

  return {
    app,
    engine,
    adapter,
    async stop() {
      engine.shutdown();
      await app.stop();
    },
  };
}
