require('dotenv').config();
const { REST, Routes, SlashCommandBuilder } = require('discord.js');

const commands = [
  new SlashCommandBuilder().setName('ping').setDescription('Check if the bot is alive'),
  new SlashCommandBuilder()
  .setName('practice')
  .setDescription('Get a personalized practice question')
  .addStringOption((o) => o.setName('topic').setDescription('Search a topic (optional — skips the menu)').setAutocomplete(true))
  .addIntegerOption((o) => o.setName('number').setDescription('LeetCode question number (skips the menu)').setMinValue(1)),
].map(c => c.toJSON());

const rest = new REST().setToken(process.env.TOKEN);
// GUILD_IDS = comma-separated server IDs (test server, real server); GUILD_ID still works for one.
const guilds = (process.env.GUILD_IDS || process.env.GUILD_ID).split(',').map((s) => s.trim()).filter(Boolean);
Promise.all(guilds.map((g) =>
  rest.put(Routes.applicationGuildCommands(process.env.CLIENT_ID, g), { body: commands })
    .then(() => console.log(`Commands registered to ${g}`))));

