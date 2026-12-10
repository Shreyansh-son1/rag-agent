/**
 * Embedding provider.
 *
 * Two backends, chosen by EMBEDDING_PROVIDER in .env:
 *
 *   "gemini" (default) — Google's embedding API. Free tier, no credit card.
 *   "local"            — runs all-MiniLM-L6-v2 on your own machine via
 *                        transformers.js. No API key, no quota, works offline
 *                        after the first run. Requires:
 *                          npm install @xenova/transformers
 *
 * The local option exists because Gemini's embedding free-tier quota is
 * inconsistent across projects — if you get a quota error on embeddings,
 * flip to local and you're unblocked without paying anything.
 */

const PROVIDER = process.env.EMBEDDING_PROVIDER || 'gemini';

// ---------- Gemini backend ----------

// taskType: RETRIEVAL_DOCUMENT for chunks being stored,
// RETRIEVAL_QUERY for questions. Gemini tunes the vector for each side.
async function embedWithGemini(texts, taskType) {
  const key = process.env.GEMINI_API_KEY;
  if (!key) {
    throw Object.assign(new Error('GEMINI_API_KEY is not set in .env'), { status: 500, expose: true });
  }

  const embeddings = [];

  // gemini-embedding-001 takes one input per request, so we loop.
  // A small delay keeps us under the free-tier rate limit.
  for (const text of texts) {
    const res = await fetch(
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-embedding-001:embedContent',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
        body: JSON.stringify({
          model: 'models/gemini-embedding-001',
          content: { parts: [{ text }] },
          taskType,
          outputDimensionality: 768,
        }),
      }
    );

    if (!res.ok) {
      const body = await res.text();
      if (res.status === 429 || body.includes('RESOURCE_EXHAUSTED')) {
        throw Object.assign(
          new Error(
            'Gemini embedding quota exhausted. Switch to local embeddings: ' +
              'run `npm install @xenova/transformers` and set EMBEDDING_PROVIDER=local in .env'
          ),
          { status: 429, expose: true }
        );
      }
      throw new Error(`Gemini embedding failed: ${res.status} ${body}`);
    }

    const data = await res.json();
    embeddings.push(data.embedding.values);
    await new Promise((r) => setTimeout(r, 120));
  }

  return embeddings;
}

// ---------- Local backend ----------

let extractorPromise = null;

async function embedLocally(texts) {
  let transformers;
  try {
    transformers = await import('@xenova/transformers');
  } catch {
    throw new Error(
      'Local embeddings need transformers.js. Run: npm install @xenova/transformers'
    );
  }

  if (!extractorPromise) {
    // Downloads ~25MB of model weights on first run, then caches to disk.
    extractorPromise = transformers.pipeline(
      'feature-extraction',
      'Xenova/all-MiniLM-L6-v2'
    );
  }
  const extractor = await extractorPromise;

  const out = [];
  for (const text of texts) {
    // Mean pooling + normalization turns token vectors into one sentence vector.
    const result = await extractor(text, { pooling: 'mean', normalize: true });
    out.push(Array.from(result.data));
  }
  return out;
}

// ---------- Dispatch ----------

async function embedTexts(texts, taskType = 'RETRIEVAL_DOCUMENT') {
  if (PROVIDER === 'local') return embedLocally(texts);
  return embedWithGemini(texts, taskType);
}

module.exports = { embedTexts, PROVIDER };
