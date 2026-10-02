// Cloudflare Worker entry point — Discord HTTP Interactions model.
// Unlike index.js (Gateway/WebSocket via discord.js Client), Discord POSTs
// every interaction here as a single HTTP request, and this must reply
// within Discord's 3-second window. No fs, no persistent in-memory state
// across requests — problem data and per-user state live in D1.

import { verifyKey } from 'discord-interactions';

const COOLDOWN_MS = 10_000;
const EPHEMERAL = 64;

const InteractionType = { PING: 1, APPLICATION_COMMAND: 2, MESSAGE_COMPONENT: 3 };
const ResponseType = { PONG: 1, CHANNEL_MESSAGE_WITH_SOURCE: 4, UPDATE_MESSAGE: 7 };

const CATEGORIES = [
  { label: 'Arrays', value: 'array' },
  { label: 'Strings', value: 'string' },
  { label: 'Hash Table', value: 'hash-table' },
  { label: 'Two Pointers', value: 'two-pointers' },
  { label: 'Binary Search', value: 'binary-search' },
  { label: 'Linked List', value: 'linked-list' },
  { label: 'Stack', value: 'stack' },
  { label: 'Trees', value: 'tree' },
  { label: 'Graphs', value: 'graph' },
  { label: 'Dynamic Programming', value: 'dynamic-programming' },
  { label: 'Greedy', value: 'greedy' },
  { label: 'Backtracking', value: 'backtracking' },
];

// --- Raw component builders (discord.js's Builders aren't Workers-friendly, so
// these just produce the plain JSON Discord's API expects) ---
const actionRow = (components) => ({ type: 1, components });
const button = ({ custom_id, label, style }) => ({ type: 2, custom_id, label, style });
const selectMenu = ({ custom_id, placeholder, options }) => ({ type: 3, custom_id, placeholder, options });

const categoryMenu = () =>
  actionRow([selectMenu({ custom_id: 'cat', placeholder: 'Pick a topic', options: CATEGORIES })]);

const difficultyButtons = (cat) =>
  actionRow(['easy', 'medium', 'hard'].map((d) =>
    button({ custom_id: `diff:${cat}:${d}`, label: d[0].toUpperCase() + d.slice(1), style: 2 }),
  ));

// Topics with no real Codeforces tag are absent here, so the Codeforces button is hidden for them.
const CF_TAG = {
  array: 'implementation', string: 'strings', 'two-pointers': 'two pointers',
  'binary-search': 'binary search', tree: 'trees', graph: 'graphs',
  'dynamic-programming': 'dp', greedy: 'greedy', backtracking: 'brute force',
};

const sourceButtons = (cat, diff) =>
  actionRow([
    button({ custom_id: `src:${cat}:${diff}:lc`, label: 'LeetCode', style: 1 }),
    ...(CF_TAG[cat] ? [button({ custom_id: `src:${cat}:${diff}:cf`, label: 'Codeforces', style: 2 })] : []),
  ]);

function actionButtons(cat, diff, source, q) {
  const components = [
    button({ custom_id: `again:${cat}:${diff}:${source}`, label: '🔁 Another one', style: 1 }),
  ];
  if (source === 'lc' && q.hints && q.hints !== '[]') {
    components.push(button({ custom_id: `hint:${q.key}:1`, label: '💡 Hint', style: 2 }));
  }
  components.push(
    button({ custom_id: 'dm', label: '📩 Send to my DMs', style: 2 }),
    button({ custom_id: 'share', label: '📢 Share in channel', style: 2 }),
  );
  return actionRow(components);
}

// --- D1-backed data + per-user state (no fs, no in-memory state across requests) ---
async function pickQuestion(env, cat, diff, source) {
  const tag = source === 'lc' ? cat : CF_TAG[cat];
  if (!tag) return null;
  return env.DB.prepare(
    `SELECT p.key, p.title, p.url, p.tier, p.ac_rate, p.rating, p.hints,
            (SELECT group_concat(tag, ', ') FROM problem_tags WHERE source = p.source AND key = p.key) AS tags
     FROM problems p
     WHERE p.source = ?1 AND p.tier = ?2
       AND EXISTS (SELECT 1 FROM problem_tags t WHERE t.source = p.source AND t.key = p.key AND t.tag = ?3)
     ORDER BY RANDOM() LIMIT 1`,
  ).bind(source, diff, tag).first();
}

function questionEmbed(q, source) {
  return {
    title: q.title,
    url: q.url,
    description: source === 'lc'
      ? `**Level:** ${q.tier}\n**Acceptance:** ${q.ac_rate.toFixed(1)}%`
      : `**Rating:** ${q.rating}`,
    fields: [{ name: 'Topics', value: q.tags || '—' }],
    color: 0x4d62e8,
  };
}

async function getHints(env, slug) {
  const row = await env.DB.prepare(`SELECT hints FROM problems WHERE source = 'lc' AND key = ?`).bind(slug).first();
  return row?.hints ? JSON.parse(row.hints) : [];
}

// Atomic check-and-stamp: returns ms left to wait (0 = allowed, and the stamp is now set).
async function takeCooldown(env, userId) {
  const now = Date.now();
  const won = await env.DB.prepare(
    `INSERT INTO cooldowns (user_id, used_at) VALUES (?1, ?2)
     ON CONFLICT(user_id) DO UPDATE SET used_at = excluded.used_at WHERE used_at <= ?3
     RETURNING used_at`,
  ).bind(userId, now, now - COOLDOWN_MS).first();
  if (won) return 0;
  const row = await env.DB.prepare(`SELECT used_at FROM cooldowns WHERE user_id = ?`).bind(userId).first();
  return Math.max(0, COOLDOWN_MS - (now - row.used_at));
}
async function getLastChoice(env, userId) {
  return env.DB.prepare(`SELECT topic AS cat, difficulty AS diff FROM last_choice WHERE user_id = ?`).bind(userId).first();
}
async function setLastChoice(env, userId, cat, diff) {
  await env.DB.prepare(
    `INSERT INTO last_choice (user_id, topic, difficulty) VALUES (?1, ?2, ?3)
     ON CONFLICT(user_id) DO UPDATE SET topic = excluded.topic, difficulty = excluded.difficulty`,
  ).bind(userId, cat, diff).run();
}

// --- Direct Discord REST calls (no Client/user.send() outside the Gateway model) ---
const API = 'https://discord.com/api/v10';

async function sendDM(env, userId, embeds) {
  const dmChannel = await fetch(`${API}/users/@me/channels`, {
    method: 'POST',
    headers: { Authorization: `Bot ${env.DISCORD_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ recipient_id: userId }),
  }).then((r) => r.json());

  const res = await fetch(`${API}/channels/${dmChannel.id}/messages`, {
    method: 'POST',
    headers: { Authorization: `Bot ${env.DISCORD_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ embeds }),
  });
  if (!res.ok) throw new Error('DM failed');
}

async function sendToChannel(env, channelId, embeds) {
  await fetch(`${API}/channels/${channelId}/messages`, {
    method: 'POST',
    headers: { Authorization: `Bot ${env.DISCORD_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ embeds }),
  });
}

const json = (data) => new Response(JSON.stringify(data), { headers: { 'Content-Type': 'application/json' } });

export default {
  async fetch(request, env) {
    if (request.method !== 'POST') return new Response('OK'); // lets Cloudflare health-check GET pass

    const signature = request.headers.get('x-signature-ed25519');
    const timestamp = request.headers.get('x-signature-timestamp');
    const body = await request.text();

    const isValid = signature && timestamp && await verifyKey(body, signature, timestamp, env.DISCORD_PUBLIC_KEY);
    if (!isValid) return new Response('Bad signature', { status: 401 });

    const interaction = JSON.parse(body);

    if (interaction.type === InteractionType.PING) {
      return json({ type: ResponseType.PONG });
    }

    try {
      return await handle(interaction, env);
    } catch (err) {
      console.error(err);
      return json({
        type: ResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
        data: { content: "😴 I'm taking a nap, try again in a bit.", flags: EPHEMERAL },
      });
    }
  },
};

const tooFast = (ms) => json({
  type: ResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
  data: { content: `Slow down! Try again in ${Math.ceil(ms / 1000)}s.`, flags: EPHEMERAL },
});

async function handle(interaction, env) {
    const userId = interaction.member?.user?.id || interaction.user?.id;

    // /ping and /practice
    if (interaction.type === InteractionType.APPLICATION_COMMAND) {
      if (interaction.data.name === 'ping') {
        return json({
          type: ResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
          data: { content: 'Pong! Only you can see this.', flags: EPHEMERAL },
        });
      }

      if (interaction.data.name === 'practice') {
        const waitLeft = await takeCooldown(env, userId);
        if (waitLeft > 0) return tooFast(waitLeft);

        const components = [categoryMenu()];
        const last = await getLastChoice(env, userId);
        if (last) {
          const label = CATEGORIES.find((c) => c.value === last.cat)?.label || last.cat;
          components.push(actionRow([
            button({ custom_id: `diff:${last.cat}:${last.diff}`, label: `🔁 Same as last time (${label}, ${last.diff})`, style: 3 }),
          ]));
        }

        return json({
          type: ResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
          data: { content: '**Step 1/3:** Which topic do you want to practice?', components, flags: EPHEMERAL },
        });
      }
    }

    // Select menu + buttons
    if (interaction.type === InteractionType.MESSAGE_COMPONENT) {
      const customId = interaction.data.custom_id;

      // 2) Category chosen -> show difficulty buttons
      if (interaction.data.component_type === 3 && customId === 'cat') {
        const cat = interaction.data.values[0];
        return json({
          type: ResponseType.UPDATE_MESSAGE,
          data: { content: '**Step 2/3:** How hard should it be? _(Easy = most people solve it)_', components: [difficultyButtons(cat)] },
        });
      }

      const [type, cat, diff, source] = customId.split(':');

      // Difficulty chosen -> ask for source
      if (type === 'diff') {
        return json({
          type: ResponseType.UPDATE_MESSAGE,
          data: { content: '**Step 3/3:** Where should the question come from?', components: [sourceButtons(cat, diff)] },
        });
      }

      // Source chosen, or "Another one" clicked -> pick and show a question
      if (type === 'src' || type === 'again') {
        if (type === 'again') {
          const waitLeft = await takeCooldown(env, userId);
          if (waitLeft > 0) return tooFast(waitLeft);
        }
        const q = await pickQuestion(env, cat, diff, source);
        if (!q) {
          return json({
            type: ResponseType.UPDATE_MESSAGE,
            data: { content: "Hmm, I couldn't find a question for that combination. Try another difficulty!", components: [] },
          });
        }
        await setLastChoice(env, userId, cat, diff);
        return json({
          type: ResponseType.UPDATE_MESSAGE,
          data: { content: '', embeds: [questionEmbed(q, source)], components: [actionButtons(cat, diff, source, q)] },
        });
      }

      // Hint requested (customId: hint:<slug>:<number>)
      if (type === 'hint') {
        const slug = cat;
        const n = Number(diff);
        const hints = await getHints(env, slug);

        if (hints.length === 0) {
          return json({ type: ResponseType.CHANNEL_MESSAGE_WITH_SOURCE, data: { content: 'No official hints for this one. Try thinking about the topic tag!', flags: EPHEMERAL } });
        }
        if (n > hints.length) {
          return json({ type: ResponseType.CHANNEL_MESSAGE_WITH_SOURCE, data: { content: 'That was the last hint! 💪', flags: EPHEMERAL } });
        }

        const next = actionRow([button({ custom_id: `hint:${slug}:${n + 1}`, label: '💡 Next hint', style: 2 })]);
        // Hint 1 comes from the question card -> new private message; "Next hint" clicks edit that message.
        const data = { content: `**Hint ${n}/${hints.length}:** ${hints[n - 1]}`, components: n < hints.length ? [next] : [] };
        return json(n === 1
          ? { type: ResponseType.CHANNEL_MESSAGE_WITH_SOURCE, data: { ...data, flags: EPHEMERAL } }
          : { type: ResponseType.UPDATE_MESSAGE, data });
      }

      // Send the current question card to the user's DMs
      if (type === 'dm') {
        try {
          await sendDM(env, userId, interaction.message.embeds);
          return json({ type: ResponseType.CHANNEL_MESSAGE_WITH_SOURCE, data: { content: 'Sent to your DMs! 📩', flags: EPHEMERAL } });
        } catch {
          return json({ type: ResponseType.CHANNEL_MESSAGE_WITH_SOURCE, data: { content: 'Could not DM you — check that server members are allowed to DM you.', flags: EPHEMERAL } });
        }
      }

      // Post the current question card publicly in the channel
      if (type === 'share') {
        await sendToChannel(env, interaction.channel_id, interaction.message.embeds);
        return json({ type: ResponseType.CHANNEL_MESSAGE_WITH_SOURCE, data: { content: 'Shared in the channel! 📢', flags: EPHEMERAL } });
      }
    }

    return new Response('Unhandled interaction', { status: 400 });
}
