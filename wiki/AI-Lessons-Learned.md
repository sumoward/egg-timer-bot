# AI Lessons Learned — Egg, exactly — Chat Bot

## Shared buttons need both ownership and timer identity

The [build PR](https://github.com/sumoward/egg-timer-bot/pull/1) added owner checks and bound actions to a specific timer rather than just a preset or user. The final fix uses random timer IDs so an old button cannot match a new timer after process restart. Tester speed controls also needed care: active deadlines must be recalculated before changing the speed factor. Injecting the clock and scheduler made those behaviors testable without waiting out a cook.

## CI passed; platform behavior still needed adapter-specific fixes

The merged Node 22 lint/test job and final Devin Review passed; the final review reported no open findings. The PR's follow-up commits changed Discord registration to upsert only `/egg`, used plain content for completion pings without requiring **Embed Links**, and documented Slack's `chat:write.public` scope with a response fallback for channels the bot hasn't joined.

The terminal simulator and mocked adapters verified logic without credentials. They did not verify live command propagation, real notification delivery or workspace permission settings.
