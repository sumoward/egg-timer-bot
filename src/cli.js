#!/usr/bin/env node
import { createCliSimulator } from './adapters/cliSimulator.js';
import { registerDiscordCommands, startDiscordBot } from './adapters/discord.js';
import { startSlackBot } from './adapters/slack.js';

function parseArgs(argv) {
  const args = argv.slice(2);
  const command = args[0] && !args[0].startsWith('--') ? args[0] : 'auto';
  const flags = {};

  for (let i = command === 'auto' ? 0 : 1; i < args.length; i += 1) {
    const token = args[i];
    if (token.startsWith('--')) {
      const key = token.slice(2);
      const next = args[i + 1];
      if (next && !next.startsWith('--')) {
        flags[key] = next;
        i += 1;
      } else {
        flags[key] = true;
      }
    }
  }

  return { command, flags };
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function runDemo(flags) {
  const speed = Number(flags.speed ?? 180);
  const sim = createCliSimulator({
    speedFactor: speed,
    initialUser: 'brian',
    initialChannel: 'kitchen',
    useColor: true,
  });

  const echo = (cmd) => {
    const state = sim.getState();
    process.stdout.write(`  \x1b[36m#${state.currentChannel}\x1b[0m \x1b[35m@${state.currentUser}\x1b[0m \x1b[2m>\x1b[0m \x1b[1m${cmd}\x1b[0m\n`);
    sim.processLine(cmd);
  };

  sim.renderBanner();
  echo('/egg soft');
  echo('/user sam');
  echo('/egg hard');
  echo('/egg status');
  echo('/user brian');
  await sleep(Math.ceil((360 * 1000) / speed) + 150);
  echo('/click 1');
  await sleep(Math.ceil((120 * 1000) / speed) + 150);
  sim.engine.shutdown();
}

async function main() {
  const { command, flags } = parseArgs(process.argv);

  if (command === 'sim') {
    if (flags.demo) {
      await runDemo(flags);
      return;
    }
    const sim = createCliSimulator({
      speedFactor: flags.speed ? Number(flags.speed) : 1,
      initialUser: flags.user ?? 'alice',
      initialChannel: flags.channel ?? 'kitchen',
    });
    sim.startInteractive();
    return;
  }

  if (command === 'slack') {
    const instance = await startSlackBot();
    console.log('[egg-timer-bot] Slack Socket Mode bot is running.');
    const stop = async () => {
      await instance.stop();
      process.exit(0);
    };
    process.on('SIGINT', stop);
    process.on('SIGTERM', stop);
    return;
  }

  if (command === 'discord') {
    const instance = await startDiscordBot();
    console.log('[egg-timer-bot] Discord bot is running.');
    const stop = async () => {
      await instance.stop();
      process.exit(0);
    };
    process.on('SIGINT', stop);
    process.on('SIGTERM', stop);
    return;
  }

  if (command === 'discord-register') {
    const res = await registerDiscordCommands();
    console.log(
      res.scope === 'guild'
        ? `[egg-timer-bot] Registered /egg slash command for guild ${res.guildId}.`
        : '[egg-timer-bot] Registered /egg slash command globally.'
    );
    return;
  }

  const hasSlack =
    Boolean(process.env.SLACK_BOT_TOKEN) &&
    Boolean(process.env.SLACK_APP_TOKEN) &&
    Boolean(process.env.SLACK_SIGNING_SECRET);
  const hasDiscord = Boolean(process.env.DISCORD_TOKEN);

  if (!hasSlack && !hasDiscord) {
    console.log('egg, exactly. — Chat Bot');
    console.log('No Slack or Discord credentials detected in environment.');
    console.log('');
    console.log('Usage:');
    console.log('  npm run sim               Run the local interactive CLI simulator (no tokens needed)');
    console.log('  npm run sim -- --demo     Run a short accelerated simulator demo');
    console.log('  npm run slack             Run the Slack Socket Mode bot');
    console.log('  npm run discord           Run the Discord slash-command bot');
    console.log('  npm run discord:register  Register the /egg slash command with Discord');
    return;
  }

  const running = [];
  if (hasSlack) {
    running.push(await startSlackBot());
    console.log('[egg-timer-bot] Slack Socket Mode bot is running.');
  }
  if (hasDiscord) {
    running.push(await startDiscordBot());
    console.log('[egg-timer-bot] Discord bot is running.');
  }

  const stopAll = async () => {
    for (const instance of running) {
      await instance.stop();
    }
    process.exit(0);
  };
  process.on('SIGINT', stopAll);
  process.on('SIGTERM', stopAll);
}

main().catch((err) => {
  console.error('[egg-timer-bot] Error:', err.message);
  process.exit(1);
});
