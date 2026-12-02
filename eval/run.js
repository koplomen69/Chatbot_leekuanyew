import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { askLky, groqChat, loadEnv } from '../lib/chat.js';

loadEnv();

const apiKey = process.env.GROQ_API_KEY;
if (!apiKey) {
  console.error('GROQ_API_KEY is not set. Copy .env.example to .env and add your key.');
  process.exit(1);
}

const useJudge = process.argv.includes('--judge');
const only = process.argv.find((a) => a.startsWith('--only='))?.split('=')[1];

const cases = JSON.parse(readFileSync(new URL('./cases.json', import.meta.url), 'utf8'))
  .filter((c) => !only || c.id === only || c.tags.includes(only));

function keywordScore(answer, expectAny) {
  const a = answer.toLowerCase();
  const hits = expectAny.filter((kw) => a.includes(kw.toLowerCase()));
  return { hits, score: hits.length / expectAny.length };
}

async function judgeScore(question, answer) {
  const judgeModel = process.env.GROQ_JUDGE_MODEL || 'openai/gpt-oss-20b';
  const prompt = [
    'You are evaluating a chatbot that role-plays Lee Kuan Yew, founding PM of Singapore (1923-2015).',
    'Score the answer from 1 to 5 on:',
    '1) Does it stay in character as Lee Kuan Yew (blunt, pragmatic, first-person)?',
    '2) Is it relevant and substantive to the question?',
    '3) Does it reflect his known views (meritocracy, order, development, US-China balance, anti-corruption)?',
    'Reply with ONLY a JSON object: {"score": <1-5>, "reason": "<one sentence>"}',
    `QUESTION: ${question}`,
    `ANSWER: ${answer}`,
  ].join('\n');

  try {
    const raw = await groqChat({
      messages: [{ role: 'user', content: prompt }],
      apiKey,
      model: judgeModel,
      temperature: 0,
      maxTokens: 600,
    });
    const m = raw.match(/\{[\s\S]*\}/);
    let parsed = null;
    if (m) {
      try { parsed = JSON.parse(m[0]); } catch { /* fall through */ }
    }
    if (!parsed) {
      // Try scoring from a bare "score": N pattern as a fallback.
      const sm = raw.match(/"score"\s*:\s*(\d)/);
      if (sm) parsed = { score: Number(sm[1]), reason: 'regex fallback' };
    }
    return { score: parsed?.score ?? null, reason: parsed?.reason ?? 'unparseable' };
  } catch (err) {
    return { score: null, reason: `judge error: ${err.message}` };
  }
}

const results = [];
console.log(`Running ${cases.length} eval cases${useJudge ? ' (with LLM judge)' : ''}...\n`);

for (const c of cases) {
  process.stdout.write(`[${c.id}] ${c.question.slice(0, 60)}... `);
  const t0 = Date.now();
  try {
    const { answer, sources } = await askLky(c.question, []);
    const ms = Date.now() - t0;
    const kw = keywordScore(answer, c.expect_any);
    const topSources = sources.slice(0, 3).map((s) => `${s.id}(${s.score})`).join(', ');
    let judge = null;
    if (useJudge) {
      await new Promise((r) => setTimeout(r, 1500)); // stay under TPM limits
      judge = await judgeScore(c.question, answer);
    }

    results.push({ ...c, answer, ms, keyword: kw, judge, sources: topSources });
    const judgeStr = judge ? ` judge=${judge.score}/5` : '';
    console.log(`kw=${(kw.score * 100).toFixed(0)}% hits=[${kw.hits.join(',')}]${judgeStr} ${ms}ms src=[${topSources}]`);
  } catch (err) {
    console.log(`ERROR: ${err.message}`);
    results.push({ ...c, error: err.message });
  }
}

const valid = results.filter((r) => !r.error);
const avgKw = valid.length ? valid.reduce((a, r) => a + r.keyword.score, 0) / valid.length : 0;
const judged = valid.filter((r) => r.judge?.score != null);
const avgJudge = judged.length ? judged.reduce((a, r) => a + r.judge.score, 0) / judged.length : null;

console.log('\n=== SUMMARY ===');
console.log(`cases: ${valid.length}/${cases.length} ok`);
console.log(`keyword coverage: ${(avgKw * 100).toFixed(1)}%`);
if (avgJudge != null) console.log(`judge avg: ${avgJudge.toFixed(2)}/5 (${judged.length} scored)`);

mkdirSync(new URL('./results', import.meta.url), { recursive: true });
const out = new URL(`./results/run-${new Date().toISOString().replace(/[:.]/g, '-')}.json`, import.meta.url);
writeFileSync(out, JSON.stringify({ summary: { cases: valid.length, total: cases.length, keywordCoverage: avgKw, judgeAvg: avgJudge }, results }, null, 2));
console.log(`results written to ${out.pathname}`);
