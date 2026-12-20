# Topics and Structure

`src/engine/presets.js` owns the shared durations. `timerEngine.js` keys timer state by platform, channel and user, using monotonic deadlines and rescheduling an early callback. `commandRouter.js` converts text and button actions to platform-neutral response objects.

`src/adapters/slack.js` renders Slack Block Kit for Socket Mode; `discord.js` renders Discord replies, buttons and completion messages. Buttons are scoped to an owner and a specific timer. `cliSimulator.js` runs the same routing and engine locally with simulated users, channels and an adjustable clock. `src/index.js` starts the configured live adapters; no timers survive its process exit.
