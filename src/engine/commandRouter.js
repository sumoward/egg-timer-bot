import {
  COOK_PRESETS,
  ICE_BATH_PRESET,
  PRESET_ORDER,
  formatDuration,
  formatWallTime,
} from './presets.js';
import { PHASES } from './timerEngine.js';

export const ACTIONS = Object.freeze({
  START_ICE: 'egg_start_ice',
  CANCEL: 'egg_cancel',
  STATUS: 'egg_status',
  PRESET_SOFT: 'egg_preset_soft',
  PRESET_MEDIUM: 'egg_preset_medium',
  PRESET_HARD: 'egg_preset_hard',
});

const ACTION_TO_COMMAND = Object.freeze({
  [ACTIONS.START_ICE]: 'ice',
  [ACTIONS.CANCEL]: 'cancel',
  [ACTIONS.STATUS]: 'status',
  [ACTIONS.PRESET_SOFT]: 'soft',
  [ACTIONS.PRESET_MEDIUM]: 'medium',
  [ACTIONS.PRESET_HARD]: 'hard',
});

export function parseCommandText(rawText) {
  const cleaned = String(rawText ?? '').trim();
  if (!cleaned) {
    return { command: 'help', args: [] };
  }

  const tokens = cleaned.split(/\s+/);
  let index = 0;
  const first = tokens[0].toLowerCase();
  if (first === '/egg' || first === 'egg') {
    index = 1;
  }

  const sub = (tokens[index] ?? 'help').toLowerCase();
  const args = tokens.slice(index + 1);

  if (['soft', 'medium', 'hard', 'ice', 'status', 'cancel', 'help'].includes(sub)) {
    return { command: sub, args };
  }

  return { command: 'unknown', raw: sub, args };
}

function formatTimerLine(timer, mentionUser) {
  const who = mentionUser ? mentionUser(timer.userId) : timer.userId;
  if (timer.phase === PHASES.COOKING) {
    return `${who}: ${timer.preset.label} (${timer.preset.description}) — ${formatDuration(timer.remainingSec)} left (done ~${formatWallTime(timer.endsAtWallMs)})`;
  }
  if (timer.phase === PHASES.AWAITING_ICE) {
    return `${who}: ${timer.cookPreset?.label ?? 'Egg'} cooking done — waiting for you to start the 2:00 ice bath (/egg ice)`;
  }
  return `${who}: Ice bath — ${formatDuration(timer.remainingSec)} left (done ~${formatWallTime(timer.endsAtWallMs)})`;
}

export function createCommandRouter(engine, options = {}) {
  const mentionUser = options.mentionUser ?? ((userId) => `@${userId}`);

  function buildHelpResponse() {
    const presetLines = PRESET_ORDER.map((id) => {
      const p = COOK_PRESETS[id];
      return `• /egg ${p.id} — ${p.label} (${formatDuration(p.durationSec)}): ${p.description}`;
    });

    return {
      title: 'egg, exactly. — Chat Timer',
      text: [
        'For large, fridge-cold eggs lowered into gently boiling water:',
        ...presetLines,
        `• /egg ice — ${ICE_BATH_PRESET.label} (${formatDuration(ICE_BATH_PRESET.durationSec)}): start separately after cooking finishes`,
        '• /egg status — check your timer and active timers in this channel',
        '• /egg cancel — cancel your active timer in this channel',
        '• /egg help — show this guide',
      ].join('\n'),
      actions: [
        { id: ACTIONS.PRESET_SOFT, label: 'Soft (6:00)', style: 'primary' },
        { id: ACTIONS.PRESET_MEDIUM, label: 'Medium (8:00)', style: 'primary' },
        { id: ACTIONS.PRESET_HARD, label: 'Hard (11:00)', style: 'primary' },
      ],
      ephemeral: true,
    };
  }

  function handleCookPreset(ctx, presetId) {
    const result = engine.startCook({ ...ctx, presetId });
    if (!result.ok) {
      if (result.reason === 'already_running') {
        const current = result.existing;
        return {
          title: 'Timer already running',
          text: `You already have a ${current.preset.label.toLowerCase()} timer running in this channel with ${formatDuration(current.remainingSec)} remaining. Run /egg cancel first if you want to start a different timer.`,
          actions: [
            { id: ACTIONS.STATUS, label: 'Check Status', style: 'secondary' },
            { id: ACTIONS.CANCEL, label: 'Cancel Timer', style: 'danger', timerId: current.id },
          ],
          ephemeral: true,
        };
      }
      return {
        title: 'Unknown preset',
        text: 'Use /egg soft, /egg medium, or /egg hard.',
        actions: [],
        ephemeral: true,
      };
    }

    const { timer } = result;
    return {
      title: `${timer.preset.label} egg timer started (${formatDuration(timer.durationSec)})`,
      text: [
        `${mentionUser(timer.userId)} Lower your fridge-cold egg into gently boiling water.`,
        `Preset: ${timer.preset.label} — ${timer.preset.description} (${formatDuration(timer.durationSec)}, ready around ${formatWallTime(timer.endsAtWallMs)}).`,
        'When cooking finishes, I will prompt you to start the separate 2:00 ice bath.',
      ].join('\n'),
      actions: [
        { id: ACTIONS.STATUS, label: 'Status', style: 'secondary' },
        { id: ACTIONS.CANCEL, label: 'Cancel', style: 'danger', timerId: timer.id },
      ],
      ephemeral: false,
    };
  }

  function handleIce(ctx, expectedTimerId = null) {
    const result = engine.startIce({ ...ctx, expectedTimerId });
    if (!result.ok) {
      if (result.reason === 'stale_timer') {
        return {
          title: 'Button expired',
          text: 'That button belonged to an earlier timer and is no longer active.',
          actions: [],
          ephemeral: true,
        };
      }
      if (result.reason === 'cooking_in_progress') {
        const current = result.existing;
        return {
          title: 'Cooking still in progress',
          text: `Your ${current.preset.label.toLowerCase()} egg still has ${formatDuration(current.remainingSec)} left. Wait for cooking to finish (or run /egg cancel) before starting the 2:00 ice bath.`,
          actions: [
            { id: ACTIONS.STATUS, label: 'Status', style: 'secondary' },
            { id: ACTIONS.CANCEL, label: 'Cancel Cooking', style: 'danger', timerId: current.id },
          ],
          ephemeral: true,
        };
      }
      return {
        title: 'Ice bath already running',
        text: `Your 2:00 ice bath is already running with ${formatDuration(result.existing.remainingSec)} remaining.`,
        actions: [
          { id: ACTIONS.STATUS, label: 'Status', style: 'secondary' },
          { id: ACTIONS.CANCEL, label: 'Cancel Ice Bath', style: 'danger', timerId: result.existing.id },
        ],
        ephemeral: true,
      };
    }

    const { timer, wasAwaitingIce } = result;
    const prefix = wasAwaitingIce
      ? `Moving ${timer.cookPreset?.label.toLowerCase() ?? ''} egg into the ice bath.`
      : 'Starting a standalone 2:00 ice bath.';
    return {
      title: `Ice bath started (${formatDuration(timer.durationSec)})`,
      text: `${mentionUser(timer.userId)} ${prefix} Chill for ${formatDuration(timer.durationSec)} (done around ${formatWallTime(timer.endsAtWallMs)}).`,
      actions: [
        { id: ACTIONS.STATUS, label: 'Status', style: 'secondary' },
        { id: ACTIONS.CANCEL, label: 'Cancel', style: 'danger', timerId: timer.id },
      ],
      ephemeral: false,
    };
  }

  function handleStatus(ctx) {
    const { own, channelActive } = engine.getStatus(ctx);
    if (!own && channelActive.length === 0) {
      return {
        title: 'No active timers',
        text: 'No egg timers are currently active in this channel. Start one with /egg soft, /egg medium, or /egg hard.',
        actions: [
          { id: ACTIONS.PRESET_SOFT, label: 'Soft (6:00)', style: 'primary' },
          { id: ACTIONS.PRESET_MEDIUM, label: 'Medium (8:00)', style: 'primary' },
          { id: ACTIONS.PRESET_HARD, label: 'Hard (11:00)', style: 'primary' },
        ],
        ephemeral: true,
      };
    }

    const lines = [];
    if (own) {
      lines.push(`Your timer: ${formatTimerLine(own, mentionUser)}`);
    } else {
      lines.push('You do not have an active timer in this channel.');
    }

    const others = channelActive.filter((t) => t.userId !== ctx.userId);
    if (others.length > 0) {
      lines.push('');
      lines.push(`Other active timers in this channel (${others.length}):`);
      for (const other of others) {
        lines.push(`• ${formatTimerLine(other, mentionUser)}`);
      }
    }

    const actions = [];
    if (own?.phase === PHASES.AWAITING_ICE) {
      actions.push({
        id: ACTIONS.START_ICE,
        label: 'Start 2:00 Ice Bath',
        style: 'primary',
        timerId: own.id,
      });
    }
    if (own) {
      actions.push({ id: ACTIONS.CANCEL, label: 'Cancel Timer', style: 'danger', timerId: own.id });
    }

    return {
      title: 'Egg timer status',
      text: lines.join('\n'),
      actions,
      ephemeral: true,
    };
  }

  function handleCancel(ctx, expectedTimerId = null) {
    const result = engine.cancel({ ...ctx, expectedTimerId });
    if (!result.ok) {
      if (result.reason === 'stale_timer') {
        return {
          title: 'Button expired',
          text: 'That button belonged to an earlier timer and is no longer active.',
          actions: [],
          ephemeral: true,
        };
      }
      return {
        title: 'Nothing to cancel',
        text: 'You do not have an active egg timer in this channel.',
        actions: [],
        ephemeral: true,
      };
    }

    const { cancelled } = result;
    const label =
      cancelled.phase === PHASES.AWAITING_ICE
        ? `${cancelled.cookPreset?.label ?? 'Egg'} ice-bath prompt`
        : `${cancelled.preset.label} timer`;

    return {
      title: 'Timer cancelled',
      text: `${mentionUser(cancelled.userId)} Cancelled your ${label}.`,
      actions: [],
      ephemeral: false,
    };
  }

  function handleCommand({ platform, channelId, userId, text }) {
    const ctx = { platform, channelId, userId };
    const parsed = parseCommandText(text);

    switch (parsed.command) {
      case 'soft':
      case 'medium':
      case 'hard':
        return handleCookPreset(ctx, parsed.command);
      case 'ice':
        return handleIce(ctx);
      case 'status':
        return handleStatus(ctx);
      case 'cancel':
        return handleCancel(ctx);
      case 'help':
        return buildHelpResponse();
      default:
        return {
          title: 'Unknown /egg command',
          text: `I did not recognize "${parsed.raw}". Try /egg soft, /egg medium, /egg hard, /egg ice, /egg status, /egg cancel, or /egg help.`,
          actions: [],
          ephemeral: true,
        };
    }
  }

  function handleAction({ platform, channelId, userId, actionId, expectedTimerId = null }) {
    const command = ACTION_TO_COMMAND[actionId];
    if (!command) {
      return {
        title: 'Unknown action',
        text: 'That button action is not supported.',
        actions: [],
        ephemeral: true,
      };
    }
    const ctx = { platform, channelId, userId };
    if (command === 'cancel') {
      return handleCancel(ctx, expectedTimerId);
    }
    if (command === 'ice') {
      return handleIce(ctx, expectedTimerId);
    }
    return handleCommand({ platform, channelId, userId, text: command });
  }

  function buildCookCompleteMessage(timer) {
    return {
      title: `${timer.preset.label} egg cooking complete!`,
      text: [
        `${mentionUser(timer.userId)} Lift your ${timer.preset.label.toLowerCase()} egg (${timer.preset.description}) out of the water now!`,
        'Ice bath never auto-starts — chill in ice water, then click below or run /egg ice.',
      ].join('\n'),
      actions: [
        { id: ACTIONS.START_ICE, label: 'Start 2:00 Ice Bath', style: 'primary', timerId: timer.id },
        { id: ACTIONS.CANCEL, label: 'Skip Ice Bath', style: 'secondary', timerId: timer.id },
      ],
      ephemeral: false,
    };
  }

  function buildIceCompleteMessage(timer) {
    const kind = timer.cookPreset ? `${timer.cookPreset.label.toLowerCase()} egg` : 'egg';
    return {
      title: 'Ice bath complete — egg, exactly.',
      text: `${mentionUser(timer.userId)} Your 2:00 ice bath is done. Time to peel and enjoy your ${kind}!`,
      actions: [],
      ephemeral: false,
    };
  }

  return {
    handleCommand,
    handleAction,
    buildCookCompleteMessage,
    buildIceCompleteMessage,
  };
}
