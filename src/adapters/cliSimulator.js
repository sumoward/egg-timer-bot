import readline from 'node:readline';
import { createCommandRouter } from '../engine/commandRouter.js';
import { TimerEngine } from '../engine/timerEngine.js';

export const CLI_PLATFORM = 'cli';

function createStyler(useColor) {
  if (!useColor) {
    const id = (s) => s;
    return {
      bold: id,
      dim: id,
      amber: id,
      cyan: id,
      green: id,
      magenta: id,
      red: id,
      yellow: id,
    };
  }
  return {
    bold: (s) => `\x1b[1m${s}\x1b[0m`,
    dim: (s) => `\x1b[2m${s}\x1b[0m`,
    amber: (s) => `\x1b[38;5;214m${s}\x1b[0m`,
    cyan: (s) => `\x1b[36m${s}\x1b[0m`,
    green: (s) => `\x1b[32m${s}\x1b[0m`,
    magenta: (s) => `\x1b[35m${s}\x1b[0m`,
    red: (s) => `\x1b[31m${s}\x1b[0m`,
    yellow: (s) => `\x1b[33m${s}\x1b[0m`,
  };
}

export function createCliSimulator(options = {}) {
  const writeLine = options.writeLine ?? ((line) => process.stdout.write(`${line}\n`));
  const useColor = options.useColor ?? Boolean(process.stdout.isTTY && !process.env.NO_COLOR);
  const style = createStyler(useColor);

  let currentUser = options.initialUser ?? 'alice';
  let currentChannel = options.initialChannel ?? 'kitchen';
  let lastActions = [];

  const engine =
    options.engine ??
    new TimerEngine({
      speedFactor: options.speedFactor ?? 1,
      onCookComplete: (timer) => {
        renderBotMessage(timer.channelId, router.buildCookCompleteMessage(timer), {
          alert: true,
          ownerUserId: timer.userId,
        });
      },
      onIceComplete: (timer) => {
        renderBotMessage(timer.channelId, router.buildIceCompleteMessage(timer), {
          alert: true,
          ownerUserId: timer.userId,
        });
      },
    });

  const router = createCommandRouter(engine, {
    mentionUser: (userId) => `@${userId}`,
  });

  function renderBanner() {
    const speedLabel = engine.speedFactor > 1 ? ` (${engine.speedFactor}x demo speed)` : '';
    writeLine('');
    writeLine(style.amber(style.bold('  egg, exactly. — Interactive Chat Bot Simulator')) + style.dim(speedLabel));
    writeLine(style.dim('  ────────────────────────────────────────────────────────────────────'));
    writeLine(
      `  ${style.dim('Bot commands:')}  /egg soft | medium | hard | ice | status | cancel | help`
    );
    writeLine(
      `  ${style.dim('Sim commands:')}  /user <name>  /channel <name>  /click <n|id>  /speed <n>  /quit`
    );
    writeLine(
      `  ${style.dim('Active scope:')}  ${style.cyan(`#${currentChannel}`)} as ${style.magenta(`@${currentUser}`)}`
    );
    writeLine('');
  }

  function renderBotMessage(channelId, response, opts = {}) {
    const actions = response.actions ?? [];
    const matchesScope =
      channelId === currentChannel &&
      (!opts.ownerUserId || opts.ownerUserId === currentUser);
    if (matchesScope) {
      lastActions = actions;
    }
    const tag = opts.alert
      ? style.green(style.bold('[egg-bot ALERT]'))
      : style.amber(style.bold('[egg-bot]'));
    const scope = style.cyan(`#${channelId}`);
    const visibility = response.ephemeral ? style.dim(' (only visible to you)') : '';

    writeLine(`  ${tag} ${scope}${visibility} ${style.bold(response.title)}`);
    for (const line of response.text.split('\n')) {
      writeLine(`  ${style.dim('│')} ${line}`);
    }

    if (actions.length > 0) {
      const chips = actions
        .map((action, idx) => {
          const chip = `[${idx + 1}: ${action.label}]`;
          if (action.style === 'primary') return style.green(chip);
          if (action.style === 'danger') return style.red(chip);
          return style.yellow(chip);
        })
        .join('  ');
      writeLine(`  ${style.dim('│')} ${style.dim('Buttons:')} ${chips}  ${style.dim('(type /click 1)')}`);
    }
    writeLine('');
  }

  function processLine(rawLine) {
    const trimmed = String(rawLine ?? '').trim();
    if (!trimmed) {
      return { exit: false };
    }

    if (trimmed === '/quit' || trimmed === '/exit') {
      engine.shutdown();
      writeLine(style.dim('  Stopped simulator and cleared active timers.'));
      return { exit: true };
    }

    if (trimmed.startsWith('/user ')) {
      const next = trimmed.slice(6).trim().replace(/^@/, '');
      if (next) {
        currentUser = next;
        lastActions = [];
        writeLine(style.dim(`  Switched active user to @${currentUser} in #${currentChannel}\n`));
      }
      return { exit: false };
    }

    if (trimmed.startsWith('/channel ')) {
      const next = trimmed.slice(9).trim().replace(/^#/, '');
      if (next) {
        currentChannel = next;
        lastActions = [];
        writeLine(style.dim(`  Switched active channel to #${currentChannel} as @${currentUser}\n`));
      }
      return { exit: false };
    }

    if (trimmed.startsWith('/speed ')) {
      const value = Number(trimmed.slice(7).trim());
      if (!Number.isFinite(value) || value < 1) {
        writeLine(style.red('  Speed factor must be a number >= 1.\n'));
        return { exit: false };
      }
      engine.setSpeedFactor(value);
      writeLine(style.dim(`  Simulator speed set to ${value}x\n`));
      return { exit: false };
    }

    if (trimmed.startsWith('/click ')) {
      const target = trimmed.slice(7).trim();
      let action = null;
      const numeric = Number(target);
      if (Number.isInteger(numeric) && numeric >= 1 && numeric <= lastActions.length) {
        action = lastActions[numeric - 1];
      } else {
        action = lastActions.find((a) => a.id === target) ?? null;
      }
      if (!action) {
        writeLine(style.dim('  No matching button in the current user/channel scope.\n'));
        return { exit: false };
      }
      const response = router.handleAction({
        platform: CLI_PLATFORM,
        channelId: currentChannel,
        userId: currentUser,
        actionId: action.id,
        expectedTimerId: action.timerId ?? null,
      });
      renderBotMessage(currentChannel, response);
      return { exit: false, response };
    }

    if (trimmed === '/egg' || trimmed.startsWith('/egg ')) {
      const response = router.handleCommand({
        platform: CLI_PLATFORM,
        channelId: currentChannel,
        userId: currentUser,
        text: trimmed,
      });
      renderBotMessage(currentChannel, response);
      return { exit: false, response };
    }

    writeLine(
      style.dim('  Try /egg soft, /egg medium, /egg hard, /egg ice, /egg status, /egg cancel, /egg help, or /quit.\n')
    );
    return { exit: false };
  }

  function getPrompt() {
    return `${style.cyan(`#${currentChannel}`)} ${style.magenta(`@${currentUser}`)} ${style.dim('>')} `;
  }

  function startInteractive(input = process.stdin, output = process.stdout) {
    renderBanner();
    const rl = readline.createInterface({ input, output });
    rl.setPrompt(getPrompt());
    rl.prompt();

    rl.on('line', (line) => {
      const result = processLine(line);
      if (result.exit) {
        rl.close();
        return;
      }
      rl.setPrompt(getPrompt());
      rl.prompt();
    });

    rl.on('SIGINT', () => {
      engine.shutdown();
      writeLine('\n  Stopped simulator and cleared active timers.');
      rl.close();
    });

    return rl;
  }

  return {
    engine,
    router,
    renderBanner,
    processLine,
    startInteractive,
    getState: () => ({ currentUser, currentChannel, lastActions }),
  };
}
