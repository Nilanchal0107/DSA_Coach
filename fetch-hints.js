// leetcode.json -> hints.json ({ slug: [hint, ...] }); 50 questions per request via GraphQL aliases
const fs = require('fs');

const BATCH = 50;
const slugs = JSON.parse(fs.readFileSync('leetcode.json', 'utf8')).map((p) => p.slug);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function fetchBatch(batch) {
  const query = `{ ${batch.map((s, i) => `q${i}: question(titleSlug: ${JSON.stringify(s)}) { hints }`).join(' ')} }`;
  const res = await fetch('https://leetcode.com/graphql', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ query }),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return (await res.json()).data;
}

(async () => {
  const out = {};
  let failed = 0;
  for (let i = 0; i < slugs.length; i += BATCH) {
    const batch = slugs.slice(i, i + BATCH);
    let data;
    for (let attempt = 0; attempt < 2 && !data; attempt++) {
      try { data = await fetchBatch(batch); } catch (e) { await sleep(2000); }
    }
    if (!data) { failed += batch.length; continue; } // skipped slugs keep whatever hints D1 already has
    batch.forEach((s, j) => {
      out[s] = (data[`q${j}`]?.hints || []).map((h) => h.replace(/<[^>]*>/g, ''));
    });
    await sleep(500);
  }
  fs.writeFileSync('hints.json', JSON.stringify(out));
  console.log(`Hints for ${Object.keys(out).length}/${slugs.length} problems (${failed} skipped)`);
})();
