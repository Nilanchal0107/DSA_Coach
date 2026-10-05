// leetcode.json + codeforces.json -> data.sql. Idempotent AND write-cheap: unchanged rows cost 0 D1 row writes
// (D1 free tier = 100k row writes/day). ponytail: tags are only added, never removed; wipe manually if upstream drops one.
const fs = require('fs');
const q = (s) => `'${String(s).replace(/'/g, "''")}'`;
const cfTier = (r) => (r <= 1000 ? 'easy' : r <= 1600 ? 'medium' : 'hard'); // same cutoffs as worker.mjs cfLevel

const out = [];
const add = (source, key, title, url, tier, acRate, rating, tags, num = 'NULL') => {
  out.push(
    `INSERT INTO problems (source,key,title,url,tier,ac_rate,rating,num) VALUES (${q(source)},${q(key)},${q(title)},${q(url)},${q(tier)},${acRate},${rating},${num})` +
      ` ON CONFLICT(source,key) DO UPDATE SET title=excluded.title,url=excluded.url,tier=excluded.tier,ac_rate=excluded.ac_rate,rating=excluded.rating,num=excluded.num` +
      ` WHERE title IS NOT excluded.title OR url IS NOT excluded.url OR tier IS NOT excluded.tier OR ac_rate IS NOT excluded.ac_rate OR rating IS NOT excluded.rating OR num IS NOT excluded.num;`,
    ...tags.map((t) => `INSERT OR IGNORE INTO problem_tags VALUES (${q(source)},${q(key)},${q(t)});`),
  );
};

const lc = JSON.parse(fs.readFileSync('leetcode.json', 'utf8'));
const cf = JSON.parse(fs.readFileSync('codeforces.json', 'utf8'));
for (const p of lc) add('lc', p.slug, p.title, `https://leetcode.com/problems/${p.slug}/`, p.tier, p.acRate, 'NULL', p.tags, Number(p.id));
for (const p of cf) add('cf', p.url.split('/problem/')[1], p.title, p.url, cfTier(p.rating), 'NULL', p.rating, p.tags);

if (fs.existsSync('hints.json')) {
  const hints = JSON.parse(fs.readFileSync('hints.json', 'utf8'));
  for (const [slug, h] of Object.entries(hints)) {
    out.push(`UPDATE problems SET hints=${q(JSON.stringify(h))} WHERE source='lc' AND key=${q(slug)} AND hints IS NOT ${q(JSON.stringify(h))};`);
  }
}

fs.writeFileSync('data.sql', out.join('\n') + '\n');
console.log(`${lc.length} lc + ${cf.length} cf -> data.sql (${out.length} statements)`);
