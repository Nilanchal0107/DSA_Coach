# 🤖 Build Your Own DSA Practice Bot for Discord
### A complete beginner's guide — from zero to a working bot

This guide walks you through building a **private, personalized practice-question bot** for the Coders' Club DSA server.

**What the finished bot does:**

1. A member types `/practice`
2. The bot replies **privately** (only they can see it)
3. It asks: **Category → Difficulty → LeetCode or Other**
4. It gives one matching question, with a **💡 Hint** button
5. Later: it remembers what they've solved and picks smarter questions

---

## 📑 Table of Contents

- [Part 0: Understand what a bot really is](#part-0-understand-what-a-bot-really-is)
- [Phase 0: Get your tools ready](#phase-0-get-your-tools-ready)
- [Phase 1: Create the bot account](#phase-1-create-the-bot-account)
- [Phase 2: Your first working command](#phase-2-your-first-working-command)
- [Phase 3: Collect the questions](#phase-3-collect-the-questions)
- [Phase 4: The question flow (dropdown + buttons)](#phase-4-the-question-flow-dropdown--buttons)
- [Phase 5: Picking the question](#phase-5-picking-the-question)
- [Phase 6: Hints](#phase-6-hints)
- [Phase 7: Nice extras](#phase-7-nice-extras)
- [Phase 8: Keep it running 24/7](#phase-8-keep-it-running-247)
- [Phase 9: Move it to the club server](#phase-9-move-it-to-the-club-server)
- [Phase 10: Real personalization](#phase-10-real-personalization)
- [Troubleshooting](#troubleshooting)
- [Final checklist](#final-checklist)

---

## Part 0: Understand what a bot really is

Before touching any code, let's answer one question: **what is a Discord bot?**

A bot is **not** something that lives inside Discord. It's an ordinary program, running on some computer, that logs into Discord using a special "robot account".

Think of it like a **restaurant**:

- **Discord** = the restaurant's front desk
- **The user** = a customer who places an order (`/practice`)
- **Your program** = the kitchen
- **The bot account** = the kitchen's phone number

When a customer orders, the front desk **calls your kitchen**, saying "someone ordered /practice." Your program decides what to cook, then sends the answer back.

Two big consequences of this:

1. **You need a program** (your code).
2. **You need a computer that stays on**, because if the kitchen closes, the phone rings forever and nobody answers. That's why bots go "offline."

### Which language are we using?

**JavaScript with the `discord.js` library.** Why?

- It's the most popular bot library, so almost every tutorial and every question online has an answer.
- You don't have to build anything from scratch. `discord.js` already knows how to talk to Discord for you.

---

## Phase 0: Get your tools ready

### 1. Install Node.js
Node.js lets JavaScript run on your computer (not just in a browser).
Download the **LTS** version from https://nodejs.org and install it.

Check it worked by opening a terminal and typing:
```
node -v
```
You should see a version number.

### 2. Install VS Code
A friendly place to write code: https://code.visualstudio.com

### 3. Create a separate TEST server
In Discord: tap **+** → **Create My Own** → name it something like "Bot Testing".

> **Why a separate server?** Your half-built bot will crash, spam, and send weird messages. You don't want 100 club members watching you debug. Test in private, then move to the club server when it works.

### 4. Turn on Developer Mode
**User Settings → Advanced → Developer Mode → ON.**

> **Why?** Every server, channel, and user has a secret number called an **ID**. Developer Mode lets you right-click and **Copy ID**. You'll need a few of them.

---

## Phase 1: Create the bot account

Discord must know your bot exists before it lets a program log in as it.

### Step 1: Create the application
1. Go to https://discord.com/developers/applications
2. Click **New Application** and name it (for example, "DSA Practice Bot")

### Step 2: Copy the Application ID
On the **General Information** page, copy the **Application ID**. Save it in a notepad. (This is your `CLIENT_ID`.)

### Step 3: Get the token
1. Open the **Bot** tab
2. Click **Reset Token** and copy it

> ⚠️ **The token is your bot's password.**
> Anyone who has it can control your bot. **Never** paste it into Discord, a screenshot, or GitHub. If it ever leaks, click **Reset Token** again to make the old one useless.

### Step 4: Invite the bot to your TEST server
1. Open **OAuth2 → URL Generator**
2. Under **Scopes**, tick: `bot` and `applications.commands`
3. Under **Bot Permissions**, tick: **Send Messages** and **Embed Links**
4. Copy the generated URL at the bottom, open it in your browser, and pick your **test server**

The bot now appears in your member list, but **offline**. That's normal: the account exists, but no program is logged into it yet.

### Step 5: Copy your test server's ID
Right-click your test server's icon → **Copy Server ID**. (This is your `GUILD_ID`.)

---

## Phase 2: Your first working command

Goal: make the smallest possible bot. `/ping` replies "Pong!" **privately**.

> **Why start this small?** If `/ping` works, you've proven that your token, invite, permissions, and code all work. Everything after this is just adding more commands. If you skip this and build everything at once, a single mistake could be hiding anywhere.

### Step 1: Create the project
Make a new folder (for example, `dsa-bot`), open it in VS Code, open the terminal, and run:

```bash
npm init -y
npm install discord.js dotenv
```

- `discord.js` = the library that talks to Discord
- `dotenv` = loads your secrets from a separate file

### Step 2: Store your secrets
Create a file named `.env`:

```
TOKEN=paste-your-bot-token-here
CLIENT_ID=paste-your-application-id-here
GUILD_ID=paste-your-test-server-id-here
```

Now create a file named `.gitignore` containing:

```
.env
node_modules
```

> **Why?** If you ever upload this project to GitHub, `.gitignore` makes sure your token is **not** uploaded with it.

### Step 2.5: Understand why there are two files

Discord needs to be told **which slash commands exist** before it can show them in the `/` menu. That's a one-time **registration**. After that, your bot has to be running to **listen** for people using them.

So we need:
- `deploy-commands.js` → registers commands (run once, or when you add/change commands)
- `index.js` → the bot itself (keep this running)

### Step 3: `deploy-commands.js`

```js
require('dotenv').config();
const { REST, Routes, SlashCommandBuilder } = require('discord.js');

const commands = [
  new SlashCommandBuilder()
    .setName('ping')
    .setDescription('Check if the bot is alive'),
].map((c) => c.toJSON());

const rest = new REST().setToken(process.env.TOKEN);

rest
  .put(Routes.applicationGuildCommands(process.env.CLIENT_ID, process.env.GUILD_ID), {
    body: commands,
  })
  .then(() => console.log('Commands registered!'))
  .catch(console.error);
```

### Step 4: `index.js`

```js
require('dotenv').config();
const { Client, Events, GatewayIntentBits, MessageFlags } = require('discord.js');

const client = new Client({ intents: [GatewayIntentBits.Guilds] });

client.once(Events.ClientReady, () => {
  console.log(`Logged in as ${client.user.tag}`);
});

client.on(Events.InteractionCreate, async (interaction) => {
  if (interaction.isChatInputCommand() && interaction.commandName === 'ping') {
    await interaction.reply({
      content: 'Pong! Only you can see this.',
      flags: MessageFlags.Ephemeral,
    });
  }
});

client.login(process.env.TOKEN);
```

> The line `flags: MessageFlags.Ephemeral` is the magic behind **"only you can see this."** Your whole bot idea depends on it.

### Step 5: Run it

```bash
node deploy-commands.js
node index.js
```

You should see `Logged in as ...`, and the bot turns **online** in your server. Type `/ping`. 🎉

---

## Phase 3: Collect the questions

### The problem
When someone types `/practice`, the bot needs a list of questions to choose from. Where does that list come from?

**Bad idea:** ask LeetCode every single time someone uses the command.
- It's slow (users wait).
- LeetCode may block you for sending too many requests.

**Analogy:** it's like phoning the library every time you want a book title, instead of keeping a copy of the catalogue at home.

### The solution
Write a separate script that runs **once a day**, downloads all the questions, and saves them into files. The bot then reads from those files instantly.

### 3A. LeetCode problems

LeetCode has no official public API, but its website uses a "GraphQL" endpoint at `https://leetcode.com/graphql`. You send it a query and it returns data.

Create `fetch-problems.js`:

```js
const fs = require('fs');

const QUERY = `
query problemsetQuestionList($categorySlug: String, $limit: Int, $skip: Int, $filters: QuestionListFilterInput) {
  problemsetQuestionList: questionList(
    categorySlug: $categorySlug
    limit: $limit
    skip: $skip
    filters: $filters
  ) {
    total: totalNum
    questions: data {
      acRate
      difficulty
      questionFrontendId
      paidOnly: isPaidOnly
      title
      titleSlug
      topicTags { name slug }
    }
  }
}`;

const PAGE_SIZE = 100; // LeetCode caps each request at 100 regardless of the limit you ask for

async function fetchPage(skip) {
  const res = await fetch('https://leetcode.com/graphql', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      query: QUERY,
      variables: { categorySlug: '', skip, limit: PAGE_SIZE, filters: {} },
    }),
  });
  const json = await res.json();
  return json.data.problemsetQuestionList;
}

// Splits acceptance rates into 3 evenly-sized buckets instead of fixed
// percentages, since LeetCode's acRate distribution skews low (see Phase 3C).
function acRateTierPicker(acRates) {
  const sorted = [...acRates].sort((a, b) => a - b);
  const p33 = sorted[Math.floor(sorted.length * 0.33)];
  const p66 = sorted[Math.floor(sorted.length * 0.66)];
  return (rate) => (rate < p33 ? 'hard' : rate < p66 ? 'medium' : 'easy');
}

async function fetchLeetCode() {
  let all = [];
  let skip = 0;
  let total = Infinity;

  while (skip < total) {
    const page = await fetchPage(skip);
    total = page.total;
    all = all.concat(page.questions);
    skip += PAGE_SIZE;
    await new Promise((r) => setTimeout(r, 300)); // be polite to LeetCode's unofficial endpoint
  }

  // Keep only free problems, and store only what we need
  const free = all.filter((q) => !q.paidOnly);
  const tierOf = acRateTierPicker(free.map((q) => q.acRate));

  const cleaned = free.map((q) => ({
    id: q.questionFrontendId,
    title: q.title,
    slug: q.titleSlug,
    difficulty: q.difficulty, // "Easy" | "Medium" | "Hard" (LeetCode's own label, kept for reference)
    acRate: q.acRate,
    tier: tierOf(q.acRate), // acceptance-rate-based bucket, evenly split, used for filtering
    tags: q.topicTags.map((t) => t.slug),
  }));

  fs.writeFileSync('leetcode.json', JSON.stringify(cleaned, null, 2));
  console.log(`Saved ${cleaned.length} LeetCode problems`);
}

fetchLeetCode().catch(console.error);
```

> ⚠️ **Heads up:** LeetCode changes this unofficial query from time to time. If it stops working, search GitHub for "leetcode graphql api" and copy the current query from a project that's still maintained. Only the query text changes. The rest of your code stays the same.

> ⚠️ **Pagination matters:** LeetCode's endpoint silently caps each response at 100 questions, no matter what `limit` you pass. Asking for `limit: 5000` in one request quietly gives you only the first 100 problems (oldest, lowest IDs) — not a random or representative 100. You must loop over `skip` in pages of 100 until you've collected `total` questions, with a small delay between requests so you don't get rate-limited.

**Why remove paid problems?** Most students don't have LeetCode Premium. Giving them a locked question is a terrible experience.

### 3B. Non-LeetCode problems (Codeforces)

Codeforces has an **official, free API**. Add this to a second script, `fetch-codeforces.js`:

```js
const fs = require('fs');

async function fetchCodeforces() {
  const res = await fetch('https://codeforces.com/api/problemset.problems');
  const json = await res.json();

  const cleaned = json.result.problems
    .filter((p) => p.rating) // skip unrated ones
    .map((p) => ({
      title: p.name,
      url: `https://codeforces.com/problemset/problem/${p.contestId}/${p.index}`,
      rating: p.rating,
      tags: p.tags,
    }));

  fs.writeFileSync('codeforces.json', JSON.stringify(cleaned, null, 2));
  console.log(`Saved ${cleaned.length} Codeforces problems`);
}

fetchCodeforces().catch(console.error);
```

Run both once:

```bash
node fetch-problems.js
node fetch-codeforces.js
```

You'll get `leetcode.json` and `codeforces.json`. Set them to refresh automatically every day later (see Phase 8).

### 3C. About difficulty

Your original idea used acceptance rate to define difficulty with fixed cutoffs:
- Easy: above 90%
- Medium: above 60%
- Hard: below 60%

**The catch:** almost no LeetCode problem has an acceptance rate above 90%, so your "Easy" pool would be nearly empty. Most Easy problems are around 50–65%.

**What we actually built instead:** rather than fixed percentages, `fetch-problems.js` sorts every free problem by `acRate` and cuts it into **three evenly-sized buckets** (33rd and 66th percentile), so `easy`/`medium`/`hard` each end up with roughly the same number of problems no matter how the underlying distribution is shaped. Each problem gets this as a `tier` field, separate from LeetCode's own `difficulty` label — the two won't always agree (a LeetCode-labeled "Easy" problem can land in the `medium` tier if its acceptance rate is middling).

> This means Phase 4/5's difficulty buttons should filter LeetCode problems on `q.tier`, not `q.difficulty`. The `difficulty` field is kept in `leetcode.json` too, just for display in the question card.

For Codeforces, map its rating number to a level:

| Level  | Codeforces rating |
|--------|-------------------|
| Easy   | 800–1000          |
| Medium | 1100–1600         |
| Hard   | 1700 and above    |

---

## Phase 4: The question flow (dropdown + buttons)

### The building blocks Discord gives you

| Piece | What it looks like | Used for |
|---|---|---|
| **Select menu** | A dropdown list | Category |
| **Buttons** | Tappable buttons | Difficulty, source, hint |
| **Embed** | A neat card with title, description, colour | Showing the question |

### The flow

```
/practice
   ↓
[Category dropdown]        →  user picks "Graphs"
   ↓ (same message updates)
[Easy] [Medium] [Hard]     →  user taps "Medium"
   ↓ (same message updates)
[LeetCode] [Other]         →  user taps "LeetCode"
   ↓ (same message updates)
📌 Question card + [💡 Hint] [🔁 Another one]
```

### The tricky part: your bot forgets between clicks

Each click arrives as a **brand-new event**. When the user taps "Medium", how does the bot remember they chose "Graphs" a moment ago?

**Solution:** every button and menu has a hidden name called a **`customId`**. We write the earlier answers *inside* the customId.

The "Medium" button's customId becomes: `diff:graph:medium`

When it's clicked, the bot splits that text on the `:` and instantly knows everything. It's like **writing your order on the ticket** instead of hoping the waiter remembers.

> Limits: a `customId` can be at most 100 characters, and a dropdown can have at most 25 options.

### Add the command

In `deploy-commands.js`, add a second command to the `commands` list:

```js
new SlashCommandBuilder()
  .setName('practice')
  .setDescription('Get a personalized practice question'),
```

Then run `node deploy-commands.js` again.

### Add the flow to `index.js`

Replace your `InteractionCreate` handler with this:

```js
const {
  Client, Events, GatewayIntentBits, MessageFlags,
  ActionRowBuilder, StringSelectMenuBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder,
} = require('discord.js');

// Categories: label shown to users -> LeetCode tag slug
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

function categoryMenu() {
  return new ActionRowBuilder().addComponents(
    new StringSelectMenuBuilder()
      .setCustomId('cat')
      .setPlaceholder('Pick a topic')
      .addOptions(CATEGORIES),
  );
}

function difficultyButtons(cat) {
  return new ActionRowBuilder().addComponents(
    ['easy', 'medium', 'hard'].map((d) =>
      new ButtonBuilder()
        .setCustomId(`diff:${cat}:${d}`)
        .setLabel(d[0].toUpperCase() + d.slice(1))
        .setStyle(ButtonStyle.Secondary),
    ),
  );
}

function sourceButtons(cat, diff) {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`src:${cat}:${diff}:lc`).setLabel('LeetCode').setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId(`src:${cat}:${diff}:cf`).setLabel('Other (Codeforces)').setStyle(ButtonStyle.Secondary),
  );
}

client.on(Events.InteractionCreate, async (interaction) => {
  // 1) /practice starts the flow
  if (interaction.isChatInputCommand() && interaction.commandName === 'practice') {
    return interaction.reply({
      content: '**Step 1/3:** Which topic do you want to practice?',
      components: [categoryMenu()],
      flags: MessageFlags.Ephemeral,
    });
  }

  // 2) Category chosen -> show difficulty buttons
  if (interaction.isStringSelectMenu() && interaction.customId === 'cat') {
    const cat = interaction.values[0];
    return interaction.update({
      content: '**Step 2/3:** How hard should it be?',
      components: [difficultyButtons(cat)],
    });
  }

  // 3) Buttons
  if (interaction.isButton()) {
    const [type, cat, diff, source] = interaction.customId.split(':');

    // Difficulty chosen -> ask for source
    if (type === 'diff') {
      return interaction.update({
        content: '**Step 3/3:** Where should the question come from?',
        components: [sourceButtons(cat, diff)],
      });
    }

    // Source chosen -> pick and show a question
    if (type === 'src') {
      const q = pickQuestion(cat, diff, source); // written in Phase 5
      if (!q) {
        return interaction.update({
          content: 'Hmm, I couldn\'t find a question for that combination. Try another difficulty!',
          components: [],
        });
      }
      return interaction.update({
        content: '',
        embeds: [questionEmbed(q, source)],
        components: [actionButtons(cat, diff, source, q)],
      });
    }
  }
});
```

`interaction.update()` is important: it **edits the same message** step by step, so the chat doesn't fill up with lots of private messages.

---

## Phase 5: Picking the question

Add these helper functions to `index.js` (above the handler):

```js
const fs = require('fs');

const leetcode = JSON.parse(fs.readFileSync('leetcode.json', 'utf8'));
const codeforces = JSON.parse(fs.readFileSync('codeforces.json', 'utf8'));

function cfLevel(rating) {
  if (rating <= 1000) return 'easy';
  if (rating <= 1600) return 'medium';
  return 'hard';
}

function pickQuestion(cat, diff, source) {
  let pool;
  if (source === 'lc') {
    pool = leetcode.filter(
      (q) => q.tags.includes(cat) && q.difficulty.toLowerCase() === diff,
    );
  } else {
    // Codeforces tags use different names, so map when needed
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
  return new EmbedBuilder()
    .setTitle(source === 'lc' ? `#${q.id} ${q.title}` : q.title)
    .setURL(url)
    .setDescription(source === 'lc'
      ? `**Difficulty:** ${q.difficulty}\n**Acceptance:** ${q.acRate.toFixed(1)}%`
      : `**Rating:** ${q.rating}`)
    .addFields({ name: 'Topics', value: q.tags.join(', ') || '—' })
    .setColor(0x4d62e8);
}

function actionButtons(cat, diff, source, q) {
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`again:${cat}:${diff}:${source}`).setLabel('🔁 Another one').setStyle(ButtonStyle.Primary),
  );
  if (source === 'lc') {
    row.addComponents(
      new ButtonBuilder().setCustomId(`hint:${q.slug}:1`).setLabel('💡 Hint').setStyle(ButtonStyle.Secondary),
    );
  }
  return row;
}
```

Then handle the **🔁 Another one** button by adding this inside the `interaction.isButton()` block:

```js
if (type === 'again') {
  const q = pickQuestion(cat, diff, source);
  if (!q) return interaction.update({ content: 'No more questions here!', components: [] });
  return interaction.update({
    embeds: [questionEmbed(q, source)],
    components: [actionButtons(cat, diff, source, q)],
  });
}
```

> ⚠️ Notice: `again:${cat}:${diff}:${source}` has the same layout as the `src` button, so the same `split(':')` line works for both.

---

## Phase 6: Hints

### Where do hints come from?
- **LeetCode:** many problems include official hints, retrievable with the same GraphQL endpoint (the `hints` field on a question).
- **Codeforces:** no hints available. Later you can use an AI API (Groq's free tier is an option) to generate one.

### Give hints in STEPS, not all at once
If you show everything at once, students never struggle, and struggling is how people learn.

- **Hint 1:** a small nudge
- **Hint 2:** names the approach
- **Hint 3:** shows pseudo-code

### How to fetch a hint (only when clicked)

```js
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
  return json.data?.question?.hints || [];
}
```

### Handle the hint button
The button's customId is `hint:<slug>:<number>`. Add this in the button block:

```js
if (type === 'hint') {
  const slug = cat;               // 2nd part of the id
  const n = Number(diff);         // 3rd part of the id
  const hints = await fetchHints(slug);

  if (hints.length === 0) {
    return interaction.reply({ content: 'No official hints for this one. Try thinking about the topic tag!', flags: MessageFlags.Ephemeral });
  }
  if (n > hints.length) {
    return interaction.reply({ content: 'That was the last hint! 💪', flags: MessageFlags.Ephemeral });
  }

  const next = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`hint:${slug}:${n + 1}`).setLabel('💡 Next hint').setStyle(ButtonStyle.Secondary),
  );
  return interaction.reply({
    content: `**Hint ${n}/${hints.length}:** ${hints[n - 1]}`,
    components: n < hints.length ? [next] : [],
    flags: MessageFlags.Ephemeral,
  });
}
```

> **Tip:** hints can contain HTML tags. Strip them with a simple `.replace(/<[^>]*>/g, '')` before sending.

---

## Phase 7: Nice extras

| Extra | Why it helps | How |
|---|---|---|
| **📩 Send to my DMs** | Private (ephemeral) messages vanish, and users lose their question | On click: `interaction.user.send({ embeds: [...] })`, wrapped in `try/catch` because some people block DMs |
| **📢 Share in channel** | Private by default, public when they want help | On click: `interaction.channel.send(...)`. The bot needs **Send Messages** in that channel |
| **Remember last choices** | Nobody wants to answer 3 menus every time | Save each user's last category/difficulty and offer "same again" |
| **Cooldown** | Stops one person spamming the command | Keep a small `Map` of `userId → last used time` |

---

## Phase 8: Keep it running 24/7

Right now your bot only lives while `node index.js` is running on your laptop. Close the laptop and it goes offline.

### Options
- **While testing:** your laptop is fine.
- **For the club:** a computer that never sleeps.
  - A **spare PC / lab machine** the club controls
  - A **free-tier cloud server** (for example, Oracle Cloud's "Always Free" tier)

Free offers change often, so check the current terms before choosing.

### Keeping it alive after crashes
Install **pm2**, a tool that restarts your bot automatically:

```bash
npm install -g pm2
pm2 start index.js --name dsa-bot
pm2 save
pm2 startup
```

### Refresh the question lists daily
Use **cron** on Linux, or pm2's cron option:

```bash
pm2 start fetch-problems.js --cron "0 3 * * *" --no-autorestart
pm2 start fetch-codeforces.js --cron "0 3 * * *" --no-autorestart
```

(Then restart the bot occasionally, or make it reload the JSON files, so it sees the new data.)

---

## Phase 9: Move it to the club server

1. Open your **OAuth2 invite link** again, but this time choose the **club server**. (You'll need the *Manage Server* permission there.)
2. In `.env`, change `GUILD_ID` to the club server's ID.
3. Run `node deploy-commands.js` again to register the commands there.
4. **Remember the channel override lesson:** if a channel blocks @everyone from sending messages, give the **bot's role** its own permission there.
5. **Test with a normal member account**, not your admin account. Admins bypass most permission checks, so your own account will hide problems that regular members would hit.
6. Create a dedicated channel like `#practice` and pin a short guide on how to use `/practice`.

---

## Phase 10: Real personalization

Right now the bot is a **filter with a random button**. LeetCode's own "Pick One" does the same, so the bot isn't truly *personal* yet.

**Root cause:** the bot knows nothing about the user.

**Fix:** give it a memory.

### Step 1: Add a "✅ I solved it" button
When clicked, save `userId + problem` in a small database. **SQLite** is perfect for a beginner (one file, no server to run). Install with `npm install better-sqlite3`.

### Step 2: Use the memory
- **Skip solved problems** when picking
- **Find weak topics:** count solved problems per tag. If someone has 40 array problems and 2 graph problems, offer a **"🎯 Pick for me"** option that leans toward graphs
- **Move them up gradually:** after a few easy wins in a topic, suggest a medium

### Step 3: Reuse the LeetMesh account links
LeetMesh already knows which LeetCode account belongs to each Discord user. If your bot asks everyone to link again, they have to do the setup twice.

**Best plan:** ask Ishaan (who built LeetMesh) for a small endpoint on his server, something like *"give me the LeetCode username for this Discord user."* Then your bot can fetch that user's solved problems from LeetCode itself, and you don't even need the "I solved it" button.

---

## Troubleshooting

| Problem | Likely cause | Fix |
|---|---|---|
| Bot is offline | `index.js` isn't running | Run `node index.js` |
| Slash commands don't appear | Commands not registered | Run `node deploy-commands.js`, then restart Discord |
| "Invalid Token" error | Wrong/old token in `.env` | Reset the token and update `.env` |
| "Missing Access" / "Missing Permissions" | Bot not invited properly, or channel override blocks it | Re-invite with `applications.commands` scope; check channel permissions for the bot's role |
| "This interaction failed" | Your code took over 3 seconds to reply, or crashed | Reply quickly; use `interaction.deferReply()` for slow work, and check the terminal for errors |
| LeetCode fetch returns nothing | LeetCode changed its unofficial query | Copy the updated query from a maintained GitHub project |
| Hint button says "no hints" | Not every problem has official hints | Expected. Fall back to AI-generated hints later |

---

## ✅ Final checklist

- [ ] Node.js, VS Code installed
- [ ] Test server created, Developer Mode on
- [ ] Bot application created, token saved **privately**
- [ ] Bot invited to test server
- [ ] `/ping` works
- [ ] `leetcode.json` (all pages, with `tier` field) and `codeforces.json` downloaded
- [ ] `/practice` flow works: category → difficulty → source → question
- [ ] Hint button works
- [ ] Extras added (Another one, DM, Share)
- [ ] Bot runs 24/7 with pm2
- [ ] Moved to club server and tested as a normal member
- [ ] (Later) Memory + personalization

**Golden rule:** do one phase at a time, and don't move on until it works. 🚀
