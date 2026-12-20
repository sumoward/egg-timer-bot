# Setup and Build

Use Node.js 22 or later. In a cloned checkout:

```sh
npm ci
npm run sim
```

For Slack, configure a Socket Mode app with interactivity and the `/egg` command. Enable the bot scopes in the [Slack setup instructions](https://github.com/sumoward/egg-timer-bot#running-on-slack-socket-mode), export `SLACK_BOT_TOKEN`, `SLACK_APP_TOKEN` and `SLACK_SIGNING_SECRET` outside source control, then run `npm run slack`.

For Discord, invite the app with `bot` and `applications.commands` scopes and allow **Send Messages** in the target channels. Export `DISCORD_TOKEN` and `DISCORD_CLIENT_ID`; for a single test guild also set `DISCORD_GUILD_ID`. Run `npm run discord:register`, then `npm run discord`. Keep the process running for timers and Gateway/Socket Mode connections.
