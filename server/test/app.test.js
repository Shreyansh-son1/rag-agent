const test = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const store = require('../src/vectorStore');
const { createApp } = require('../src/app');
const { fakeEmbed, scriptedModel, text, calls } = require('./helpers');

const DOC = 'Employees get 24 days of paid leave per year. Unused leave can carry over up to 5 days.';

function appWith(replies, embedCalls = []) {
  store.clear();
  const model = scriptedModel(replies);
  const app = createApp({ embed: fakeEmbed(embedCalls), generate: model.generate, store, logError: () => {} });
  return { app, model };
}

test('ingest replaces by default and appends with replace=false', async () => {
  const { app } = appWith([]);
  await request(app).post('/api/ingest').send({ text: DOC, title: 'HR' }).expect(200);
  await request(app).post('/api/ingest').send({ text: 'Travel rules.', title: 'Travel', replace: false }).expect(200);
  let res = await request(app).get('/api/documents').expect(200);
  assert.deepEqual(res.body.documents.map((d) => d.title), ['HR', 'Travel']);

  await request(app).post('/api/ingest').send({ text: 'New doc.' }).expect(200);
  res = await request(app).get('/api/documents').expect(200);
  assert.deepEqual(res.body.documents.map((d) => d.title), ['Document 1']);
});

test('validates input', async () => {
  const { app } = appWith([]);
  await request(app).post('/api/ingest').send({ text: '' }).expect(400);
  await request(app).post('/api/agent').send({ question: 'hi' }).expect(400); // nothing ingested
  await request(app).post('/api/ingest').send({ text: DOC }).expect(200);
  await request(app).post('/api/agent').send({}).expect(400);
  await request(app).post('/api/agent').send({ question: 'x'.repeat(2001) }).expect(400);
  await request(app).post('/api/agent').set('Content-Type', 'application/json').send('{bad').expect(400);
});

test('/api/agent runs the tool loop end to end', async () => {
  const { app } = appWith([
    calls(['search_documents', { query: 'paid leave' }]),
    text('24 days [S1].'),
  ]);
  await request(app).post('/api/ingest').send({ text: DOC, title: 'HR' }).expect(200);
  const res = await request(app).post('/api/agent').send({ question: 'How much leave?' }).expect(200);
  assert.equal(res.body.answer, '24 days [S1].');
  assert.equal(res.body.steps[0].tool, 'search_documents');
  assert.equal(res.body.sources[0].id, 'S1');
  assert.equal(res.body.sources[0].title, 'HR');
});

test('/api/chat embeds the question with RETRIEVAL_QUERY', async () => {
  const embedCalls = [];
  const { app } = appWith([text('24 days [Source 1].')], embedCalls);
  await request(app).post('/api/ingest').send({ text: DOC }).expect(200);
  const res = await request(app).post('/api/chat').send({ question: 'leave?' }).expect(200);
  assert.equal(res.body.answer, '24 days [Source 1].');
  assert.equal(embedCalls[0].taskType, 'RETRIEVAL_DOCUMENT');
  assert.equal(embedCalls.at(-1).taskType, 'RETRIEVAL_QUERY');
});

test('upstream rate limit maps to 429, unknown errors to a generic 500', async () => {
  const limited = Object.assign(new Error('Gemini rate limit hit'), { status: 429 });
  let { app } = appWith([limited]);
  await request(app).post('/api/ingest').send({ text: DOC }).expect(200);
  await request(app).post('/api/agent').send({ question: 'q' }).expect(429);

  ({ app } = appWith([new Error('secret internal detail')]));
  await request(app).post('/api/ingest').send({ text: DOC }).expect(200);
  const res = await request(app).post('/api/agent').send({ question: 'q' }).expect(500);
  assert.equal(res.body.error, 'internal error');
});

test('a missing API key is reported clearly, not as a generic 500', async () => {
  const noKey = Object.assign(new Error('GEMINI_API_KEY is not set in .env'), { status: 500, expose: true });
  const { app } = appWith([noKey]);
  await request(app).post('/api/ingest').send({ text: DOC }).expect(200);
  const res = await request(app).post('/api/agent').send({ question: 'q' }).expect(500);
  assert.match(res.body.error, /GEMINI_API_KEY/);
});
