import { useState } from 'react';
import './App.css';

const API_BASE = import.meta.env.VITE_API_BASE || 'http://localhost:5050';

async function postJson(path, body) {
  const res = await fetch(`${API_BASE}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || `request failed (${res.status})`);
  return data;
}

export default function App() {
  const [docText, setDocText] = useState('');
  const [docTitle, setDocTitle] = useState('');
  const [addAnother, setAddAnother] = useState(false);
  const [ingestStatus, setIngestStatus] = useState('');
  const [mode, setMode] = useState('agent'); // 'agent' | 'chat'
  const [messages, setMessages] = useState([]); // { role, text, sources?, steps?, mode? }
  const [question, setQuestion] = useState('');
  const [loading, setLoading] = useState(false);

  async function handleIngest() {
    if (!docText.trim()) return;
    setIngestStatus('Embedding & storing chunks...');
    try {
      const data = await postJson('/api/ingest', { text: docText, title: docTitle, replace: !addAnother });
      setIngestStatus(
        `Loaded "${data.title}" (${data.chunks} chunks). ${data.documents} document(s) in memory. Ask away.`
      );
      setDocText('');
      setDocTitle('');
    } catch (err) {
      setIngestStatus(`Error: ${err.message}`);
    }
  }

  async function handleAsk() {
    if (!question.trim() || loading) return;
    const userMsg = { role: 'user', text: question };
    setMessages((m) => [...m, userMsg]);
    setQuestion('');
    setLoading(true);
    try {
      const path = mode === 'agent' ? '/api/agent' : '/api/chat';
      const data = await postJson(path, { question: userMsg.text });
      setMessages((m) => [
        ...m,
        { role: 'assistant', mode, text: data.answer, sources: data.sources, steps: data.steps },
      ]);
    } catch (err) {
      setMessages((m) => [...m, { role: 'assistant', text: `Error: ${err.message}` }]);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="rag-app">
      <h1>RAG Chat Demo</h1>

      <section className="ingest-panel">
        <h2>1. Load a document</h2>
        <input
          placeholder="Title (optional), e.g. HR policy"
          value={docTitle}
          onChange={(e) => setDocTitle(e.target.value)}
        />
        <textarea
          placeholder="Paste some notes, a resume, docs: anything text-based..."
          value={docText}
          onChange={(e) => setDocText(e.target.value)}
          rows={6}
        />
        <label className="checkbox">
          <input type="checkbox" checked={addAnother} onChange={(e) => setAddAnother(e.target.checked)} />
          Add as another document (keep the ones already loaded)
        </label>
        <button onClick={handleIngest}>Ingest document</button>
        {ingestStatus && <p className="status">{ingestStatus}</p>}
      </section>

      <section className="chat-panel">
        <h2>2. Ask questions about it</h2>
        <div className="mode-toggle">
          <label>
            <input type="radio" checked={mode === 'agent'} onChange={() => setMode('agent')} />
            Agent (model picks tools: search, list, calculate)
          </label>
          <label>
            <input type="radio" checked={mode === 'chat'} onChange={() => setMode('chat')} />
            Fixed RAG (always top 3 chunks)
          </label>
        </div>
        <div className="messages">
          {messages.map((m, i) => (
            <div key={i} className={`msg ${m.role}`}>
              <strong>{m.role === 'user' ? 'You' : m.mode === 'agent' ? 'Agent' : 'Assistant'}:</strong> {m.text}
              {m.steps && m.steps.length > 0 && (
                <details>
                  <summary>Steps taken ({m.steps.length})</summary>
                  <ol className="steps">
                    {m.steps.map((s, j) => (
                      <li key={j}>
                        <code>{s.tool}</code>({JSON.stringify(s.args)}) → {s.summary}
                      </li>
                    ))}
                  </ol>
                </details>
              )}
              {m.sources && m.sources.length > 0 && (
                <details>
                  <summary>Sources ({m.sources.length})</summary>
                  {m.sources.map((s, j) => (
                    <div key={j} className="source">
                      <strong>{s.id || `Source ${j + 1}`}</strong> · {s.title} · <em>score {s.score.toFixed(3)}</em>
                      {' '}: {s.text.slice(0, 150)}...
                    </div>
                  ))}
                </details>
              )}
            </div>
          ))}
          {loading && <div className="msg assistant">{mode === 'agent' ? 'Agent is working...' : 'Thinking...'}</div>}
        </div>
        <div className="input-row">
          <input
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && handleAsk()}
            placeholder="Ask a question about your documents..."
          />
          <button onClick={handleAsk} disabled={loading}>Send</button>
        </div>
      </section>
    </div>
  );
}
