# AI Lessons Learned — egg-timer-bot

Notes from building `egg-timer-bot` with AI coding agents — what helped, what needed careful design, and what I would keep doing.

## What worked well

- **Separating the timer engine from chat SDKs early:** Designing `src/engine/timerEngine.js` and `src/engine/commandRouter.js` around plain structured responses (`{ title, text, actions, ephemeral }`) meant Slack Block Kit, Discord Embeds/ActionRows, and the CLI simulator all stayed thin adapters with identical timer semantics.
- **Injectable monotonic clock and scheduler:** Passing `clock`, `schedule`, and `cancelSchedule` into `TimerEngine` let me test 6:00 / 8:00 / 11:00 cooking timers, early timer wakeups, and the non-auto-starting 2:00 ice bath deterministically in milliseconds with Node's built-in `node:test` runner.
- **Building a local CLI chat simulator first-class:** Including `npm run sim` (with `/user`, `/channel`, `/click`, and `--speed`) made it possible to verify concurrent multi-user timers, button interactions, and capture a real terminal screenshot without needing live Slack or Discord API tokens.

## Subtle platform differences caught during implementation

- **Slack button styles vs. Discord button styles:** Slack Block Kit buttons only accept `primary` or `danger` styles (omitting `style` for default/secondary buttons), whereas Discord uses `ButtonStyle.Secondary`. Normalizing button styles in the adapter rather than the engine prevented invalid Slack payloads.
- **Button ownership in shared channels:** In a busy Discord channel, anyone can click a button on a public cook-complete message. Encoding `${actionId}:${ownerUserId}` into Discord button `customId` values ensures another user cannot accidentally start or cancel someone else's timer.
- **Never auto-starting the ice bath:** Modeling `awaiting_ice` as an explicit phase in the engine guarantees cooking completion halts cleanly and waits for `/egg ice` or the interactive button, while also preventing `/egg ice` from silently clobbering an in-progress cook timer.

## What I would do differently next time

- If I later deploy this bot for a large shared workspace, I would back active deadlines with SQLite or Redis so timers survive process restarts and container redeploys.
