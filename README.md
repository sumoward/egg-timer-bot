# egg, exactly. — Chat Bot

A Slack, Discord, and local CLI simulator chat bot for my **egg, exactly.** timer series. All three surfaces share one platform-agnostic timer engine with monotonic deadlines, per-user/per-channel concurrent timer tracking, and a separate user-triggered 2:00 ice bath.

![Interactive CLI simulator running concurrent egg timers and the separate 2:00 ice bath](docs/bot-ready.png)

## Timing specification

All presets assume **large, fridge-cold eggs lowered into gently boiling water**:

| Command | Preset | Duration | Result |
| --- | --- | --- | --- |
| `/egg soft` | Soft | 6:00 (360s) | Runny & golden |
| `/egg medium` | Medium | 8:00 (480s) | Jammy centre |
| `/egg hard` | Hard | 11:00 (660s) | Firm all the way |
| `/egg ice` | Ice bath | 2:00 (120s) | Chill to stop cooking & peel cleanly (**never auto-started**) |

Additional commands:

- `/egg status` — shows your timer and any other active timers in the same channel.
- `/egg cancel` — cancels your active timer (or pending ice-bath prompt) in the current channel.
- `/egg help` — shows the presets and command reference with quick-start buttons.

## Requirements

- Node.js 22 or newer (`node -v`).

## Install

```bash
git clone https://github.com/sumoward/egg-timer-bot.git
cd egg-timer-bot
npm install
```

## Local interactive CLI simulator (no API tokens needed)

I built a local multi-user, multi-channel terminal simulator so anyone can test the full workflow end-to-end without Slack or Discord credentials:

```bash
npm run sim
```

To run a short accelerated demo (good for verifying the cook-completion alert and interactive ice-bath button):

```bash
npm run sim -- --demo --speed 600
```

Inside the simulator:

- `/egg soft|medium|hard|ice|status|cancel|help` — run bot commands in the active `#channel` as `@user`.
- `/user <name>` — switch simulated user to test concurrent timers in the same channel.
- `/channel <name>` — switch simulated channel to test per-channel isolation.
- `/click <n|action_id>` — click an interactive button from the last bot message (for example, `/click 1` to start the 2:00 ice bath after cooking completes).
- `/speed <n>` — accelerate simulator time (default `1` for real time).
- `/quit` — stop the simulator and clear active timers.

## Running on Slack (Socket Mode)

This is a self-hosted integration. Slack does not allow Socket Mode apps in the Slack Marketplace; a Marketplace submission would need a public HTTPS Events API endpoint instead.

1. Create a Slack app with **Socket Mode** enabled, an App-Level Token (`connections:write`), a Bot Token (`chat:write`, `chat:write.public`, `commands`), **Interactivity & Shortcuts** enabled, and a `/egg` slash command. Invite the bot to any private channels where you want it to post.
2. Copy `.env.example` and export the three Slack variables:

```bash
export SLACK_BOT_TOKEN=xoxb-...
export SLACK_APP_TOKEN=xapp-...
export SLACK_SIGNING_SECRET=...
npm run slack
```

## Running on Discord

1. Create a Discord application and bot in the Discord Developer Portal, invite it with `bot` and `applications.commands` scopes, and grant `Send Messages` permission in target channels.
2. Export your bot token and application ID, register `/egg`, and start the bot:

```bash
export DISCORD_TOKEN=...
export DISCORD_CLIENT_ID=...
# Optional: set DISCORD_GUILD_ID for instant guild command registration
export DISCORD_GUILD_ID=...

npm run discord:register
npm run discord
```

Running `npm start` automatically launches Slack, Discord, or both depending on which environment variables are present.

## Architecture

- `src/engine/presets.js` — shared 360/480/660s presets and 120s ice bath constants.
- `src/engine/timerEngine.js` — platform-agnostic timer engine using `performance.now()` monotonic deadlines (rescheduling if a wakeup fires early so delays do not drift) and `${platform}:${channelId}:${userId}` scope isolation.
- `src/engine/commandRouter.js` — parses `/egg` commands and button actions into structured platform-agnostic responses.
- `src/adapters/slack.js` — `@slack/bolt` Socket Mode adapter rendering Block Kit messages and interactive buttons.
- `src/adapters/discord.js` — `discord.js` v14 adapter rendering embeds, `ActionRow` buttons with owner checks, and slash command definitions.
- `src/adapters/cliSimulator.js` — local interactive terminal simulator sharing the same engine and command router.

## Development & tests

```bash
npm run lint
npm test
```

## Honest platform limitations

- **In-memory timers only:** Active timers live in process memory. If the bot process restarts or crashes, running timers are lost and will not fire after reboot.
- **Long-running process required:** Both Slack Socket Mode and the Discord Gateway keep persistent WebSocket connections open; this bot is not designed for stateless serverless functions without adding external scheduled-job storage.
- **No audio chime:** Chat platforms only deliver standard Slack/Discord notification pings and messages, not a custom kitchen alarm sound.
- **Discord global command propagation:** Registering `/egg` globally (without `DISCORD_GUILD_ID`) can take up to an hour to appear across servers.
- **Live Slack/Discord credentials:** Automated tests exercise the Slack and Discord adapters with mocked SDK clients; I did not run live workspace smoke tests in CI.

## Documentation

- Wiki: https://github.com/sumoward/egg-timer-bot/wiki
- AI lessons learned: https://github.com/sumoward/egg-timer-bot/wiki/AI-Lessons-Learned

Seed pages for the wiki are kept in [`wiki/`](wiki/) in this repository until they are published to the GitHub wiki.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). Participation is covered by [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md). For security issues, see [SECURITY.md](SECURITY.md). Accessibility notes are in [ACCESSIBILITY.md](ACCESSIBILITY.md).

## Licence

MIT — see [LICENSE](LICENSE).
