# DSA Coach

Discord bot on Cloudflare Workers (`worker.mjs`) with problems, hints and per-user state in D1 (`dsa-coach`).

## Setup
- `.env`: `TOKEN`, `CLIENT_ID`, `GUILD_IDS` (comma-separated: test server, real server), `DISCORD_PUBLIC_KEY`.
- Worker secrets: `npx wrangler secret put DISCORD_TOKEN` and `DISCORD_PUBLIC_KEY`.
- Register slash commands: `node deploy-commands.js`
- Deploy: `npx wrangler deploy`, then set the Interactions Endpoint URL in the Discord developer portal to the worker URL.
- Local test: `npx wrangler dev` plus an https tunnel (`npx cloudflared tunnel --url http://localhost:8787`).

## Weekly refresh (questions and hints)
1. `npm run refresh` (fetches LeetCode, Codeforces and hints, writes `data.sql`)
2. `npx wrangler d1 execute dsa-coach --remote --file=data.sql`
3. Check counts (about 14.4k problems, about 2.4k with hints):
   `npx wrangler d1 execute dsa-coach --remote --command="SELECT count(*) AS n, sum(hints IS NOT NULL AND hints != '[]') AS with_hints FROM problems"`
