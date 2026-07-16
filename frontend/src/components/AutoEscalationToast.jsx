import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Mail, CheckCircle2, X } from 'lucide-react';

export default function AutoEscalationToast({ urgency, action, drug }) {
  const [visible, setVisible] = useState(false);
  
  useEffect(() => {
    if (urgency === 'critical') {
      const timer = setTimeout(() => setVisible(true), 1500);
      const hideTimer = setTimeout(() => setVisible(false), 8000);
      return () => {
        clearTimeout(timer);
        clearTimeout(hideTimer);
      };
    }
  }, [urgency]);

  return (
    <AnimatePresence>
      {visible && (
        <motion.div
          initial={{ opacity: 0, x: 50, scale: 0.9 }}
          animate={{ opacity: 1, x: 0, scale: 1 }}
          exit={{ opacity: 0, scale: 0.9, x: 50 }}
          style={{
            position: 'fixed',
            bottom: '24px',
            right: '24px',
            background: 'var(--color-surface)',
            border: '1px solid var(--color-error)',
            borderRadius: 'var(--radius-lg)',
            boxShadow: 'var(--shadow-xl)',
            padding: '16px 20px',
            zIndex: 9999,
            display: 'flex',
            alignItems: 'flex-start',
            gap: '12px',
            maxWidth: '380px'
          }}
        >
          <div style={{ background: '#FEE2E2', padding: '8px', borderRadius: 'var(--radius-full)', color: '#DC2626' }}>
            <Mail size={20} />
          </div>
          <div style={{ flex: 1 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '4px' }}>
              <h4 style={{ fontFamily: 'var(--font-display)', fontWeight: 600, color: 'var(--color-text)', fontSize: '0.9375rem' }}>
                Auto-Escalation Executed
              </h4>
              <button onClick={() => setVisible(false)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--color-text-muted)', padding: '2px' }}>
                <X size={14} />
              </button>
            </div>
            <p style={{ fontSize: '0.8125rem', color: 'var(--color-text-secondary)', lineHeight: 1.5 }}>
              Safety Triage Agent autonomously dispatched an emergency regulatory signal to CDSCO for <strong>{drug}</strong>.
            </p>
            <div style={{ display: 'flex', alignItems: 'center', gap: '4px', marginTop: '8px', color: 'var(--color-success)', fontSize: '0.75rem', fontWeight: 500 }}>
              <CheckCircle2 size={12} /> Webhook payload delivered
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
