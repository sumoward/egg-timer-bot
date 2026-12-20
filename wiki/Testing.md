# Testing

`npm run lint` and `npm test` are the Ubuntu Node 22 checks. The suites exercise clock and scheduler behavior, per-user state, command routing, stale or foreign button actions, mocked Slack/Discord clients and the CLI simulator.

For a token-free end-to-end smoke test, run `npm run sim -- --demo --speed 600`. Interactively switch users and channels and confirm the completion action only applies to the matching timer. [Build PR #1](https://github.com/sumoward/egg-timer-bot/pull/1) includes a real terminal capture. Automated tests did not verify messages in a live Slack workspace or Discord guild.
