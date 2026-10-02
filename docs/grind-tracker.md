# #grind-tracker — Design Decisions

Status: **Planning** · Last updated: 2 Oct 2026 · Owner: Nilanchal Jena

## Goal

Most students in the club don't practise DSA. `#grind-tracker` makes the ones who do visible, so others get nudged to try the same problems.

It is different from existing channels:

| Channel | Shows |
|---|---|
| `#leetcode-activity` (LeetMesh) | Which problem tab someone has **open** right now |
| `#leaderboard` (Leaderboard bot) | Total points, only within your own league |
| `#grind-tracker` (Code Companion) | What each member actually **solved** today, plus their streak |

## Decisions

| # | Decision | Why |
|---|---|---|
| 1 | **One summary post per day**, no live per-solve posts | No spam, no "late post" issue, far fewer requests, and one post a day looks intentional |
| 2 | Day = **00:00–23:59 IST**; summary posted just after midnight | Feels natural to students. LeetCode's day ends at 05:30 IST, which is confusing |
| 3 | All solves and streaks stored in **our own D1 database** (`dsa-coach`) | We control the data. The streak is calculated by us, not read from LeetCode |
| 4 | Problem details (title, difficulty, tags) come from the **problems table we already have** (about 14.4k) | No extra lookups needed |
| 5 | Each problem in the summary has a **"Give it a try"** link button | Turns "someone solved X" into "you try X" |
| 6 | Show the **top 15 members in full**, then one line: "+N others solved M problems" | One Discord message holds about 6,000 characters, so 200 people won't fit |
| 7 | Only **linked** members appear | Linking = consent to be shown |
| 8 | Never list who **didn't** solve | Avoid shaming |

### Example post

```
📊 Grind Report — 2 Oct 2026

🔥 Rishabh — 4 solved · 15-day streak
   • Two Sum (Easy)            [Give it a try]
   • 3Sum (Medium)             [Give it a try]
🔥 Durva — 2 solved · 6-day streak
   • Valid Parentheses (Easy)  [Give it a try]

👥 6 members solved 14 problems today
🏆 Longest streak: Rishabh (15 days)
```

## How it works

1. **Link.** A member tells the bot their LeetCode username, and the bot saves it in D1.
2. **During the day.** Solves are recorded, either by the bot reading LeetCode (Way A) or by the member reporting them (Way B), see below.
3. **At midnight IST**, a Cloudflare Cron Trigger runs the bot. For each linked member it:
   - keeps only today's solves,
   - looks up title, difficulty and tags in our problems table,
   - updates the streak (solved today → +1, nothing → back to 0).
4. **Post.** The bot posts one summary message in `#grind-tracker`.

## Where the solve data comes from: both, always

The database only knows what someone tells it. Only **LeetCode** and the **member** know what was solved, so we accept both.

| Input | How | Good | Bad |
|---|---|---|---|
| **A. Midnight sync** | The bot reads each linked member's last 20 accepted solves from LeetCode's public API and saves them to D1 | Members do nothing | LeetCode may block requests from Cloudflare. The API is unofficial and can change |
| **B. Manual** | A "✅ Solved" button on question cards, or `/solved <problem link>` (checked against our problems table) | Never depends on LeetCode. Works for unlinked members, for solves past the 20-solve limit, and for Codeforces | Honour-based |
| C. Browser extension | Extension reports each "Accepted" | Automatic, never blocked | An extension to build and maintain. Not planned |

**Rules**
1. **Reads always come from our D1.** Only the midnight sync talks to LeetCode, never a command. If LeetCode fails, nothing crashes; data just stops updating by itself.
2. **Manual input is always on**, not only during a block. Duplicates are harmless: the `solves` key is (user, problem, day).
3. Each solve stores a `source`: `lc` (confirmed by LeetCode) or `manual` (self-reported). The summary marks them ✔️ and ✋.
4. **If the sync gets an error or a bot-check page** the bot:
   - marks LeetCode 🔴 in D1 and DMs the admin,
   - adds a line to the summary: *"Auto-tracking paused, use ✅ Solved for now."*,
   - **freezes streaks** for those days so nobody loses one because of LeetCode,
   - retries every night and switches back to 🟢 by itself.

| | LeetCode 🟢 | LeetCode 🔴 |
|---|---|---|
| New solves come from | Sync + manual | Manual only |
| Bot reads from | D1 | D1 |
| Reminder to use ✅ Solved | No | Yes |
| Streaks | Normal | Frozen |

**Test first:** build a small worker that calls LeetCode for one username. It tells us whether we start in 🟢 or 🔴, but the bot works either way.

## Limitations

1. Members who never link only appear if they use the manual button.
2. **Sync:** only the last 20 solves are visible, so more than 20 in one day gets cut off (the manual button covers the rest). This is rare.
3. **Sync:** LeetCode can block us or change its API. Then solves become manual-only and streaks freeze until it's back.
3a. Manual solves are honour-based, so the summary marks them ✋ and sync-confirmed ones ✔️.
4. Streaks start on the day you link, so they can differ from your LeetCode profile.
5. Re-solving an old problem counts as a solve for that day.
6. Solving at 00:05 IST counts for the next day.
7. The bot can't tell if a solution was copied.
8. If Cloudflare fails at midnight, the report is late or missing. A retry run can cover this.
9. Changing your LeetCode username breaks the link, so you have to link again.

## Cost (Cloudflare free plan, 200 members, about 5 solves/day each)

| Free limit | Expected use | Room left |
|---|---|---|
| Worker: 100,000 requests/day | about 2,000–5,000 | 95%+ unused |
| D1: 100,000 rows written/day | about 1,000 | 99% unused |
| D1: 5M rows read/day | about 50,000 | 99% unused |
| D1: 5 GB storage | about 40 MB per year | Decades of room |
| 50 outbound requests per cron run | Sync: 200 members = 5 rounds of 40. Manual: 0 | Fine |

**Conclusion:** free at 100–200 members. Discord's message size is the real limit, and decision 6 handles it.

## Proposed tables

```sql
CREATE TABLE IF NOT EXISTS links (
  user_id     TEXT PRIMARY KEY,   -- Discord ID
  lc_username TEXT NOT NULL,
  linked_at   INTEGER NOT NULL    -- unix ms
);

CREATE TABLE IF NOT EXISTS solves (
  user_id   TEXT NOT NULL,
  slug      TEXT NOT NULL,        -- joins problems(source='lc', key)
  solved_on TEXT NOT NULL,        -- 'YYYY-MM-DD' in IST
  source    TEXT NOT NULL,        -- 'lc' (confirmed) | 'manual' (self-reported)
  PRIMARY KEY (user_id, slug, solved_on)
) WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS sync_status (  -- one row; drives the 🟢/🔴 banner and streak freeze
  id INTEGER PRIMARY KEY CHECK (id = 1),
  ok INTEGER NOT NULL,            -- 1 = LeetCode reachable
  checked_at INTEGER NOT NULL
);
```

The streak is calculated from `solves`, so no separate streak table is needed.

## Open questions

1. **Linking:** reuse LeetMesh's links (ask Ishaan for a read-only API) or build our own `/link`?
2. ~~Way A or B~~ Decided: both, with D1 as the single source of truth. The test only tells us whether we start 🟢 or 🔴.
3. **Channel setup:** create `#grind-tracker` as read-only for members. The bot needs Send Messages and Embed Links.

## Next steps

1. Build the LeetCode test worker.
2. Settle the linking question with Ishaan.
3. Add the tables, the midnight cron, and the summary post.
