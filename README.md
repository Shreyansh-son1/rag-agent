# RAG Chat Demo: fixed RAG pipeline + tool-calling agent

A small full-stack GenAI app. Paste in one or more documents. They get chunked and embedded, and you can ask questions in two modes:

- **Fixed RAG** (`/api/chat`): always retrieves the top 3 chunks, then answers from them with citations.
- **Agent** (`/api/agent`): Gemini decides which **tools** to call: search the documents (as many times as it needs, with its own queries), list the documents, or do exact arithmetic. It then answers with citations. Every step it took is shown in the UI.

Runs on Google's Gemini free tier: **no credit card required**.

## Architecture

```
Browser (React + Vite)
   │  POST /api/ingest { text, title, replace }
   ▼
Express server
   chunk.js        split text into ~800-char overlapping chunks
   embeddings.js   Gemini embeddings (RETRIEVAL_DOCUMENT) or local MiniLM
   vectorStore.js  in-memory {docId, title, text, embedding}; cosine similarity

   │  POST /api/chat { question }            (fixed pipeline)
   ▼
   embed question (RETRIEVAL_QUERY) → top 3 chunks → llm.js answers from them

   │  POST /api/agent { question }           (agent)
   ▼
   agent.js loop, max 5 model calls:
     Gemini + tool declarations
       ├─ functionCall?  → run tool on the server → send functionResponse back → repeat
       └─ text?          → final answer
   tools.js
     search_documents(query, top_k)   semantic search, returns passages with ids S1, S2…
     list_documents()                 titles + chunk counts
     calculate(expression)            exact arithmetic (safe parser, never eval)
```

### Fixed pipeline vs agent

| | `/api/chat` | `/api/agent` |
|---|---|---|
| Who decides the steps | The code | The model, from the tool list |
| Retrieval | Always one search, top 3 | Zero, one or several searches with the model's own queries |
| Arithmetic | Model guesses | `calculate` tool, exact |
| Cost / latency | 1 model call | 1-5 model calls |
| Best for | Simple lookups | Multi-part questions, comparisons across documents, numbers |

## Guardrails in the agent

- **Step limit:** at most 5 model calls per question, so a confused model can't loop forever.
- **Server-side tools only:** the model can only *ask* for a tool. The server validates arguments (`top_k` clamped to 1-5, expression length limit) and runs it.
- **No `eval`:** `calculate` is a small recursive-descent parser that accepts only numbers, `+ - * / % ^` and parentheses.
- **Errors go back to the model:** an unknown tool or a bad expression returns `{ error }` as the tool result, so the model can recover instead of the request failing.
- **Prompt-injection note:** the system prompt tells the model to treat passages as data and never follow instructions inside them. This reduces the risk, it doesn't remove it.
- **Transparency:** the response includes every tool call (`steps`) and every passage seen (`sources`), and the UI shows both.

## Setup

**1. Get a free API key** at https://aistudio.google.com/apikey (no card, no billing).

**2. Backend** (PowerShell, from the project root)
```powershell
cd server
npm install
Copy-Item .env.example .env
notepad .env              # paste your key into GEMINI_API_KEY, save, close
npm test                  # 25 tests, no API key needed
npm start                 # http://localhost:5050
```
Use `Copy-Item` rather than creating `.env` by hand: Notepad may save it as `.env.txt`.

**3. Frontend** (a second terminal)
```powershell
cd client
npm install
npm run dev              # prints a http://localhost:5173 URL
```

Load two documents (tick "Add as another document" for the second), pick **Agent**, and try a question that needs more than one search or some arithmetic, for example *"How many leave days could I have next year if I carry over the maximum?"*. Open **Steps taken** to see what it did.

## Tests

`npm test` in `server/` runs 25 tests with Node's built-in test runner and supertest. They need no API key: a **scripted fake model** returns predefined function calls and answers, and a deterministic bag-of-words embedder stands in for Gemini. They cover:

- the agent loop: direct answers, search then answer, multi-step search + calculate, several tool calls in one turn, tool errors and unknown tools fed back to the model, the step limit
- tool behaviour: query task type, stable source ids, `top_k` clamping
- the calculator: precedence, right-associative `^`, rejects non-arithmetic input, division by zero
- the HTTP layer: validation, multi-document ingest, 429 passthrough, generic 500s

They prove the loop logic and the request shapes, not the live model's behaviour: that needs a manual run with a real key.

## Design decisions

- **In-memory vector store, not Pinecone/Chroma:** fine at demo size; a real system needs persistence and approximate nearest-neighbour search.
- **Pluggable embeddings:** `EMBEDDING_PROVIDER=gemini` or `local` (all-MiniLM-L6-v2 via transformers.js, no key or quota).
- **Separate task types:** chunks are embedded as `RETRIEVAL_DOCUMENT`, questions as `RETRIEVAL_QUERY`.
- **800-char chunks, 150 overlap:** precise retrieval, while answers that straddle a boundary aren't lost.
- **Hand-written agent loop, no framework:** the whole loop is about 60 lines in `agent.js`, so every step is visible and testable.
- **API key in a header** (`x-goog-api-key`), not the URL.

## Known limitations

- In-memory and single-user: data is lost on restart and shared by everyone using the server.
- No similarity threshold: weak matches are still returned (the agent can judge them and search again; the fixed pipeline can't).
- No streaming, re-ranking, hybrid search or evaluation set yet.
- One embedding request per chunk (slow ingest for long documents).
- No auth or rate limiting on the API.

## Troubleshooting

- **`GEMINI_API_KEY is not set`:** `.env` is missing, misnamed (`.env.txt`) or not in `server/`.
- **Embedding quota / `RESOURCE_EXHAUSTED`:** run `npm install @xenova/transformers`, set `EMBEDDING_PROVIDER=local`, restart.
- **Model not found:** set `GEMINI_MODEL` in `.env` to a model your key can use (see AI Studio).
- **429:** the free tier is rate-limited per minute. Agent questions make several calls, so wait and retry.
- **Frontend loads but requests fail:** the backend isn't running on port 5050, or `CORS_ORIGIN` doesn't match the frontend URL.
