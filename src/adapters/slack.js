import { App } from '@slack/bolt';
import { createCommandRouter } from '../engine/commandRouter.js';
import { TimerEngine } from '../engine/timerEngine.js';

export const SLACK_PLATFORM = 'slack';

export function formatSlackMessage(response) {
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
          value: action.id,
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

  const sendChannelMessage =
    postMessage ??
    (async (channel, payload) => {
      await app.client.chat.postMessage({
        channel,
        text: payload.text,
        blocks: payload.blocks,
      });
    });

  app.command('/egg', async ({ command, ack, respond }) => {
    await ack();
    const response = router.handleCommand({
      platform: SLACK_PLATFORM,
      channelId: command.channel_id,
      userId: command.user_id,
      text: command.text ?? '',
    });
    await respond(formatSlackMessage(response));
  });

  app.action(/^egg_/, async ({ action, body, ack, respond }) => {
    await ack();
    const channelId = body.channel?.id ?? body.container?.channel_id ?? 'unknown';
    const userId = body.user?.id ?? 'unknown';
    const response = router.handleAction({
      platform: SLACK_PLATFORM,
      channelId,
      userId,
      actionId: action.action_id,
    });
    await respond({
      ...formatSlackMessage(response),
      replace_original: false,
    });
  });

  async function notifyCookComplete(timer) {
    if (timer.platform !== SLACK_PLATFORM) {
      return;
    }
    const payload = formatSlackMessage(router.buildCookCompleteMessage(timer));
    await sendChannelMessage(timer.channelId, payload);
  }

  async function notifyIceComplete(timer) {
    if (timer.platform !== SLACK_PLATFORM) {
      return;
    }
    const payload = formatSlackMessage(router.buildIceCompleteMessage(timer));
    await sendChannelMessage(timer.channelId, payload);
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
