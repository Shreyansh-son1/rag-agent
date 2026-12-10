/**
 * Thin wrapper around Gemini's generateContent REST endpoint.
 *
 * Used by both the fixed RAG pipeline (llm.js) and the agent (agent.js).
 * The API key goes in the x-goog-api-key header, not the URL, so it doesn't
 * end up in logs or proxies.
 */
const MODEL = process.env.GEMINI_MODEL || 'gemini-3.6-flash';
const BASE = 'https://generativelanguage.googleapis.com/v1beta/models';

async function generateContent(body) {
  const key = process.env.GEMINI_API_KEY;
  if (!key) {
    throw Object.assign(new Error('GEMINI_API_KEY is not set in .env'), { status: 500, expose: true });
  }

  const res = await fetch(`${BASE}/${MODEL}:generateContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const text = await res.text();
    const err = new Error(
      res.status === 429
        ? 'Gemini rate limit hit (free tier). Wait a moment and retry.'
        : `Gemini request failed: ${res.status} ${text.slice(0, 300)}`
    );
    err.status = res.status === 429 ? 429 : 502;
    throw err;
  }
  return res.json();
}

module.exports = { generateContent, MODEL };
