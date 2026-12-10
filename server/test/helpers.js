/**
 * Test doubles: a deterministic embedder and a scripted fake Gemini.
 */

// Bag-of-words hashed into 64 dimensions. Texts sharing words get similar
// vectors, which is enough to test retrieval without a real model.
function fakeEmbed(calls = []) {
  return async (texts, taskType) => {
    calls.push({ texts, taskType });
    return texts.map((text) => {
      const v = new Array(64).fill(0);
      for (const word of text.toLowerCase().match(/[a-z0-9]+/g) || []) {
        let h = 0;
        for (const ch of word) h = (h * 31 + ch.charCodeAt(0)) % 64;
        v[h] += 1;
      }
      return v;
    });
  };
}

// Returns scripted replies in order and records every request it receives.
function scriptedModel(replies) {
  const requests = [];
  const generate = async (body) => {
    requests.push(JSON.parse(JSON.stringify(body)));
    if (requests.length > replies.length) throw new Error('fake model ran out of scripted replies');
    const reply = replies[requests.length - 1];
    if (reply instanceof Error) throw reply;
    return reply;
  };
  return { generate, requests };
}

const text = (t) => ({ candidates: [{ content: { role: 'model', parts: [{ text: t }] } }] });
const calls = (...fcs) => ({
  candidates: [{ content: { role: 'model', parts: fcs.map(([name, args]) => ({ functionCall: { name, args } })) } }],
});

module.exports = { fakeEmbed, scriptedModel, text, calls };
