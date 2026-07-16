import React, { useState } from 'react';
import { MessageSquare, Send } from 'lucide-react';

export default function FollowUpChat({ drugs, summary }) {
  const [chatQuestion, setChatQuestion] = useState('');
  const [chatHistory, setChatHistory] = useState([]);
  const [isChatting, setIsChatting] = useState(false);

  const handleChat = async (e) => {
    e.preventDefault();
    if (!chatQuestion.trim()) return;

    const q = chatQuestion.trim();
    setChatHistory(prev => [...prev, { role: 'user', content: q }]);
    setChatQuestion('');
    setIsChatting(true);

    try {
      const drugList = Array.isArray(drugs) ? drugs.join(', ') : drugs;
      const contextStr = `Drug: ${drugList}\nSummary: ${summary}`;
      const res = await fetch('http://localhost:4000/api/query/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question: q, context: contextStr })
      });
      const data = await res.json();
      setChatHistory(prev => [...prev, { role: 'assistant', content: data.answer || "Sorry, I couldn't process that." }]);
    } catch (err) {
      setChatHistory(prev => [...prev, { role: 'assistant', content: "Error connecting to AI." }]);
    } finally {
      setIsChatting(false);
    }
  };

  return (
    <div className="card card-body" style={{ marginBottom: '16px', background: 'var(--color-surface-2)' }}>
      <div className="flex items-center gap-2" style={{ marginBottom: '16px' }}>
        <MessageSquare size={18} color="var(--color-primary)" />
        <h3 style={{ fontFamily: 'var(--font-display)', fontSize: '1.1rem', fontWeight: 600 }}>Ask Follow-up Questions</h3>
      </div>
      
      <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', marginBottom: '12px', maxHeight: '250px', overflowY: 'auto' }}>
        {chatHistory.length === 0 && (
          <div style={{ fontSize: '0.875rem', color: 'var(--color-text-muted)' }}>Ask questions about the safety profile above...</div>
        )}
        {chatHistory.map((msg, i) => (
          <div key={i} style={{
            alignSelf: msg.role === 'user' ? 'flex-end' : 'flex-start',
            background: msg.role === 'user' ? 'var(--color-primary)' : 'var(--color-surface)',
            color: msg.role === 'user' ? 'white' : 'var(--color-text)',
            padding: '10px 14px',
            borderRadius: 'var(--radius-lg)',
            maxWidth: '85%',
            fontSize: '0.875rem',
            border: msg.role === 'assistant' ? '1px solid var(--color-border)' : 'none'
          }}>
            {msg.content}
          </div>
        ))}
        {isChatting && (
          <div style={{ alignSelf: 'flex-start', background: 'var(--color-surface)', padding: '10px 14px', borderRadius: 'var(--radius-lg)', border: '1px solid var(--color-border)', fontSize: '0.875rem' }}>
            Thinking...
          </div>
        )}
      </div>

      <form onSubmit={handleChat} style={{ display: 'flex', gap: '8px' }}>
        <input 
          type="text" 
          value={chatQuestion}
          onChange={e => setChatQuestion(e.target.value)}
          placeholder="e.g., What are the exact pediatric warnings?"
          style={{ flex: 1, padding: '10px 14px', borderRadius: 'var(--radius-md)', border: '1px solid var(--color-border)', fontSize: '0.875rem', background: 'var(--color-surface)' }}
        />
        <button type="submit" disabled={isChatting || !chatQuestion.trim()} className="btn btn-primary" style={{ padding: '0 16px' }}>
          <Send size={16} />
        </button>
      </form>
    </div>
  );
}
