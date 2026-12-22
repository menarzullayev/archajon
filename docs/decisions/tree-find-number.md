# Decision: find a tree by its number (idea 13), variant (a)

Date: 2026-12-22. Recorded from the owner's decision, relayed by the top session.

- Only trees whose owner switched on "raqam bilan topilsin" (off by default, a toggle in the tree settings) get a public number.
- The number is random, 6 digits (100000–999999), unique, not sequential; assigned when switched on; the same number is kept on a repeat switch-on.
- No backfill: the existing trees stay unfindable until their owner switches them on.
- Switching off removes the number: the tree is not findable at once.
- Search by number: returns only opted-in, not closed, not deleted trees. A miss and an opted-out tree give the same answer (404).
- Rate limit per person: 30 searches an hour; a miss counts too. Only authenticated people search.
- Implementation: migration 0113 (column, unique partial index, `core.set_find_number`); API `PUT /v1/trees/:id/find-number`, `GET /v1/trees/by-number/:id`.
- Not in this PR: the toggle in the Mini App tree settings and the bot search (follow-ups).
