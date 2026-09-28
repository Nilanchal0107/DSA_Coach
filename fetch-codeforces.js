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
