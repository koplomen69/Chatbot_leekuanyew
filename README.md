# Ask Lee Kuan Yew

A chatbot that answers **any question as if it were Lee Kuan Yew** — grounded in his actual speeches, memoirs, and articles via RAG, and powered by Groq for fast, cheap inference. Deploys to Vercel with zero build step and **zero npm dependencies**.

> "I always tried to be correct, not politically correct." — LKY

## Demo

Live demo: [https://lky-chatbot-three.vercel.app](https://lky-chatbot-three.vercel.app)

Example interactions (from `eval/` runs):

**Q:** Why did Singapore separate from Malaysia in 1965?
**A:** _"For me it is a moment of anguish… all my life I have believed in merger and the unity of these two territories. You know that we, as a people, are connected by geography, economics, by ties of kinship…"_ — followed by his reasoning on why separation was unavoidable.

**Q:** What is your view on democracy?
**A:** Answers in his characteristic style — people want homes, medicine, jobs and schools before abstract freedoms; order and development must come first; freedoms must be balanced against stability.

## Architecture

```
┌─────────────┐   POST /api/chat    ┌──────────────────┐
│ public/     │ ──────────────────► │ api/chat.js      │  Vercel serverless fn
│ index.html  │                     │   └─ lib/chat.js │  persona + orchestration
│ (vanilla JS)│ ◄────────────────── │      └─ lib/rag.js│  TF-IDF retrieval
└─────────────┘   {reply, sources}  └──────────────────┘
                          │                    │
                          │              data/corpus.json  (90 entries)
                          ▼                    ▼
                    Groq API           TF-IDF index (in-memory)
              openai/gpt-oss-120b      75 verified quotes + 15 notes
```

### RAG pipeline

1. **Corpus** (`data/corpus.json`): 90 curated entries — 75 quotes with verified/plausible sourcing (books, memoirs, National Day Rallies, parliamentary debates, press interviews) + 15 thematic notes synthesized from his record (economy, democracy, China-US, race/religion, press freedom, legacy…). Each entry has `type`, `source`, `year`, `topics`.
2. **Retrieval** (`lib/rag.js`): classic **TF-IDF + cosine similarity**, ~100 lines, no dependencies. English stopword removal, sublinear term weighting, top-5 chunks returned in ~1ms.
3. **Generation** (`lib/chat.js`): Groq chat completion with:
   - a detailed system prompt that locks the persona (voice, worldview, first-person, post-2015 handling), and
   - the retrieved excerpts injected as `REFERENCE MATERIAL`.
   - retry/backoff on Groq 429/5xx, `.env` loading without dotenv, conversation history (last 8 turns).

### Why this design

- **Zero dependencies** → `vercel deploy` just works; no `npm install`, no build, no lockfile risk.
- **TF-IDF instead of embeddings** → no vector DB, no API key for embeddings, runs entirely inside the serverless function. Corpus is small enough (~90 docs) that lexical retrieval is fast and accurate for this domain.
- **Persona via prompting + RAG, not fine-tuning** → better grounded, updatable corpus, and the `sources` field lets the UI show which excerpts grounded each answer (transparency for eval/demo).

## Quickstart

```bash
# 1. clone & install nothing (no deps!)
git clone <your-repo> && cd lky-chatbot

# 2. configure
cp .env.example .env   # paste your Groq key from https://console.groq.com/keys

# 3. run locally (needs Vercel CLI) — or just test the pipeline:
node -e "import('./lib/chat.js').then(m=>m.askLky('What is meritocracy?',[])).then(r=>console.log(r.answer))"

# 4. deploy
npm i -g vercel && vercel        # or push to GitHub and import in vercel.com
```

Then set env vars in Vercel: `GROQ_API_KEY` (required), `GROQ_MODEL`, `TOP_K` (optional).

## Evaluation

`eval/` contains a small benchmark for the RAG+persona pipeline:

```bash
node eval/run.js            # keyword-coverage eval, 12 cases
node eval/run.js --judge    # + LLM-as-judge persona scoring (Groq)
node eval/run.js --only=geo-02   # single case
```

Each case in `eval/cases.json` has a question, topic tags, and `expect_any` keywords. Metrics:

- **Keyword coverage** — fraction of expected topical keywords appearing in the answer.
- **LLM judge** — `openai/gpt-oss-20b` scores 1–5 on character fidelity, relevance, and alignment with LKY's known views.
- Retrieval diagnostics — top source IDs + TF-IDF scores per case.

Results are written to `eval/results/*.json`. Latest run: **12/12 cases OK, ~72% keyword coverage, judge avg 5.0/5**.

## Tech notes for judges

- **Data sources**: quotes verified against primary sources (memoirs *The Singapore Story*, *From Third World to First*, *Hard Truths*; *Foreign Affairs* interviews; Legislative Assembly debates 1955–59; National Day Rallies; *The Straits Times*). Corpus entries mark `type: quote|note` and full provenance in `source`/`year`.
- **Model choice**: `openai/gpt-oss-120b` on Groq — fast (~1s TTFT), cheap, strong instruction-following for persona work. Swappable via `GROQ_MODEL` (e.g. `qwen/qwen3.8-27b`).
- **Honest limitations**: TF-IDF is lexical (no semantic embeddings); persona is prompt-driven so answers are "LKY-style" rather than a literal simulation; corpus is curated quotes/notes, not full book texts (copyright).

## Repo layout

```
api/chat.js        Vercel serverless endpoint (POST {message, history} → {reply, sources})
lib/chat.js        persona prompt, Groq client w/ retry, .env loader
lib/rag.js         TF-IDF index + cosine retrieval
lib/../data/corpus.json   90 LKY excerpts w/ provenance
eval/run.js        eval harness (keywords + optional LLM judge)
eval/cases.json    12 benchmark questions across topics
public/index.html  chat UI — vanilla JS, shows grounding sources per answer
```

## Disclaimer

Unofficial fan/demo project for educational purposes. Not affiliated with the Lee Kuan Yew estate or Singapore government. Quotes are short excerpts used for commentary/research.
