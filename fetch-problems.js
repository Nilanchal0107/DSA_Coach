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
// percentages, since LeetCode's acRate distribution skews low (see guide Phase 3C).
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
