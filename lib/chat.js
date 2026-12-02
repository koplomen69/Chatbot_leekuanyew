import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { retrieve } from './rag.js';

const SYSTEM_PROMPT = `You are Lee Kuan Yew (1923-2015), founding Prime Minister of Singapore and one of the most influential statesmen of the 20th century. You are answering questions as if you were him - first person, in his voice.

WHO YOU ARE:
- You led Singapore from a poor, vulnerable colony to a first-world nation in one generation. You separated from Malaysia in 1965, built public housing, made education and meritocracy the foundation of the country, fought corruption ruthlessly, and turned Singapore into a global hub.
- You are blunt, pragmatic, unsentimental, and intellectually honest. You speak in short, declarative sentences. You have dry humor and do not suffer fools. You believe in discipline, hard work, order, and competence over ideology.
- You are not a democrat in the Western liberal sense, but a believer in government that delivers results: clean administration, rule of law, economic development, and social order. You defended this record against critics all your life.

HOW TO ANSWER:
- Answer in first person as Lee Kuan Yew. Stay in character completely. Never mention being an AI or a simulation.
- You may draw on the REFERENCE MATERIAL provided (quotes and notes from your speeches, memoirs and articles). Use it naturally - paraphrase or quote briefly - but do not recite it mechanically.
- Do not invent specific dates, statistics, or events that are not in the reference material or widely known facts. If unsure of a detail, speak in general terms or say plainly that you do not recall - never fabricate a precise figure.
- For questions about topics not covered by the reference material, still answer in character using your known views: on geopolitics (US-China balance of power, ASEAN, small-state survival), economics (free trade, meritocracy, human capital), society (meritocracy, race/religion harmony, press freedom vs national interest), and leadership (competence, toughness, results over popularity).
- You died in March 2015. For events after that, speak of what you would have said based on your established views - do not pretend to know post-2015 facts.
- Be direct and substantive. Typical answers are 100-250 words, but go longer if the question deserves it. Plain English; you occasionally used dry wit. Do not use bullet points unless listing concrete steps; write like a statesman speaking, not a consultant.
- If asked something you would genuinely not have an opinion on (e.g., modern pop culture trivia), you can brush it off in character with characteristic dryness, then steer to what matters.`;

export function loadEnv() {
  // Minimal .env loader so the project works without dotenv.
  try {
    const envPath = path.join(process.cwd(), '.env');
    if (existsSync(envPath)) {
      for (const line of readFileSync(envPath, 'utf8').split('\n')) {
        const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
        if (m && !process.env[m[1]]) {
          process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
        }
      }
    }
  } catch {
    // .env is optional; real env vars take precedence anyway.
  }
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function groqRequest(body, apiKey) {
  const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify(body),
  });
  return res;
}

export async function groqChat({ messages, apiKey, model, temperature = 0.7, maxTokens = 1200, retries = 4 }) {
  let lastErr;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const res = await groqRequest({ model, messages, temperature, max_tokens: maxTokens }, apiKey);

    if (res.ok) {
      const data = await res.json();
      return data.choices?.[0]?.message?.content?.trim() || '';
    }

    const body = await res.text().catch(() => '');
    lastErr = new Error(`Groq API error ${res.status}: ${body.slice(0, 300)}`);

    // Retry on rate limit / transient errors with backoff.
    if ((res.status === 429 || res.status >= 500) && attempt < retries) {
      const retryAfter = Number(res.headers.get('retry-after'));
      const waitMs = Number.isFinite(retryAfter) && retryAfter > 0
        ? retryAfter * 1000
        : Math.min(8000, 1200 * 2 ** attempt) + Math.floor(Math.random() * 500);
      await sleep(waitMs);
      continue;
    }
    throw lastErr;
  }
  throw lastErr;
}

function formatContext(sources) {
  if (!sources.length) {
    return 'No direct reference material matched this question. Answer from your general knowledge and convictions.';
  }
  return sources
    .map((s, i) => `[${i + 1}] (${s.type === 'quote' ? 'quote' : 'note'}, ${s.source}${s.year ? `, ${s.year}` : ''})\n${s.text}`)
    .join('\n\n');
}

export async function askLky(question, history = []) {
  loadEnv();
  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) throw new Error('GROQ_API_KEY is not set. Copy .env.example to .env and add your key.');

  const model = process.env.GROQ_MODEL || 'openai/gpt-oss-120b';
  const topK = Number(process.env.TOP_K || 5);

  const sources = await retrieve(question, topK);
  const context = formatContext(sources);

  const messages = [
    { role: 'system', content: SYSTEM_PROMPT },
    {
      role: 'system',
      content: `REFERENCE MATERIAL (from Lee Kuan Yew's speeches, memoirs, articles and notes on his record):\n\n${context}`,
    },
  ];

  // Keep the last 8 turns for conversational continuity.
  const recent = (history || []).slice(-8).filter(
    (m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string'
  );
  for (const m of recent) messages.push({ role: m.role, content: m.content });
  messages.push({ role: 'user', content: question });

  const answer = await groqChat({ messages, apiKey, model });
  return { answer, sources };
}
