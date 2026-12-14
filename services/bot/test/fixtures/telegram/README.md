# Telegram update fixtures

One JSON file per update type the bot handles, in the exact shape of Bot API `Update` objects (field names, nesting, entity offsets).
Provenance: **written by hand from the Bot API reference, not recorded from a live bot** (the owner supplies a real test bot for that; see docs/bot/TESTING.md, "Recording real samples"). All ids and charge ids are synthetic.
To replace a sample with a real one: paste the update JSON over the file, then change the ids in the expectations table of `test/fixtures.test.ts` if needed. `test/fixtures.test.ts` fails when the bot stops understanding a sample.
Never put a real bot token, `secret_token` or phone number into these files (a test checks).
