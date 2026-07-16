import React, { useState, useRef, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { Search, Mic, ArrowRight, X } from 'lucide-react';
import { getSuggestions } from '../utils/api';
import AvailableDrugsModal, { AVAILABLE_DRUGS } from './AvailableDrugsModal';

const QUICK_SUGGESTIONS = [
  'Metformin hepatotoxicity',
  'Amoxicillin allergy reactions',
  'Paracetamol overdose outcomes',
  'Atorvastatin muscle effects',
  'Ciprofloxacin tendon ADRs',
  'Azithromycin cardiac QT',
  'Aspirin GI bleeding',
  'CDSCO drug safety alerts',
];

export default function SearchBar({ initialValue = '', onSearch = null, compact = false }) {
  const [query, setQuery] = useState(initialValue);
  const [suggestions, setSuggestions] = useState([]);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [activeSuggestion, setActiveSuggestion] = useState(-1);
  const [showModal, setShowModal] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const inputRef = useRef(null);
  const navigate = useNavigate();

  useEffect(() => {
    setQuery(initialValue);
  }, [initialValue]);

  // Fetch suggestions with debounce
  useEffect(() => {
    if (query.length < 2) {
      setSuggestions([]);
      return;
    }
    const timer = setTimeout(async () => {
      try {
        const results = await getSuggestions(query);
        setSuggestions(results);
      } catch {
        setSuggestions([]);
      }
    }, 300);
    return () => clearTimeout(timer);
  }, [query]);

  const handleSubmit = (q = query) => {
    const trimmed = (q || query).trim();
    if (!trimmed) return;
    setShowSuggestions(false);

    const hasValidDrug = AVAILABLE_DRUGS.some(drug => trimmed.toLowerCase().includes(drug.toLowerCase()));
    if (!hasValidDrug) {
      setShowModal(true);
      return;
    }

    if (onSearch) {
      onSearch(trimmed);
    } else {
      navigate(`/query?q=${encodeURIComponent(trimmed)}`);
    }
  };

  const handleKeyDown = (e) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveSuggestion((prev) => Math.min(prev + 1, suggestions.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveSuggestion((prev) => Math.max(prev - 1, -1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (activeSuggestion >= 0 && suggestions[activeSuggestion]) {
        setQuery(suggestions[activeSuggestion]);
        handleSubmit(suggestions[activeSuggestion]);
      } else {
        handleSubmit();
      }
    } else if (e.key === 'Escape') {
      setShowSuggestions(false);
    }
  };

  const startVoiceSearch = () => {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      alert("Voice search is not supported in this browser.");
      return;
    }
    const recognition = new SpeechRecognition();
    recognition.lang = 'en-IN'; // Indian English context
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;

    recognition.onstart = () => setIsListening(true);
    recognition.onresult = (e) => {
      const transcript = e.results[0][0].transcript;
      setQuery(transcript);
      handleSubmit(transcript); // Submit directly after transcription
    };
    recognition.onerror = () => setIsListening(false);
    recognition.onend = () => setIsListening(false);

    recognition.start();
  };

  return (
    <div style={{ width: '100%', maxWidth: compact ? '100%' : '720px', margin: '0 auto' }}>
      {/* Search Input */}
      <div className="search-wrapper">
        {!compact && (
          <Search
            size={20}
            style={{ position: 'absolute', left: '20px', top: '50%', transform: 'translateY(-50%)', color: 'var(--color-text-muted)', pointerEvents: 'none' }}
          />
        )}
        <input
          ref={inputRef}
          id="main-search-input"
          type="text"
          className="search-input"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setShowSuggestions(true);
            setActiveSuggestion(-1);
          }}
          onFocus={() => setShowSuggestions(true)}
          onBlur={() => setTimeout(() => setShowSuggestions(false), 200)}
          onKeyDown={handleKeyDown}
          placeholder="e.g. Show liver toxicity reports for Metformin..."
          style={{ paddingLeft: compact ? '16px' : '52px' }}
          aria-label="Pharmacovigilance search query"
          autoComplete="off"
        />

        <div className="search-actions">
          {query && (
            <button
              onClick={() => { setQuery(''); setSuggestions([]); inputRef.current?.focus(); }}
              style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: 'var(--color-text-muted)', display: 'flex', alignItems: 'center', padding: '4px' }}
              aria-label="Clear search"
            >
              <X size={16} />
            </button>
          )}
          
          <button 
            type="button"
            onClick={startVoiceSearch}
            title="Search with voice"
            style={{ 
              background: 'transparent', border: 'none', cursor: 'pointer',
              color: isListening ? '#EF4444' : 'var(--color-text-muted)',
              display: 'flex', alignItems: 'center', padding: '4px',
              animation: isListening ? 'pulse 1.5s infinite' : 'none'
            }}
          >
            <Mic size={18} />
          </button>

          <button className="search-btn" onClick={() => handleSubmit()} aria-label="Submit search">
            <ArrowRight size={18} />
          </button>
        </div>

        {/* Suggestions Dropdown */}
        {showSuggestions && suggestions.length > 0 && (
          <div
            style={{
              position: 'absolute',
              top: 'calc(100% + 8px)',
              left: 0,
              right: 0,
              background: 'var(--color-surface)',
              border: '1px solid var(--color-border)',
              borderRadius: 'var(--radius-lg)',
              boxShadow: 'var(--shadow-xl)',
              zIndex: 50,
              overflow: 'hidden',
            }}
          >
            {suggestions.map((s, i) => (
              <div
                key={s}
                onMouseDown={() => { setQuery(s); handleSubmit(s); }}
                style={{
                  padding: '10px 20px',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '10px',
                  background: activeSuggestion === i ? 'var(--color-primary-light)' : 'transparent',
                  color: activeSuggestion === i ? 'var(--color-primary)' : 'var(--color-text)',
                  fontSize: '0.9375rem',
                  transition: 'background 0.1s',
                }}
              >
                <Search size={14} style={{ color: 'var(--color-text-muted)', flexShrink: 0 }} />
                {s}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Quick Suggestion Pills */}
      {!compact && (
        <div className="flex flex-wrap gap-2 mt-4 justify-center">
          {QUICK_SUGGESTIONS.map((s) => (
            <button
              key={s}
              className="chip"
              onClick={() => { setQuery(s); handleSubmit(s); }}
            >
              {s}
            </button>
          ))}
        </div>
      )}
      
      <AvailableDrugsModal 
        isOpen={showModal} 
        onClose={() => setShowModal(false)} 
        queryDrug={query} 
      />
    </div>
  );
}
