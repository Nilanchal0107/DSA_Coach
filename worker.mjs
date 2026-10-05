// Cloudflare Worker entry point — Discord HTTP Interactions model.
// Discord POSTs
// every interaction here as a single HTTP request, and this must reply
// within Discord's 3-second window. No fs, no persistent in-memory state
// across requests — problem data and per-user state live in D1.

import { verifyKey } from 'discord-interactions';

const COOLDOWN_MS = 10_000;
const EPHEMERAL = 64;

const InteractionType = { PING: 1, APPLICATION_COMMAND: 2, MESSAGE_COMPONENT: 3, AUTOCOMPLETE: 4 };
const ResponseType = { PONG: 1, CHANNEL_MESSAGE_WITH_SOURCE: 4, UPDATE_MESSAGE: 7, AUTOCOMPLETE_RESULT: 8 };

// Labels are LeetCode's own tag names. First 25 fill the Step 1 menu (Discord's select-menu max);
// the rest are reachable only through the /practice topic autocomplete.
const TOPIC_LIST = [
  ['array', 'Array'], ['string', 'String'], ['hash-table', 'Hash Table'], ['two-pointers', 'Two Pointers'],
  ['binary-search', 'Binary Search'], ['linked-list', 'Linked List'], ['stack', 'Stack'], ['tree', 'Tree'],
  ['graph', 'Graph Theory'], ['dynamic-programming', 'Dynamic Programming'], ['greedy', 'Greedy'], ['backtracking', 'Backtracking'],
  ['math', 'Math'], ['sorting', 'Sorting'], ['depth-first-search', 'Depth-First Search'], ['breadth-first-search', 'Breadth-First Search'],
  ['bit-manipulation', 'Bit Manipulation'], ['prefix-sum', 'Prefix Sum'], ['matrix', 'Matrix'], ['sliding-window', 'Sliding Window'],
  ['heap-priority-queue', 'Heap (Priority Queue)'], ['binary-tree', 'Binary Tree'], ['union-find', 'Union-Find'],
  ['monotonic-stack', 'Monotonic Stack'], ['trie', 'Trie'],
  ['simulation', 'Simulation'], ['counting', 'Counting'], ['enumeration', 'Enumeration'], ['design', 'Design'],
  ['number-theory', 'Number Theory'], ['database', 'Database'], ['segment-tree', 'Segment Tree'], ['ordered-set', 'Ordered Set'],
  ['divide-and-conquer', 'Divide and Conquer'], ['combinatorics', 'Combinatorics'], ['bitmask', 'Bitmask'], ['queue', 'Queue'],
  ['binary-indexed-tree', 'Binary Indexed Tree'], ['memoization', 'Memoization'], ['recursion', 'Recursion'], ['geometry', 'Geometry'],
  ['hash-function', 'Hash Function'], ['shortest-path', 'Shortest Path'], ['string-matching', 'String Matching'],
  ['binary-search-tree', 'Binary Search Tree'], ['topological-sort', 'Topological Sort'],
];
const TOPICS = TOPIC_LIST.map(([value, label]) => ({ value, label }));
const CATEGORIES = TOPICS.slice(0, 25);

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
  math: 'math', sorting: 'sortings', 'depth-first-search': 'dfs and similar', 'bit-manipulation': 'bitmasks',
  bitmask: 'bitmasks', 'binary-tree': 'trees', 'union-find': 'dsu', matrix: 'matrices', geometry: 'geometry',
  'number-theory': 'number theory', combinatorics: 'combinatorics', 'divide-and-conquer': 'divide and conquer',
  'shortest-path': 'shortest paths',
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
    button({ custom_id: `dm:${q.key}`, label: '📩 Send to my DMs', style: 2 }),
    button({ custom_id: `share:${q.key}`, label: '📢 Share in channel', style: 2 }),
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
      ? `**Level:** ${q.tier}\n**Acceptance:** ${q.ac_rate?.toFixed(1) ?? '—'}%`
      : `**Rating:** ${q.rating}`,
    fields: [{ name: 'Topics', value: q.tags || '—' }],
    color: 0x4d62e8,
  };
}

async function getHints(env, slug) {
  const row = await env.DB.prepare(`SELECT hints FROM problems WHERE source = 'lc' AND key = ?`).bind(slug).first();
  return row?.hints ? JSON.parse(row.hints) : [];
}

// Fallback when D1 writes fail (e.g. free-tier daily write limit): per-isolate, so approximate.
const memCooldown = new Map();

// Atomic check-and-stamp: returns ms left to wait (0 = allowed, and the stamp is now set).
async function takeCooldown(env, userId) {
  const now = Date.now();
  try {
    const won = await env.DB.prepare(
      `INSERT INTO cooldowns (user_id, used_at) VALUES (?1, ?2)
       ON CONFLICT(user_id) DO UPDATE SET used_at = excluded.used_at WHERE used_at <= ?3
       RETURNING used_at`,
    ).bind(userId, now, now - COOLDOWN_MS).first();
    if (won) return 0;
    const row = await env.DB.prepare(`SELECT used_at FROM cooldowns WHERE user_id = ?`).bind(userId).first();
    return row ? Math.max(0, COOLDOWN_MS - (now - row.used_at)) : 0;
  } catch (err) {
    console.error('cooldown fallback', err);
    const wait = COOLDOWN_MS - (now - (memCooldown.get(userId) ?? 0));
    if (wait > 0) return wait;
    if (memCooldown.size > 1000) memCooldown.clear();
    memCooldown.set(userId, now);
    return 0;
  }
}
async function getLastChoice(env, userId) {
  return env.DB.prepare(`SELECT topic AS cat, difficulty AS diff FROM last_choice WHERE user_id = ?`).bind(userId).first();
}
async function setLastChoice(env, userId, cat, diff) {
  try {
    await env.DB.prepare(
      `INSERT INTO last_choice (user_id, topic, difficulty) VALUES (?1, ?2, ?3)
       ON CONFLICT(user_id) DO UPDATE SET topic = excluded.topic, difficulty = excluded.difficulty`,
    ).bind(userId, cat, diff).run();
  } catch (err) {
    console.error('last_choice write skipped', err); // non-essential: still show the question
  }
}

// One share per user + question + destination. Fails open if D1 writes are down.
async function claimShare(env, userId, key, target) {
  try {
    const r = await env.DB.prepare(
      `INSERT OR IGNORE INTO shares (user_id, problem_key, target) VALUES (?1, ?2, ?3) RETURNING 1 AS ok`,
    ).bind(userId, key, target).first();
    return !!r;
  } catch (err) {
    console.error('share dedupe skipped', err);
    return true;
  }
}
async function releaseShare(env, userId, key, target) {
  try {
    await env.DB.prepare(`DELETE FROM shares WHERE user_id = ?1 AND problem_key = ?2 AND target = ?3`).bind(userId, key, target).run();
  } catch (err) {
    console.error('share release skipped', err);
  }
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
  const res = await fetch(`${API}/channels/${channelId}/messages`, {
    method: 'POST',
    headers: { Authorization: `Bot ${env.DISCORD_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ embeds }),
  });
  if (!res.ok) throw new Error('Channel post failed');
}

// --- Forum posting: "Share in channel" becomes a tagged forum post when the server has one configured ---
// env.FORUMS = JSON map of guild id -> forum channel id (wrangler.toml [vars]).
const forumFor = (env, guildId) => {
  try { return JSON.parse(env.FORUMS || '{}')[guildId]; } catch { return undefined; }
};
// "Linked Lists" / "linked-list" / "hash-table" / "dp" all compare equal after this.
const ALIAS = { hashtable: 'hashing', dp: 'dynamicprogramming' };
const norm = (t) => {
  const n = t.toLowerCase().replace(/[^a-z]/g, '').replace(/s$/, '');
  return ALIAS[n] ?? n;
};

const tagCache = new Map(); // forumId -> { norm name -> tag id }, per isolate; a renamed tag shows up after the next cold start
async function forumTags(env, forumId) {
  if (!tagCache.has(forumId)) {
    const ch = await fetch(`${API}/channels/${forumId}`, { headers: { Authorization: `Bot ${env.DISCORD_TOKEN}` } }).then((r) => r.json());
    tagCache.set(forumId, Object.fromEntries((ch.available_tags || []).map((t) => [norm(t.name), t.id])));
  }
  return tagCache.get(forumId);
}

async function postToForum(env, forumId, embeds) {
  const map = await forumTags(env, forumId);
  const topics = (embeds[0]?.fields?.find((f) => f.name === 'Topics')?.value || '').split(',');
  let tags = [...new Set(topics.map((t) => map[norm(t)]).filter(Boolean))].slice(0, 5);
  if (!tags.length && map.other) tags = [map.other];
  const res = await fetch(`${API}/channels/${forumId}/threads`, {
    method: 'POST',
    headers: { Authorization: `Bot ${env.DISCORD_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: (embeds[0]?.title || 'Practice question').slice(0, 100), applied_tags: tags, message: { embeds } }),
  });
  if (!res.ok) throw new Error(`Forum post failed: ${res.status} ${await res.text()}`);
  return (await res.json()).id;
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

    // /practice topic: autocomplete = the search box
    if (interaction.type === InteractionType.AUTOCOMPLETE) {
      const typed = (interaction.data.options?.find((o) => o.focused)?.value || '').toLowerCase();
      const hits = TOPICS.filter((t) => t.label.toLowerCase().includes(typed) || t.value.includes(typed)).slice(0, 25);
      return json({ type: ResponseType.AUTOCOMPLETE_RESULT, data: { choices: hits.map((t) => ({ name: t.label, value: t.value })) } });
    }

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

        // Topic typed into the search box -> skip straight to difficulty
        const picked = interaction.data.options?.find((o) => o.name === 'topic')?.value;
        if (picked && TOPICS.some((t) => t.value === picked)) {
          return json({
            type: ResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
            data: { content: '**Step 2/3:** How hard should it be? _(Easy = most people solve it)_', components: [difficultyButtons(picked)], flags: EPHEMERAL },
          });
        }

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

      // Send the current question card to the user's DMs, or post it in the channel. Once per user + question + destination.
      if (type === 'dm' || type === 'share') {
        const key = cat; // customId: dm:<key> | share:<key>
        const forumId = type === 'share' ? forumFor(env, interaction.guild_id) : undefined;
        const target = type === 'dm' ? 'dm' : forumId ? `forum:${forumId}` : `ch:${interaction.channel_id}`;
        const ephemeral = (content) => json({ type: ResponseType.CHANNEL_MESSAGE_WITH_SOURCE, data: { content, flags: EPHEMERAL } });
        // Drop the used button from the card so it can't be clicked again.
        const finish = (content) => json({
          type: ResponseType.UPDATE_MESSAGE,
          data: {
            content,
            components: interaction.message.components
              .map((row) => actionRow(row.components.filter((c) => c.custom_id !== customId).map(({ custom_id, label, style }) => button({ custom_id, label, style }))))
              .filter((row) => row.components.length),
          },
        });

        if (!(await claimShare(env, userId, key, target))) {
          return finish(type === 'dm' ? 'You already sent this one to your DMs.' : 'You already shared this one here.');
        }
        let threadId;
        try {
          if (type === 'dm') await sendDM(env, userId, interaction.message.embeds);
          else if (forumId) threadId = await postToForum(env, forumId, interaction.message.embeds);
          else await sendToChannel(env, interaction.channel_id, interaction.message.embeds);
        } catch (err) {
          console.error(err);
          await releaseShare(env, userId, key, target);
          return ephemeral(type === 'dm'
            ? 'Could not DM you — check that server members are allowed to DM you.'
            : "I couldn't post there — I need Create Posts / Send Messages and Embed Links permission.");
        }
        return finish(type === 'dm' ? 'Sent to your DMs! 📩' : threadId ? `Posted in <#${threadId}> 📢` : 'Shared in the channel! 📢');
      }
    }

    return new Response('Unhandled interaction', { status: 400 });
}
