import React from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { CheckCircle, XCircle, Loader, Clock, AlertTriangle, Circle } from 'lucide-react';

const STATUS_CONFIG = {
  pending: { icon: Circle, color: 'var(--color-text-muted)', label: 'Pending' },
  running: { icon: Loader, color: 'var(--color-primary)', label: 'Running', spin: true },
  complete: { icon: CheckCircle, color: 'var(--color-success)', label: 'Complete' },
  error: { icon: XCircle, color: 'var(--color-error)', label: 'Error' },
  warning: { icon: AlertTriangle, color: 'var(--color-warning)', label: 'Warning' },
};

const AGENT_ORDER = [
  'Query Parser',
  'Retrieval Engine',
  'Evidence Synthesizer',
  'Citation Checker',
  'Safety Triage',
];

function AgentStep({ agent, index }) {
  const config = STATUS_CONFIG[agent.status] || STATUS_CONFIG.pending;
  const Icon = config.icon;

  return (
    <motion.div
      initial={{ opacity: 0, y: -10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3, delay: index * 0.08 }}
      className={`agent-step ${agent.status}`}
    >
      {/* Status Icon */}
      <div className={`agent-step-icon ${agent.status}`}>
        <Icon
          size={16}
          color={config.color}
          style={config.spin ? { animation: 'spin 0.8s linear infinite' } : undefined}
        />
      </div>

      {/* Content */}
      <div className="agent-step-content">
        <div className="agent-step-name">{agent.name}</div>
        {agent.logLine && (
          <div className="agent-step-log" title={agent.logLine}>
            {agent.logLine}
          </div>
        )}
      </div>

      {/* Time */}
      {agent.timeTaken != null && (
        <div className="agent-step-time">
          {agent.timeTaken < 1000
            ? `${agent.timeTaken}ms`
            : `${(agent.timeTaken / 1000).toFixed(1)}s`}
        </div>
      )}
      {agent.status === 'running' && agent.timeTaken == null && (
        <div className="agent-step-time" style={{ color: 'var(--color-text-muted)' }}>
          <Loader size={12} style={{ animation: 'spin 0.8s linear infinite' }} />
        </div>
      )}
    </motion.div>
  );
}

export default function AgentTrace({ agents = [], isLoading = false, totalTime = null }) {
  // Build ordered agent list with defaults for pending agents
  const displayAgents = AGENT_ORDER.map((name) => {
    const found = agents.find((a) => a.name === name);
    if (found) {
      if (!isLoading && found.status === 'running') {
        return { ...found, status: 'complete' };
      }
      return found;
    }
    return { name, status: 'pending', logLine: 'Waiting...', timeTaken: null };
  });

  return (
    <div style={{ width: '100%' }}>
      {/* Header */}
      <div className="flex items-center justify-between mb-4">
        <div>
          <h4 style={{ fontFamily: 'var(--font-display)', fontSize: '1rem', color: 'var(--color-text)', marginBottom: '2px' }}>
            Agent Execution Trace
          </h4>
          <p style={{ fontSize: '0.8125rem', color: 'var(--color-text-muted)' }}>
            6-agent pharmacovigilance pipeline
          </p>
        </div>
        {totalTime && (
          <div className="flex items-center gap-2">
            <Clock size={14} color="var(--color-text-muted)" />
            <span style={{ fontFamily: 'var(--font-mono)', fontSize: '0.8125rem', color: 'var(--color-primary)', fontWeight: 500 }}>
              {totalTime < 1000 ? `${totalTime}ms` : `${(totalTime / 1000).toFixed(1)}s`} total
            </span>
          </div>
        )}
      </div>

      {/* Agent Steps */}
      <div className="agent-trace">
        <AnimatePresence>
          {displayAgents.map((agent, i) => (
            <AgentStep key={agent.name} agent={agent} index={i} />
          ))}
        </AnimatePresence>
      </div>

      {/* Processing indicator */}
      {isLoading && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          style={{
            marginTop: '16px',
            padding: '10px 16px',
            background: 'var(--color-primary-light)',
            borderRadius: 'var(--radius-md)',
            display: 'flex',
            alignItems: 'center',
            gap: '10px',
          }}
        >
          <Loader size={14} color="var(--color-primary)" style={{ animation: 'spin 0.8s linear infinite', flexShrink: 0 }} />
          <span style={{ fontSize: '0.875rem', color: 'var(--color-primary-dark)', fontWeight: 500 }}>
            Agents are processing your query...
          </span>
        </motion.div>
      )}
    </div>
  );
}
