import { readFile } from 'node:fs/promises';

const STOPWORDS = new Set([
  'a', 'an', 'and', 'are', 'as', 'at', 'be', 'but', 'by', 'for', 'if', 'in',
  'into', 'is', 'it', 'its', 'of', 'on', 'or', 'that', 'the', 'their',
  'then', 'there', 'these', 'they', 'this', 'to', 'was', 'we', 'were',
  'what', 'when', 'where', 'which', 'who', 'will', 'with', 'would', 'you',
  'your', 'i', 'me', 'my', 'he', 'she', 'his', 'her', 'not', 'no', 'do',
  'does', 'did', 'have', 'has', 'had', 'can', 'could', 'should', 'from',
  'about', 'than', 'so', 'such', 'been', 'being', 'also', 'more', 'most',
  'other', 'some', 'any', 'all', 'each', 'every', 'both', 'few', 'many',
  'much', 'very', 'just', 'only', 'over', 'under', 'again', 'once', 'here',
  'there', 'out', 'up', 'down', 'off', 'too', 'own', 'same', 'how', 'why',
  'because', 'while', 'during', 'before', 'after', 'between', 'through',
]);

function tokenize(text) {
  return (text.toLowerCase().match(/[a-z0-9']+/g) || [])
    .map((t) => t.replace(/^'+|'+$/g, ''))
    .filter((t) => t.length > 1 && !STOPWORDS.has(t));
}

let indexPromise = null;
let idf = new Map();

async function buildIndex() {
  const url = new URL('../data/corpus.json', import.meta.url);
  const corpus = JSON.parse(await readFile(url, 'utf8'));

  const docs = corpus.map((d) => {
    const tf = new Map();
    for (const tok of tokenize(`${d.text} ${d.topics.join(' ')} ${d.source}`)) {
      tf.set(tok, (tf.get(tok) || 0) + 1);
    }
    return { ...d, tf, length: [...tf.values()].reduce((a, b) => a + b, 0) };
  });

  const df = new Map();
  for (const doc of docs) {
    for (const term of doc.tf.keys()) {
      df.set(term, (df.get(term) || 0) + 1);
    }
  }
  const N = docs.length;

  idf = new Map();
  for (const [term, freq] of df) {
    idf.set(term, Math.log((N + 1) / (freq + 0.5)) + 1);
  }
  for (const doc of docs) {
    const vec = new Map();
    let norm = 0;
    for (const [term, freq] of doc.tf) {
      const w = (freq / doc.length) * (idf.get(term) || 0);
      vec.set(term, w);
      norm += w * w;
    }
    doc.vec = vec;
    doc.norm = Math.sqrt(norm) || 1;
  }

  return docs;
}

export async function retrieve(query, k = 5, minScore = 0.01) {
  if (!indexPromise) indexPromise = buildIndex();
  const docs = await indexPromise;

  const qTf = new Map();
  for (const tok of tokenize(query)) {
    qTf.set(tok, (qTf.get(tok) || 0) + 1);
  }
  const qLen = [...qTf.values()].reduce((a, b) => a + b, 0) || 1;

  const qVec = new Map();
  let qNormSq = 0;
  for (const [term, freq] of qTf) {
    const w = (freq / qLen) * (idf.get(term) || 0);
    qVec.set(term, w);
    qNormSq += w * w;
  }
  const qNorm = Math.sqrt(qNormSq) || 1;

  const scored = [];
  for (const doc of docs) {
    let dot = 0;
    for (const [term, qw] of qVec) {
      dot += qw * (doc.vec.get(term) || 0);
    }
    const score = dot / (qNorm * doc.norm);
    if (score >= minScore) scored.push({ doc, score });
  }

  return scored
    .sort((a, b) => b.score - a.score)
    .slice(0, k)
    .map(({ doc, score }) => ({
      id: doc.id,
      type: doc.type,
      text: doc.text,
      source: doc.source,
      year: doc.year,
      topics: doc.topics,
      score: Number(score.toFixed(4)),
    }));
}

export async function getCorpusSize() {
  if (!indexPromise) indexPromise = buildIndex();
  return (await indexPromise).length;
}
