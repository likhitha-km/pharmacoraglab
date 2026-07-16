import React from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { X, Database } from 'lucide-react';

export const AVAILABLE_DRUGS = [
  'Aceclofenac', 'Amlodipine', 'Amoxicillin', 'Antacids', 'Aspirin',
  'Atorvastatin', 'Azithromycin', 'Calcium', 'Cefixime', 'Ceftriaxone',
  'Cetirizine', 'Ciprofloxacin', 'Domperidone', 'Fexofenadine', 'Ibuprofen',
  'Levocetirizine', 'Metformin', 'Metoprolol', 'Montelukast', 'Nimesulide',
  'Omeprazole', 'Pantoprazole', 'Paracetamol', 'Potassium Clavulanate',
  'Ranitidine', 'Salbutamol', 'Serratiopeptidase', 'Telmisartan', 'Vitamin D3'
];

export default function AvailableDrugsModal({ isOpen, onClose, queryDrug }) {
  return createPortal(
    <AnimatePresence>
      {isOpen && (
      <div 
        style={{
          position: 'fixed',
          top: 0, left: 0, right: 0, bottom: 0,
          backgroundColor: 'rgba(0, 0, 0, 0.7)',
          backdropFilter: 'blur(4px)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 9999,
          padding: '20px'
        }}
        onClick={onClose}
      >
        <motion.div
          initial={{ opacity: 0, scale: 0.95, y: 20 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.95, y: 20 }}
          transition={{ duration: 0.2 }}
          onClick={(e) => e.stopPropagation()}
          style={{
            background: 'var(--color-surface)',
            border: '1px solid var(--color-border)',
            borderRadius: 'var(--radius-lg)',
            width: '100%',
            maxWidth: '600px',
            maxHeight: '85vh',
            display: 'flex',
            flexDirection: 'column',
            boxShadow: 'var(--shadow-xl)'
          }}
        >
          {/* Header */}
          <div style={{
            padding: '20px 24px',
            borderBottom: '1px solid var(--color-border)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <div style={{ 
                width: 36, height: 36, borderRadius: 'var(--radius-full)', 
                background: 'var(--color-primary-light)', display: 'flex', 
                alignItems: 'center', justifyContent: 'center', color: 'var(--color-primary)' 
              }}>
                <Database size={18} />
              </div>
              <h3 style={{ fontFamily: 'var(--font-display)', fontSize: '1.125rem', fontWeight: 600, color: 'var(--color-text)' }}>
                Drug Not Found in Demo Database
              </h3>
            </div>
            <button 
              onClick={onClose}
              style={{ background: 'none', border: 'none', color: 'var(--color-text-muted)', cursor: 'pointer', padding: '4px' }}
            >
              <X size={20} />
            </button>
          </div>

          {/* Body */}
          <div style={{ padding: '24px', overflowY: 'auto' }}>
            <p style={{ color: 'var(--color-text-secondary)', fontSize: '0.9375rem', lineHeight: 1.6, marginBottom: '20px' }}>
              {queryDrug ? (
                <span>We couldn't find any pharmacovigilance data for <strong>"{queryDrug}"</strong>. </span>
              ) : (
                <span>Your query didn't match any drugs in our database. </span>
              )}
              This is a demo version of PharmacoRAG. Please select from the curated list of available drugs below:
            </p>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(140px, 1fr))', gap: '10px' }}>
              {AVAILABLE_DRUGS.map(drug => (
                <div key={drug} style={{
                  padding: '8px 12px',
                  background: 'var(--color-surface-2)',
                  border: '1px solid var(--color-border-light)',
                  borderRadius: 'var(--radius-md)',
                  fontSize: '0.875rem',
                  color: 'var(--color-text)',
                  fontWeight: 500,
                  textAlign: 'center'
                }}>
                  {drug}
                </div>
              ))}
            </div>
          </div>
          
          {/* Footer */}
          <div style={{
            padding: '16px 24px',
            borderTop: '1px solid var(--color-border)',
            display: 'flex',
            justifyContent: 'flex-end',
            background: 'var(--color-bg)'
          }}>
            <button className="btn btn-primary" onClick={onClose}>
              Got it
            </button>
          </div>
        </motion.div>
      </div>
        )}
      </AnimatePresence>,
      document.body
    );
}
