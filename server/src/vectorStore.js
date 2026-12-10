/**
 * Minimal in-memory vector store, now holding several documents.
 *
 * In production you'd use Pinecone / ChromaDB / pgvector so the index
 * persists and scales past what fits in RAM. For demo-sized documents,
 * a plain array + cosine similarity is faster to build and easier to explain.
 */

let store = []; // [{ id, docId, title, text, embedding }]
let docs = []; // [{ docId, title, chunks }]
let nextDocId = 1;

function cosineSimilarity(a, b) {
  let dot = 0, normA = 0, normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom === 0 ? 0 : dot / denom; // guard: a zero vector would give NaN
}

function addDocument(title, chunks, embeddings) {
  const docId = nextDocId++;
  const cleanTitle = (title || '').trim() || `Document ${docId}`;
  chunks.forEach((text, i) => {
    store.push({ id: store.length, docId, title: cleanTitle, text, embedding: embeddings[i] });
  });
  docs.push({ docId, title: cleanTitle, chunks: chunks.length });
  return { docId, title: cleanTitle, chunks: chunks.length };
}

function query(queryEmbedding, topK = 3) {
  return store
    .map((doc) => ({ ...doc, score: cosineSimilarity(queryEmbedding, doc.embedding) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, topK);
}

function listDocuments() {
  return docs.map((d) => ({ ...d }));
}

function clear() {
  store = [];
  docs = [];
  nextDocId = 1;
}

function size() {
  return store.length;
}

module.exports = { addDocument, query, listDocuments, clear, size, cosineSimilarity };
