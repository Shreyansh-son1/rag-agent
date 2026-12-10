/**
 * Splits text into overlapping chunks so retrieval can find relevant
 * context without pulling the whole document into the prompt.
 *
 * chunkSize / overlap are in characters (simple + fast). A production
 * system would chunk by tokens and respect sentence/paragraph boundaries.
 */
function chunkText(text, chunkSize = 800, overlap = 150) {
  const clean = text.replace(/\s+/g, ' ').trim();
  const chunks = [];

  let start = 0;
  while (start < clean.length) {
    const end = Math.min(start + chunkSize, clean.length);
    chunks.push(clean.slice(start, end));
    if (end === clean.length) break;
    start = end - overlap; // step back so context isn't lost at boundaries
  }

  return chunks;
}

module.exports = { chunkText };
