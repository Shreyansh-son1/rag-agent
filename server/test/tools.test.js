const test = require('node:test');
const assert = require('node:assert/strict');
const store = require('../src/vectorStore');
const { createTools, declarations } = require('../src/tools');
const { fakeEmbed } = require('./helpers');

async function load(embed) {
  store.clear();
  const leave = ['Employees get 24 days of paid leave per year.', 'Unused leave can carry over up to 5 days.'];
  const travel = ['Flights over 6 hours may be booked in premium economy.'];
  store.addDocument('HR policy', leave, await embed(leave, 'RETRIEVAL_DOCUMENT'));
  store.addDocument('Travel policy', travel, await embed(travel, 'RETRIEVAL_DOCUMENT'));
}

test('cosine similarity returns 0 for a zero vector instead of NaN', () => {
  assert.equal(store.cosineSimilarity([0, 0], [1, 1]), 0);
});

test('declarations name exactly the three tools', () => {
  assert.deepEqual(declarations.map((d) => d.name), ['search_documents', 'list_documents', 'calculate']);
});

test('search embeds with RETRIEVAL_QUERY and returns cited, ranked passages', async () => {
  const embedCalls = [];
  const embed = fakeEmbed(embedCalls);
  await load(embed);
  const tools = createTools({ embed, store });

  const out = await tools.handlers.search_documents({ query: 'paid leave days', top_k: 2 });
  assert.equal(embedCalls.at(-1).taskType, 'RETRIEVAL_QUERY');
  assert.equal(out.results.length, 2);
  assert.deepEqual(out.results.map((r) => r.id), ['S1', 'S2']);
  assert.equal(out.results[0].document, 'HR policy');
  assert.match(out.results[0].text, /24 days/);
});

test('a passage keeps the same id across searches in one run', async () => {
  const embed = fakeEmbed();
  await load(embed);
  const tools = createTools({ embed, store });
  await tools.handlers.search_documents({ query: 'paid leave', top_k: 1 });
  const again = await tools.handlers.search_documents({ query: 'paid leave per year', top_k: 1 });
  assert.equal(again.results[0].id, 'S1');
  assert.equal(tools.sources.length, 1);
});

test('top_k is clamped to 1..5 and an empty query is rejected', async () => {
  const embed = fakeEmbed();
  await load(embed);
  const tools = createTools({ embed, store });
  const many = await tools.handlers.search_documents({ query: 'leave', top_k: 50 });
  assert.equal(many.results.length, 3); // only 3 chunks exist
  const none = await tools.handlers.search_documents({ query: 'leave', top_k: 0 });
  assert.equal(none.results.length, 3); // 0 is invalid, falls back to the default of 3
  await assert.rejects(tools.handlers.search_documents({ query: '  ' }), /query is required/);
});

test('list_documents and calculate return structured results', async () => {
  const embed = fakeEmbed();
  await load(embed);
  const tools = createTools({ embed, store });
  const listed = await tools.handlers.list_documents({});
  assert.deepEqual(listed.documents.map((d) => [d.title, d.chunks]), [['HR policy', 2], ['Travel policy', 1]]);
  assert.deepEqual(await tools.handlers.calculate({ expression: '24 - 5' }), { expression: '24 - 5', result: 19 });
});

test('list_documents declares no parameters (Gemini rejects empty object schemas)', () => {
  const list = declarations.find((d) => d.name === 'list_documents');
  assert.equal(list.parameters, undefined);
});
