const test = require('node:test');
const assert = require('node:assert/strict');
const store = require('../src/vectorStore');
const { createTools } = require('../src/tools');
const { runAgent } = require('../src/agent');
const { fakeEmbed, scriptedModel, text, calls } = require('./helpers');

async function setup() {
  const embed = fakeEmbed();
  store.clear();
  const chunks = ['Employees get 24 days of paid leave per year.', 'Unused leave can carry over up to 5 days.'];
  store.addDocument('HR policy', chunks, await embed(chunks));
  return createTools({ embed, store });
}

test('answers directly when the model needs no tool', async () => {
  const tools = await setup();
  const model = scriptedModel([text('Hello!')]);
  const out = await runAgent({ question: 'hi', generate: model.generate, tools });
  assert.equal(out.answer, 'Hello!');
  assert.deepEqual(out.steps, []);
  assert.equal(out.modelCalls, 1);
  assert.equal(model.requests[0].tools[0].functionDeclarations.length, 3);
});

test('runs a search, sends the result back, then returns the cited answer', async () => {
  const tools = await setup();
  const model = scriptedModel([
    calls(['search_documents', { query: 'paid leave' }]),
    text('You get 24 days of paid leave [S1].'),
  ]);
  const out = await runAgent({ question: 'How much leave?', generate: model.generate, tools });

  assert.equal(out.answer, 'You get 24 days of paid leave [S1].');
  assert.equal(out.steps.length, 1);
  assert.equal(out.steps[0].tool, 'search_documents');
  assert.ok(out.sources.some((s) => s.id === 'S1' && /24 days/.test(s.text)));

  // Second request must contain: question, the model's function call, our function response.
  const second = model.requests[1].contents;
  assert.equal(second.length, 3);
  assert.equal(second[1].role, 'model');
  assert.equal(second[1].parts[0].functionCall.name, 'search_documents');
  assert.equal(second[2].role, 'user');
  assert.equal(second[2].parts[0].functionResponse.name, 'search_documents');
  assert.ok(second[2].parts[0].functionResponse.response.results.length > 0);
});

test('multi-step: searches twice, then calculates, then answers', async () => {
  const tools = await setup();
  const model = scriptedModel([
    calls(['search_documents', { query: 'paid leave per year' }]),
    calls(['search_documents', { query: 'carry over unused leave' }]),
    calls(['calculate', { expression: '24 + 5' }]),
    text('At most 29 days in a year [S1][S2].'),
  ]);
  const out = await runAgent({ question: 'Max leave next year if I carry over?', generate: model.generate, tools });
  assert.deepEqual(out.steps.map((s) => s.tool), ['search_documents', 'search_documents', 'calculate']);
  assert.equal(out.steps[2].summary, '= 29');
  assert.equal(out.modelCalls, 4);
});

test('handles several tool calls in one model turn', async () => {
  const tools = await setup();
  const model = scriptedModel([
    calls(['list_documents', {}], ['calculate', { expression: '2*3' }]),
    text('done'),
  ]);
  const out = await runAgent({ question: 'q', generate: model.generate, tools });
  assert.equal(out.steps.length, 2);
  assert.equal(model.requests[1].contents[2].parts.length, 2);
});

test('tool errors and unknown tools go back to the model instead of crashing', async () => {
  const tools = await setup();
  const model = scriptedModel([
    calls(['calculate', { expression: '5/0' }], ['delete_everything', {}]),
    text('Sorry, I could not compute that.'),
  ]);
  const out = await runAgent({ question: 'q', generate: model.generate, tools });
  assert.equal(out.answer, 'Sorry, I could not compute that.');
  const responses = model.requests[1].contents[2].parts.map((p) => p.functionResponse.response);
  assert.match(responses[0].error, /division by zero/);
  assert.match(responses[1].error, /unknown tool/);
});

test('stops after maxSteps if the model keeps calling tools', async () => {
  const tools = await setup();
  const loop = calls(['list_documents', {}]);
  const model = scriptedModel([loop, loop, loop]);
  const out = await runAgent({ question: 'q', generate: model.generate, tools, maxSteps: 3 });
  assert.equal(out.stoppedEarly, true);
  assert.equal(out.steps.length, 3);
  assert.equal(model.requests.length, 3);
});

test('throws if the model returns neither text nor a tool call', async () => {
  const tools = await setup();
  const model = scriptedModel([{ candidates: [{ content: { parts: [] } }] }]);
  await assert.rejects(runAgent({ question: 'q', generate: model.generate, tools }), /no answer/);
});
