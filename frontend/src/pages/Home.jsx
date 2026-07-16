import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import { Search, Shield, Brain, BookOpen, Database, Zap, BarChart2, Users } from 'lucide-react';
import SearchBar from '../components/SearchBar';
import { getHealth } from '../utils/api';

const HOW_IT_WORKS = [
  { step: 1, icon: Search, title: 'Ask in Plain Language', desc: 'Type any pharmacovigilance question in natural language — no special syntax required.' },
  { step: 2, icon: Database, title: 'AI Retrieves from 4 Databases', desc: 'Simultaneously searches FAERS, WHO VigiBase, CDSCO Alerts, and FDA Drug Labels.' },
  { step: 3, icon: Brain, title: '6 Agents Synthesize Evidence', desc: 'Specialized agents parse, retrieve, synthesize, cite, and triage your query in parallel.' },
  { step: 4, icon: Shield, title: 'Cited, Grounded Answer', desc: 'Receive a structured intelligence report with full source attribution and escalation recommendations.' },
];

const DEMO_DRUGS = [
  { name: 'Metformin', class: 'Biguanide', color: '#169C9A' },
  { name: 'Amoxicillin', class: 'Penicillin', color: '#3B82F6' },
  { name: 'Atorvastatin', class: 'Statin', color: '#10B981' },
  { name: 'Paracetamol', class: 'Analgesic', color: '#F59E0B' },
  { name: 'Ciprofloxacin', class: 'Fluoroquinolone', color: '#EF4444' },
];

export default function Home() {
  const [healthData, setHealthData] = useState(null);

  useEffect(() => {
    getHealth().then(setHealthData).catch(() => { });
  }, []);

  const totalDocs = healthData?.totalDocuments || 50000;
  const alerts = healthData?.collections?.cdsco_alerts || 20;

  return (
    <div className="molecular-bg" style={{ minHeight: '100vh' }}>
      {/* ── Hero Section ── */}
      <section style={{ padding: '80px 0 60px', textAlign: 'center' }}>
        <div className="container-sm">
          <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5 }}>
            {/* Badge */}
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', background: 'var(--color-primary-light)', color: 'var(--color-primary-dark)', padding: '6px 16px', borderRadius: 'var(--radius-full)', fontSize: '0.8125rem', fontWeight: 600, marginBottom: '28px', border: '1px solid rgba(22,156,154,0.2)' }}>
              <Shield size={14} />
              Pharmacovigilance Intelligence Platform
            </div>

            {/* Headline */}
            <h1 style={{ fontFamily: 'var(--font-display)', fontSize: 'clamp(2rem, 5vw, 3rem)', fontWeight: 700, color: 'var(--color-text)', lineHeight: 1.15, marginBottom: '20px' }}>
              Ask anything about{' '}
              <span style={{ color: 'var(--color-primary)' }}>drug safety.</span>
              <br />Get evidence.
            </h1>

            {/* Subheading */}
            <p style={{ fontSize: '1.0625rem', color: 'var(--color-text-secondary)', maxWidth: '580px', margin: '0 auto 40px', lineHeight: 1.7 }}>
              Powered by FAERS, WHO VigiBase, CDSCO alerts, and FDA drug labels.
              Real data. Full citations. India-first pharmacovigilance intelligence.
            </p>

            {/* Search Bar */}
            <SearchBar />
          </motion.div>
        </div>
      </section>

      {/* ── Stats Bar ── */}
      <section className="stats-bar">
        <div className="container">
          <div className="stats-bar-grid">
            {[
              { value: totalDocs.toLocaleString(), label: 'Documents Indexed' },
              { value: alerts, label: 'Drug Safety Alerts' },
              { value: '4', label: 'Sources Connected' },
              { value: '6', label: 'AI Agents Active' },
            ].map((stat) => (
              <motion.div key={stat.label} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4 }}>
                <div className="stat-item-value">{stat.value}</div>
                <div className="stat-item-label">{stat.label}</div>
              </motion.div>
            ))}
          </div>
        </div>
      </section>

      {/* ── How It Works ── */}
      <section style={{ padding: '72px 0' }}>
        <div className="container">
          <div style={{ textAlign: 'center', marginBottom: '48px' }}>
            <h2 style={{ fontFamily: 'var(--font-display)', marginBottom: '12px' }}>How PharmacoRAG Works</h2>
            <p style={{ color: 'var(--color-text-secondary)', maxWidth: '480px', margin: '0 auto' }}>
              A 6-agent agentic workflow that turns raw queries into regulatory-grade pharmacovigilance intelligence
            </p>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '24px' }}>
            {HOW_IT_WORKS.map((step, i) => {
              const Icon = step.icon;
              return (
                <motion.div
                  key={step.step}
                  initial={{ opacity: 0, y: 20 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.4, delay: i * 0.1 }}
                  className="card card-body"
                  style={{ position: 'relative' }}
                >
                  <div style={{
                    width: 48, height: 48,
                    background: 'var(--color-primary-light)',
                    borderRadius: 'var(--radius-lg)',
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                    marginBottom: '16px',
                  }}>
                    <Icon size={22} color="var(--color-primary)" />
                  </div>
                  <div style={{ position: 'absolute', top: '16px', right: '16px', fontFamily: 'var(--font-display)', fontSize: '2rem', fontWeight: 700, color: 'var(--color-border)', lineHeight: 1 }}>
                    {step.step}
                  </div>
                  <h4 style={{ fontFamily: 'var(--font-display)', fontSize: '1rem', marginBottom: '8px' }}>{step.title}</h4>
                  <p style={{ fontSize: '0.875rem', color: 'var(--color-text-secondary)', lineHeight: 1.6 }}>{step.desc}</p>
                </motion.div>
              );
            })}
          </div>
        </div>
      </section>

      {/* ── Featured Drugs ── */}
      <section style={{ padding: '40px 0 72px' }}>
        <div className="container">
          <div style={{ textAlign: 'center', marginBottom: '32px' }}>
            <h2 style={{ fontFamily: 'var(--font-display)', fontSize: '1.75rem', marginBottom: '8px' }}>Explore Drug Safety Profiles</h2>
            <p style={{ color: 'var(--color-text-secondary)', fontSize: '0.9375rem' }}>
              10 demo drugs fully indexed from FAERS, CDSCO, WHO, and DailyMed
            </p>
          </div>
          <div className="flex flex-wrap gap-3 justify-center">
            {DEMO_DRUGS.map((drug) => (
              <Link
                key={drug.name}
                to={`/drug/${drug.name}`}
                style={{ textDecoration: 'none' }}
              >
                <div
                  style={{
                    padding: '12px 20px',
                    background: 'var(--color-surface)',
                    border: `2px solid ${drug.color}22`,
                    borderRadius: 'var(--radius-lg)',
                    cursor: 'pointer',
                    transition: 'all 0.2s',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '2px',
                  }}
                  onMouseEnter={(e) => { e.currentTarget.style.borderColor = drug.color; e.currentTarget.style.boxShadow = 'var(--shadow-md)'; }}
                  onMouseLeave={(e) => { e.currentTarget.style.borderColor = `${drug.color}22`; e.currentTarget.style.boxShadow = 'none'; }}
                >
                  <span style={{ fontFamily: 'var(--font-display)', fontWeight: 600, color: drug.color }}>{drug.name}</span>
                  <span style={{ fontSize: '0.75rem', color: 'var(--color-text-muted)' }}>{drug.class}</span>
                </div>
              </Link>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}
