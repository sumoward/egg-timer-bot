import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  Client,
  EmbedBuilder,
  GatewayIntentBits,
  MessageFlags,
  REST,
  Routes,
  SlashCommandBuilder,
} from 'discord.js';
import { ACTIONS, createCommandRouter } from '../engine/commandRouter.js';
import { TimerEngine } from '../engine/timerEngine.js';

export const DISCORD_PLATFORM = 'discord';

const PUBLIC_ACTIONS = new Set([
  ACTIONS.PRESET_SOFT,
  ACTIONS.PRESET_MEDIUM,
  ACTIONS.PRESET_HARD,
]);

export function buildSlashCommandData() {
  return new SlashCommandBuilder()
    .setName('egg')
    .setDescription('egg, exactly. — boiling & ice-bath timer for large fridge-cold eggs')
    .addSubcommand((sub) =>
      sub.setName('soft').setDescription('Soft egg — 6:00 (runny & golden)')
    )
    .addSubcommand((sub) =>
      sub.setName('medium').setDescription('Medium egg — 8:00 (jammy centre)')
    )
    .addSubcommand((sub) =>
      sub.setName('hard').setDescription('Hard egg — 11:00 (firm all the way)')
    )
    .addSubcommand((sub) =>
      sub.setName('ice').setDescription('Start separate 2:00 ice bath after cooking')
    )
    .addSubcommand((sub) =>
      sub.setName('status').setDescription('Check your timer and active timers in this channel')
    )
    .addSubcommand((sub) =>
      sub.setName('cancel').setDescription('Cancel your active timer in this channel')
    )
    .addSubcommand((sub) =>
      sub.setName('help').setDescription('Show presets and usage instructions')
    );
}

function mapButtonStyle(style) {
  if (style === 'primary') return ButtonStyle.Primary;
  if (style === 'danger') return ButtonStyle.Danger;
  return ButtonStyle.Secondary;
}

export function encodeButtonId(actionId, ownerUserId, timerId = null) {
  const owner = PUBLIC_ACTIONS.has(actionId) || !ownerUserId ? '*' : ownerUserId;
  return `${actionId}:${owner}:${timerId ?? '*'}`;
}

export function decodeButtonId(customId) {
  const [actionId, ownerUserId = '*', timerId = '*'] = String(customId ?? '').split(':');
  return { actionId, ownerUserId, timerId: timerId === '*' ? null : timerId };
}

export function formatDiscordAlertMessage(response, ownerUserId = null) {
  const components = [];
  if (Array.isArray(response.actions) && response.actions.length > 0) {
    const row = new ActionRowBuilder();
    for (const action of response.actions.slice(0, 5)) {
      row.addComponents(
        new ButtonBuilder()
          .setCustomId(encodeButtonId(action.id, ownerUserId, action.timerId ?? null))
          .setLabel(action.label)
          .setStyle(mapButtonStyle(action.style))
      );
    }
    components.push(row);
  }

  return {
    content: `**${response.title}**\n${response.text}`,
    components,
  };
}

export function formatDiscordMessage(response, ownerUserId = null) {
  const embed = new EmbedBuilder()
    .setTitle(response.title)
    .setDescription(response.text)
    .setColor(0xf59e0b);

  const components = [];
  if (Array.isArray(response.actions) && response.actions.length > 0) {
    const row = new ActionRowBuilder();
    for (const action of response.actions.slice(0, 5)) {
      row.addComponents(
        new ButtonBuilder()
          .setCustomId(encodeButtonId(action.id, ownerUserId, action.timerId ?? null))
          .setLabel(action.label)
          .setStyle(mapButtonStyle(action.style))
      );
    }
    components.push(row);
  }

  const payload = {
    embeds: [embed],
    components,
  };

  if (response.ephemeral) {
    payload.flags = MessageFlags.Ephemeral;
  }

  return payload;
}

export function createDiscordAdapter({ client, engine, sendToChannel } = {}) {
  if (!client) {
    throw new Error('createDiscordAdapter requires a Discord client instance');
  }
  if (!engine) {
    throw new Error('createDiscordAdapter requires a TimerEngine instance');
  }

  const router = createCommandRouter(engine, {
    mentionUser: (userId) => `<@${userId}>`,
  });

  const deliverToChannel =
    sendToChannel ??
    (async (channelId, payload) => {
      const channel = await client.channels.fetch(channelId);
      if (channel && typeof channel.send === 'function') {
        await channel.send(payload);
      }
    });

  async function handleInteraction(interaction) {
    if (interaction.isChatInputCommand?.() && interaction.commandName === 'egg') {
      const sub = interaction.options.getSubcommand(false) ?? 'help';
      const response = router.handleCommand({
        platform: DISCORD_PLATFORM,
        channelId: interaction.channelId,
        userId: interaction.user.id,
        text: sub,
      });
      await interaction.reply(formatDiscordMessage(response, interaction.user.id));
      return;
    }

    if (interaction.isButton?.() && String(interaction.customId).startsWith('egg_')) {
      const { actionId, ownerUserId, timerId } = decodeButtonId(interaction.customId);
      if (ownerUserId !== '*' && ownerUserId !== interaction.user.id) {
        await interaction.reply({
          content: `That button belongs to <@${ownerUserId}>. Use \`/egg\` to manage your own timer.`,
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      const response = router.handleAction({
        platform: DISCORD_PLATFORM,
        channelId: interaction.channelId,
        userId: interaction.user.id,
        actionId,
        expectedTimerId: timerId,
      });
      await interaction.reply(formatDiscordMessage(response, interaction.user.id));
    }
  }

  client.on('interactionCreate', (interaction) => {
    handleInteraction(interaction).catch((err) => {
      console.error('[discord] interaction handler error:', err);
    });
  });

  async function notifyCookComplete(timer) {
    if (timer.platform !== DISCORD_PLATFORM) {
      return;
    }
    const payload = formatDiscordAlertMessage(router.buildCookCompleteMessage(timer), timer.userId);
    await deliverToChannel(timer.channelId, payload);
  }

  async function notifyIceComplete(timer) {
    if (timer.platform !== DISCORD_PLATFORM) {
      return;
    }
    const payload = formatDiscordAlertMessage(router.buildIceCompleteMessage(timer), timer.userId);
    await deliverToChannel(timer.channelId, payload);
  }

  return {
    router,
    handleInteraction,
    notifyCookComplete,
    notifyIceComplete,
  };
}

export async function registerDiscordCommands(options = {}) {
  const token = options.token ?? process.env.DISCORD_TOKEN;
  const clientId = options.clientId ?? process.env.DISCORD_CLIENT_ID;
  const guildId = options.guildId ?? process.env.DISCORD_GUILD_ID;

  const missing = [];
  if (!token) missing.push('DISCORD_TOKEN');
  if (!clientId) missing.push('DISCORD_CLIENT_ID');
  if (missing.length > 0) {
    throw new Error(`Missing required Discord environment variables: ${missing.join(', ')}`);
  }

  const rest = new REST({ version: '10' }).setToken(token);
  const body = buildSlashCommandData().toJSON();

  if (guildId) {
    await rest.post(Routes.applicationGuildCommands(clientId, guildId), { body });
    return { scope: 'guild', guildId };
  }

  await rest.post(Routes.applicationCommands(clientId), { body });
  return { scope: 'global' };
}

export async function startDiscordBot(options = {}) {
  const token = options.token ?? process.env.DISCORD_TOKEN;
  if (!token) {
    throw new Error('Missing required Discord environment variable: DISCORD_TOKEN');
  }

  let adapter = null;
  const engine =
    options.engine ??
    new TimerEngine({
      onCookComplete: (timer) => {
        adapter?.notifyCookComplete(timer).catch((err) => {
          console.error('[discord] failed to post cook completion:', err);
        });
      },
      onIceComplete: (timer) => {
        adapter?.notifyIceComplete(timer).catch((err) => {
          console.error('[discord] failed to post ice completion:', err);
        });
      },
    });

  const client = new Client({
    intents: [GatewayIntentBits.Guilds],
  });

  adapter = createDiscordAdapter({ client, engine });
  await client.login(token);

  return {
    client,
    engine,
    adapter,
    async stop() {
      engine.shutdown();
      await client.destroy();
    },
  };
}
