/**
 * The agent's tools: what the model may ask the server to do.
 *
 * Each tool has a declaration (name, description, JSON-schema parameters)
 * that is sent to Gemini, and a handler that runs here when the model
 * requests it. The model never runs anything itself: it can only ask, and
 * the server validates the arguments before doing anything.
 *
 * createTools() is called once per question, so source ids (S1, S2, ...)
 * are unique within one agent run and match the citations in the answer.
 */
const { evaluate } = require('./calculator');

const MAX_TOP_K = 5;

const declarations = [
  {
    name: 'search_documents',
    description:
      'Semantic search over the loaded documents. Returns the most relevant passages with ids like S1 ' +
      'that must be cited. Call it again with a different query if the first results are not relevant.',
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'What to look for, phrased as a search query.' },
        top_k: { type: 'integer', description: `How many passages to return (1-${MAX_TOP_K}). Default 3.` },
      },
      required: ['query'],
    },
  },
  {
    name: 'list_documents',
    description: 'Lists the loaded documents with their titles and number of chunks.',
    // No parameters: Gemini rejects an object schema with empty properties.
  },
  {
    name: 'calculate',
    description:
      'Evaluates an arithmetic expression exactly. Supports + - * / % ^ and parentheses. ' +
      'Use it for any arithmetic instead of computing in your head.',
    parameters: {
      type: 'object',
      properties: { expression: { type: 'string', description: 'For example (1200 + 350) * 0.18' } },
      required: ['expression'],
    },
  },
];

function createTools({ embed, store }) {
  const sources = []; // every passage returned during this run
  const seen = new Map(); // chunk id -> source id, so a passage keeps one id

  const handlers = {
    async search_documents(args) {
      const query = typeof args.query === 'string' ? args.query.trim() : '';
      if (!query) throw new Error('query is required');
      const topK = Math.min(Math.max(parseInt(args.top_k, 10) || 3, 1), MAX_TOP_K);
      if (store.size() === 0) return { results: [], note: 'No documents are loaded.' };

      const [vector] = await embed([query], 'RETRIEVAL_QUERY');
      const results = store.query(vector, topK).map((chunk) => {
        let sourceId = seen.get(chunk.id);
        if (!sourceId) {
          sourceId = `S${sources.length + 1}`;
          seen.set(chunk.id, sourceId);
          sources.push({ id: sourceId, title: chunk.title, text: chunk.text, score: chunk.score });
        }
        return { id: sourceId, document: chunk.title, score: Number(chunk.score.toFixed(3)), text: chunk.text };
      });
      return { results };
    },

    async list_documents() {
      return { documents: store.listDocuments() };
    },

    async calculate(args) {
      return { expression: args.expression, result: evaluate(args.expression) };
    },
  };

  return { declarations, handlers, sources };
}

module.exports = { createTools, declarations };
