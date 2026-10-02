# Code Companion Personalization

Status: **Planning** · Last updated: 2 Oct 2026 · Owner: Nilanchal Jena

## Problem

`/practice` asks for a topic and difficulty, then picks a **random** question. It doesn't know who the user is, what they've solved, or what they're weak at. It can repeat questions, and it can't answer "what should I do next?".

## Core design

Everything personal lives in our own D1 and is **read from D1 only**. LeetCode is an optional feed that fills D1; the bot never depends on it at request time. This is the same `solves` table that powers `#grind-tracker` (see [grind-tracker.md](grind-tracker.md)), so one piece of work serves both.

## Levels

### Level 1: the bot learns from you (no LeetCode needed)

Add buttons to every question card: `✅ Solved` · `😵 Too hard` · `😴 Too easy` · `⏭️ Skip`.

- Never show the same question twice (store every question shown).
- "Too easy" 3 times on Easy for a topic → suggest Medium next time. "Too hard" on Medium → suggest Easy.
- `✅ Solved` writes a `solves` row (`source = 'manual'`), which also feeds `#grind-tracker`.
- New **🎯 Pick for me** option: chooses the topic you've practised least.

**Good:** works today, no linking, free.
**Bad:** only knows what happened through the bot; depends on people clicking; a brand-new user gets random questions at first.

### Level 2: the bot reads your LeetCode (needs linking)

With a linked username, the midnight sync also saves:
- **Solves per topic over your whole history** (Arrays 40, Graphs 2), so 🎯 Pick for me can choose a genuinely under-practised topic.
- **Your last 20 accepted solves**, so recent ones are skipped.

**Good:** smart from day one, no clicks needed.
**Bad:**
- LeetCode only exposes the **last 20** solves publicly, so something solved 3 months ago can still come up. This is the biggest weakness.
- "Weak topic" is a guess: few Graph solves may just mean you haven't reached graphs yet.
- Same risk as the sync: LeetCode can block us. Then we fall back to Level 1 data.
- **Codeforces is the exception:** its official API returns the full solved list, so skipping solved CF problems works exactly.

### Level 3: learning path (`/roadmap`)

A fixed order (Arrays → Two Pointers → Sliding Window → Stack → …); the bot shows the next problem you haven't done.

**Good:** answers "what should I learn next?", the beginner's biggest question.
**Bad:** someone must pick about 150 problems and their order; it can only know what you've done through Level 1/2 data; if we copy NeetCode 150, credit them.

## Recommendation

| Order | What | Why |
|---|---|---|
| 1st | Level 1 | Works now, no outside dependency, and `✅ Solved` also feeds `#grind-tracker` |
| 2nd | Level 2 | After linking and the LeetCode test; makes 🎯 Pick for me smart |
| Later | Level 3 | Only if members ask "what should I learn next?" |

Market it as **"avoids your recent solves"**, not "personalized", so it doesn't promise more than the 20-solve limit allows.

## Proposed tables

Shares `links`, `solves` and `sync_status` from the grind-tracker doc. Adds:

```sql
CREATE TABLE IF NOT EXISTS shown (
  user_id TEXT NOT NULL,
  slug    TEXT NOT NULL,
  source  TEXT NOT NULL,          -- 'lc' | 'cf'
  shown_at INTEGER NOT NULL,
  feedback TEXT,                  -- 'solved' | 'hard' | 'easy' | 'skip' | NULL
  PRIMARY KEY (user_id, source, slug)
) WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS topic_stats (  -- filled by Level 2 sync
  user_id TEXT NOT NULL,
  tag     TEXT NOT NULL,
  solved  INTEGER NOT NULL,
  PRIMARY KEY (user_id, tag)
) WITHOUT ROWID;
```

`pickQuestion` in `worker.mjs` gains one clause: `AND NOT EXISTS (SELECT 1 FROM shown s WHERE s.user_id = ?4 AND s.source = p.source AND s.key = p.key)`.

## Limitations

1. Users who never click buttons or link get random questions.
2. Only the last 20 LeetCode solves are visible (Level 2).
3. "Weakest topic" is an estimate.
4. The `shown` table grows by one row per question shown. 200 members × 5/day ≈ 365k rows a year, well inside D1's 5 GB.

## Open questions

1. Linking: reuse LeetMesh's links or build our own `/link`?
2. Who curates the `/roadmap` list, if we build Level 3?
