// leetcode.json + codeforces.json -> data.sql (upserts; never wipes, never touches hints)
const fs = require('fs');
const q = (s) => `'${String(s).replace(/'/g, "''")}'`;
const cfTier = (r) => (r <= 1000 ? 'easy' : r <= 1600 ? 'medium' : 'hard'); // same cutoffs as worker.mjs cfLevel

const out = [];
const add = (source, key, title, url, tier, acRate, rating, tags) => {
  out.push(
    `INSERT INTO problems (source,key,title,url,tier,ac_rate,rating) VALUES (${q(source)},${q(key)},${q(title)},${q(url)},${q(tier)},${acRate},${rating})` +
      ` ON CONFLICT(source,key) DO UPDATE SET title=excluded.title,url=excluded.url,tier=excluded.tier,ac_rate=excluded.ac_rate,rating=excluded.rating;`,
    `DELETE FROM problem_tags WHERE source=${q(source)} AND key=${q(key)};`,
    ...tags.map((t) => `INSERT INTO problem_tags VALUES (${q(source)},${q(key)},${q(t)});`),
  );
};

const lc = JSON.parse(fs.readFileSync('leetcode.json', 'utf8'));
const cf = JSON.parse(fs.readFileSync('codeforces.json', 'utf8'));
for (const p of lc) add('lc', p.slug, p.title, `https://leetcode.com/problems/${p.slug}/`, p.tier, p.acRate, 'NULL', p.tags);
for (const p of cf) add('cf', p.url.split('/problem/')[1], p.title, p.url, cfTier(p.rating), 'NULL', p.rating, p.tags);

if (fs.existsSync('hints.json')) {
  const hints = JSON.parse(fs.readFileSync('hints.json', 'utf8'));
  for (const [slug, h] of Object.entries(hints)) {
    out.push(`UPDATE problems SET hints=${q(JSON.stringify(h))} WHERE source='lc' AND key=${q(slug)};`);
  }
}

fs.writeFileSync('data.sql', out.join('\n') + '\n');
console.log(`${lc.length} lc + ${cf.length} cf -> data.sql (${out.length} statements)`);
