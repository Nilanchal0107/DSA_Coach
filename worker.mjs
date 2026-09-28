// Cloudflare Worker entry point — Discord HTTP Interactions model.
// Unlike index.js (Gateway/WebSocket via discord.js Client), Discord POSTs
// every interaction here as a single HTTP request, and this must reply
// within Discord's 3-second window. No fs, no persistent in-memory state
// across requests — problem data and per-user state live in Workers KV.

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

const sourceButtons = (cat, diff) =>
  actionRow([
    button({ custom_id: `src:${cat}:${diff}:lc`, label: 'LeetCode', style: 1 }),
    button({ custom_id: `src:${cat}:${diff}:cf`, label: 'Other (Codeforces)', style: 2 }),
  ]);

function actionButtons(cat, diff, source, q) {
  const components = [
    button({ custom_id: `again:${cat}:${diff}:${source}`, label: '🔁 Another one', style: 1 }),
  ];
  if (source === 'lc') {
    components.push(button({ custom_id: `hint:${q.slug}:1`, label: '💡 Hint', style: 2 }));
  }
  components.push(
    button({ custom_id: 'dm', label: '📩 Send to my DMs', style: 2 }),
    button({ custom_id: 'share', label: '📢 Share in channel', style: 2 }),
  );
  return actionRow(components);
}

function cfLevel(rating) {
  if (rating <= 1000) return 'easy';
  if (rating <= 1600) return 'medium';
  return 'hard';
}

function pickQuestion(leetcode, codeforces, cat, diff, source) {
  let pool;
  if (source === 'lc') {
    pool = leetcode.filter((q) => q.tags.includes(cat) && q.tier === diff);
  } else {
    const cfTag = { array: 'implementation', string: 'strings', 'hash-table': 'data structures',
      'two-pointers': 'two pointers', 'binary-search': 'binary search', 'linked-list': 'data structures',
      stack: 'data structures', tree: 'trees', graph: 'graphs', 'dynamic-programming': 'dp',
      greedy: 'greedy', backtracking: 'brute force' }[cat];
    pool = codeforces.filter((q) => q.tags.includes(cfTag) && cfLevel(q.rating) === diff);
  }
  if (pool.length === 0) return null;
  return pool[Math.floor(Math.random() * pool.length)];
}

function questionEmbed(q, source) {
  const url = source === 'lc' ? `https://leetcode.com/problems/${q.slug}/` : q.url;
  return {
    title: source === 'lc' ? `#${q.id} ${q.title}` : q.title,
    url,
    description: source === 'lc'
      ? `**Difficulty:** ${q.difficulty}\n**Acceptance:** ${q.acRate.toFixed(1)}%`
      : `**Rating:** ${q.rating}`,
    fields: [{ name: 'Topics', value: q.tags.join(', ') || '—' }],
    color: 0x4d62e8,
  };
}

async function fetchHints(slug) {
  const res = await fetch('https://leetcode.com/graphql', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      query: `query hints($titleSlug: String!) { question(titleSlug: $titleSlug) { hints } }`,
      variables: { titleSlug: slug },
    }),
  });
  const json = await res.json();
  return (json.data?.question?.hints || []).map((h) => h.replace(/<[^>]*>/g, ''));
}

// --- KV-backed data + per-user state (no fs, no in-memory Maps across requests) ---
const cache = {}; // reused only while this isolate stays warm; always falls back to KV

async function getLeetcode(env) {
  if (!cache.leetcode) cache.leetcode = JSON.parse(await env.DSA_KV.get('leetcode'));
  return cache.leetcode;
}
async function getCodeforces(env) {
  if (!cache.codeforces) cache.codeforces = JSON.parse(await env.DSA_KV.get('codeforces'));
  return cache.codeforces;
}

async function checkCooldown(env, userId) {
  const last = await env.DSA_KV.get(`cooldown:${userId}`);
  return last ? Math.max(0, COOLDOWN_MS - (Date.now() - Number(last))) : 0;
}
async function setCooldown(env, userId) {
  await env.DSA_KV.put(`cooldown:${userId}`, String(Date.now()), { expirationTtl: 60 });
}
async function getLastChoice(env, userId) {
  const v = await env.DSA_KV.get(`last:${userId}`);
  return v ? JSON.parse(v) : null;
}
async function setLastChoice(env, userId, cat, diff) {
  await env.DSA_KV.put(`last:${userId}`, JSON.stringify({ cat, diff }), { expirationTtl: 2_592_000 });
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
        const waitLeft = await checkCooldown(env, userId);
        if (waitLeft > 0) {
          return json({
            type: ResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
            data: { content: `Slow down! You can use /practice again in ${Math.ceil(waitLeft / 1000)}s.`, flags: EPHEMERAL },
          });
        }
        await setCooldown(env, userId);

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
          data: { content: '**Step 2/3:** How hard should it be?', components: [difficultyButtons(cat)] },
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
        const leetcode = await getLeetcode(env);
        const codeforces = await getCodeforces(env);
        const q = pickQuestion(leetcode, codeforces, cat, diff, source);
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
        const hints = await fetchHints(slug);

        if (hints.length === 0) {
          return json({ type: ResponseType.CHANNEL_MESSAGE_WITH_SOURCE, data: { content: 'No official hints for this one. Try thinking about the topic tag!', flags: EPHEMERAL } });
        }
        if (n > hints.length) {
          return json({ type: ResponseType.CHANNEL_MESSAGE_WITH_SOURCE, data: { content: 'That was the last hint! 💪', flags: EPHEMERAL } });
        }

        const next = actionRow([button({ custom_id: `hint:${slug}:${n + 1}`, label: '💡 Next hint', style: 2 })]);
        return json({
          type: ResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
          data: {
            content: `**Hint ${n}/${hints.length}:** ${hints[n - 1]}`,
            components: n < hints.length ? [next] : [],
            flags: EPHEMERAL,
          },
        });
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
  },
};
