# DSA Coach: implementation plan (KV -> D1 migration and fixes)

Written for a fresh session. Everything needed to continue is in this file.

## Context

- Discord bot on Cloudflare Workers. The deployed entry point is `worker.mjs` (see `wrangler.toml`). `index.js` is the old discord.js Gateway bot and is not deployed.
- Discord HTTP Interactions model: Discord POSTs each click to the Worker, which must reply within 3 seconds.
- Data today: question lists live in Workers KV (`leetcode` ~0.9 MB, `codeforces` ~2.2 MB), plus `cooldown:<userId>` and `last:<userId>` keys.
- Data files: `leetcode.json` (3,284 free problems), `codeforces.json` (11,128 problems). Built by `fetch-problems.js` and `fetch-codeforces.js`.
- Architecture diagram: `architecture.html`.
- Conversation figures about Cloudflare limits (KV 1,000 writes/day, ~50 outgoing requests per Worker run, D1 ~100k writes/day) were from memory. Check Cloudflare's current docs before relying on them.

## Decisions already made

- Switch from KV to D1 (Cloudflare's hosted SQLite).
- Only two Discord servers: one for testing, one for real use. Keep guild-only command registration and support two IDs.
- Difficulty stays acceptance-rate based. `fetch-problems.js` already builds `tier` from acRate in three even buckets, so mismatches with LeetCode's own labels are intended. Add a one-line menu note: "Easy = most people solve it".
- Hints are stored in the DB and refreshed weekly by a script run on the laptop (option A). Hints are fetched from LeetCode in batches of 50 questions per request using GraphQL aliases (tested: 50 slugs in one request, ~0.7 s, no errors). Keep a short pause between batches. Save an empty hint list for questions with no hints.
- Weekly refresh is manual for now. GitHub Actions automation is optional later. Test that LeetCode does not block GitHub's servers before relying on it.
- **Personalization is out of scope for now**: no-repeat questions, history table, solved/skip buttons, streaks, weak-topic picker. Discuss again later. Design notes from discussion: one `history` row per question shown; a hint-button click is a "struggling" signal; Discord can't tell the bot whether someone solved a problem; add a `/reset` command to delete a user's data.

## Original problems and where they are handled

| # | Problem | Decision | Phase |
|---|---|---|---|
| 1 | Commands on one server | Keep, support two | 4 |
| 2 | Difficulty labels differ from LeetCode's | Keep acRate tiers, add menu note | 4 |
| 3 | 3 MB loaded and parsed on every click | Fix | 3 |
| 4 | KV writes run out at 1,000/day | Fix by moving to D1 | 1, 3 |
| 5 | Weak cooldown (only `/practice`, code says 10 s but KV entry lives 60 s, KV can be stale) | Fix | 3 |
| 6 | Hints fetched live, no timeout or try/catch | Fix with option A | 2, 3 |
| 7 | Questions repeat | LATER (personalization) | none |
| 8 | Crude Codeforces tag mapping | Fix | 4 |
| 9 | Question lists never refresh | Weekly script | 2 |
| 10 | Old `index.js` and confusing setup | Fix | 5 |

## To-do list

### Phase 0: Safety first
- [ ] Review the uncommitted changes in `index.js` and `wrangler.toml` (git status showed both modified), then commit or discard them.
- [ ] Create a branch for this work.
- [ ] Keep `leetcode.json` and `codeforces.json` as the backup of current data.

### Phase 1: Set up D1
- [ ] `wrangler d1 create` and add the `[[d1_databases]]` binding to `wrangler.toml`. Keep the KV binding for now so we can roll back.
- [ ] Write `schema.sql`:
  - `problems`: source, id, slug, title, tier, acceptance rate, rating (Codeforces), url, hints.
  - `problem_tags`: one row per tag, indexed, so topic lookups are fast.
  - `cooldowns`: user, last used time.
  - `last_choice`: user, topic, difficulty.
- [ ] Apply the schema to local D1 and to the real one.

### Phase 2: Data scripts (option 6A and problem 9)
- [ ] Write an import script that turns the two JSON files into SQL upserts. Use `INSERT ... ON CONFLICT DO UPDATE`, never wipe the table.
- [ ] Write the weekly refresh script:
  - Fetch the question list (existing paging, 100 per page).
  - Fetch hints in batches of 50 per request, with a short pause between batches.
  - Save an empty hint list for questions with no hints.
  - Fetch the Codeforces list.
  - Write one SQL file.
- [ ] Load the data into D1 and check row counts against the JSON files (3,284 LeetCode, 11,128 Codeforces).

### Phase 3: Switch the Worker over (problems 3, 4, 5, 6)
- [ ] Replace `pickQuestion` with a query that filters by topic, tier and source, and picks one random row.
- [ ] Move the cooldown into D1. Apply it to "Another one" too, and make the code and message agree on the length.
- [ ] Move "same as last time" into D1.
- [ ] Serve hints from D1 and delete `fetchHints` and its live call to LeetCode.
- [ ] Wrap database calls in one `try/catch` that answers with a friendly "I'm taking a nap, try again in a bit".
- [ ] Test locally with `wrangler dev`.

### Phase 4: Two servers, menu note, Codeforces tags (problems 1, 2, 8)
- [ ] Make `deploy-commands.js` register to a list of server IDs (test server and real server). It currently reads a single `GUILD_ID` from `.env`.
- [ ] Add the "Easy = most people solve it" note to the menus.
- [ ] Rework the Codeforces tag mapping. OPEN QUESTION: for Linked List, Stack and Hash Table, which have no exact Codeforces tag, either map to the nearest tag or hide the Codeforces button for that topic. Ask the user.

### Phase 5: Cleanup (problem 10)
- [ ] Confirm `index.js` is unused, then delete it or move it to `legacy/`.
- [ ] Fix `package.json` so `main` points to the real entry point, and remove dependencies the Worker doesn't use. `deploy-commands.js` still uses discord.js, so keep that one.
- [ ] Remove the KV binding and old KV keys once everything works.

### Phase 6: Test and deploy
- [ ] Test every button in the test server: topic, difficulty, source, Another one, Hint, DM, Share, `/ping`.
- [ ] Test edge cases: a topic with no Codeforces match, a question with no hints, spamming the cooldown.
- [ ] Deploy with `wrangler deploy` and test again in the real server.

### Phase 7: Weekly routine
- [ ] Write the steps in a short README: run the refresh script, upload with `wrangler d1 execute`, check row counts.

## Suggested order

0 -> 1 -> 2 -> 3 -> 6, then 4 -> 5 -> 7. The D1 move comes first because it removes the 1,000-writes-per-day limit.

## Later (not in this plan)

Personalization: no-repeat questions, history, solved/skip buttons, streak, weak-topic picker, leaderboard (separate per server), `/reset`.
