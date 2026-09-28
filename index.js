require('dotenv').config();
const fs = require('fs');
const {
  Client, Events, GatewayIntentBits, MessageFlags,
  ActionRowBuilder, StringSelectMenuBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder,
} = require('discord.js');

const client = new Client({ intents: [GatewayIntentBits.Guilds] });

const leetcode = JSON.parse(fs.readFileSync('leetcode.json', 'utf8'));
const codeforces = JSON.parse(fs.readFileSync('codeforces.json', 'utf8'));

const COOLDOWN_MS = 10_000;
const cooldowns = new Map(); // userId -> timestamp of last /practice use
const lastChoice = new Map(); // userId -> { cat, diff } from their last question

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
  row.addComponents(
    new ButtonBuilder().setCustomId('dm').setLabel('📩 Send to my DMs').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('share').setLabel('📢 Share in channel').setStyle(ButtonStyle.Secondary),
  );
  return row;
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

client.once(Events.ClientReady, () => console.log(`Logged in as ${client.user.tag}`));

client.on(Events.InteractionCreate, async (interaction) => {
  if (interaction.isChatInputCommand() && interaction.commandName === 'ping') {
    return interaction.reply({ content: 'Pong! Only you can see this.', flags: MessageFlags.Ephemeral });
  }

  // 1) /practice starts the flow
  if (interaction.isChatInputCommand() && interaction.commandName === 'practice') {
    const waitLeft = COOLDOWN_MS - (Date.now() - (cooldowns.get(interaction.user.id) || 0));
    if (waitLeft > 0) {
      return interaction.reply({
        content: `Slow down! You can use /practice again in ${Math.ceil(waitLeft / 1000)}s.`,
        flags: MessageFlags.Ephemeral,
      });
    }
    cooldowns.set(interaction.user.id, Date.now());

    const components = [categoryMenu()];
    const last = lastChoice.get(interaction.user.id);
    if (last) {
      const label = CATEGORIES.find((c) => c.value === last.cat)?.label || last.cat;
      components.push(new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setCustomId(`diff:${last.cat}:${last.diff}`)
          .setLabel(`🔁 Same as last time (${label}, ${last.diff})`)
          .setStyle(ButtonStyle.Success),
      ));
    }

    return interaction.reply({
      content: '**Step 1/3:** Which topic do you want to practice?',
      components,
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

    // Source chosen, or "Another one" clicked -> pick and show a question
    if (type === 'src' || type === 'again') {
      const q = pickQuestion(cat, diff, source);
      if (!q) {
        return interaction.update({
          content: 'Hmm, I couldn\'t find a question for that combination. Try another difficulty!',
          components: [],
        });
      }
      lastChoice.set(interaction.user.id, { cat, diff });
      return interaction.update({
        content: '',
        embeds: [questionEmbed(q, source)],
        components: [actionButtons(cat, diff, source, q)],
      });
    }

    // Send the current question card to the user's DMs
    if (type === 'dm') {
      try {
        await interaction.user.send({ embeds: interaction.message.embeds });
        return interaction.reply({ content: 'Sent to your DMs! 📩', flags: MessageFlags.Ephemeral });
      } catch {
        return interaction.reply({ content: 'Could not DM you — check that server members are allowed to DM you.', flags: MessageFlags.Ephemeral });
      }
    }

    // Post the current question card publicly in the channel
    if (type === 'share') {
      await interaction.channel.send({ embeds: interaction.message.embeds });
      return interaction.reply({ content: 'Shared in the channel! 📢', flags: MessageFlags.Ephemeral });
    }

    // Hint requested (customId: hint:<slug>:<number>)
    if (type === 'hint') {
      const slug = cat;
      const n = Number(diff);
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
  }
});

client.login(process.env.TOKEN);
