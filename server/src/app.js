/**
 * Express app factory. Dependencies (embedding + model calls) are injected so
 * tests can run the whole HTTP flow without network calls or an API key.
 */
const express = require('express');
const cors = require('cors');

const { chunkText } = require('./chunk');
const { embedTexts } = require('./embeddings');
const defaultStore = require('./vectorStore');
const { answerWithContext } = require('./llm');
const { generateContent } = require('./gemini');
const { createTools } = require('./tools');
const { runAgent } = require('./agent');

const MAX_QUESTION_LENGTH = 2000;

function createApp({
  embed = embedTexts,
  generate = generateContent,
  store = defaultStore,
  corsOrigin,
  logError = console.error,
} = {}) {
  const app = express();
  app.use(cors(corsOrigin ? { origin: corsOrigin } : undefined));
  app.use(express.json({ limit: '2mb' }));

  function readQuestion(req, res) {
    const question = typeof req.body?.question === 'string' ? req.body.question.trim() : '';
    if (!question) { res.status(400).json({ error: 'question is required' }); return null; }
    if (question.length > MAX_QUESTION_LENGTH) {
      res.status(400).json({ error: `question longer than ${MAX_QUESTION_LENGTH} characters` });
      return null;
    }
    if (store.size() === 0) { res.status(400).json({ error: 'No document ingested yet' }); return null; }
    return question;
  }

  // Ingest a document: chunk it, embed each chunk, store the vectors.
  // replace=true (default) keeps the old one-document behaviour; send
  // replace=false to add a second document for the agent to choose between.
  app.post('/api/ingest', async (req, res, next) => {
    try {
      const { text, title, replace = true } = req.body || {};
      if (typeof text !== 'string' || !text.trim()) {
        return res.status(400).json({ error: 'text is required' });
      }
      if (replace) store.clear();
      const chunks = chunkText(text);
      const embeddings = await embed(chunks, 'RETRIEVAL_DOCUMENT');
      const doc = store.addDocument(title, chunks, embeddings);
      res.json({ ...doc, chunksStored: store.size(), documents: store.listDocuments().length });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/documents', (req, res) => res.json({ documents: store.listDocuments() }));

  // Fixed RAG pipeline: always retrieve the top 3 chunks, then answer.
  app.post('/api/chat', async (req, res, next) => {
    try {
      const question = readQuestion(req, res);
      if (!question) return;
      const [questionEmbedding] = await embed([question], 'RETRIEVAL_QUERY');
      const topChunks = store.query(questionEmbedding, 3);
      const answer = await answerWithContext(question, topChunks, generate);
      res.json({ answer, sources: topChunks.map((c) => ({ title: c.title, text: c.text, score: c.score })) });
    } catch (err) {
      next(err);
    }
  });

  // Agent: the model chooses which tools to call, and how many times.
  app.post('/api/agent', async (req, res, next) => {
    try {
      const question = readQuestion(req, res);
      if (!question) return;
      const tools = createTools({ embed, store });
      const result = await runAgent({ question, generate, tools });
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/health', (req, res) => res.json({ ok: true }));

  // One error handler: upstream rate limits stay 429, other model errors 502,
  // anything else 500 with a generic message (details go to the server log).
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    logError(err);
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'invalid JSON body' });
    if (err.type === 'entity.too.large') return res.status(413).json({ error: 'request body too large' });
    if (err.status === 429 || err.status === 502) return res.status(err.status).json({ error: err.message });
    if (err.expose) return res.status(err.status || 500).json({ error: err.message }); // e.g. missing API key
    res.status(500).json({ error: 'internal error' });
  });

  return app;
}

module.exports = { createApp };
