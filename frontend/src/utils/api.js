import axios from 'axios';

const BASE_URL = import.meta.env.VITE_BACKEND_URL || 'http://localhost:4000/api';

const api = axios.create({
  baseURL: BASE_URL,
  timeout: 120000, // 2 minutes (synthesis can take time)
  headers: { 'Content-Type': 'application/json' },
});

// ─── Query APIs ───────────────────────────────────────────────────────────────
export async function postQuery(query, options = {}) {
  const response = await api.post('/query', { query, options });
  return response.data;
}

export async function getSuggestions(partial) {
  const response = await api.get('/query/suggest', { params: { q: partial } });
  return response.data.suggestions || [];
}

export async function getDrugProfile(drugName) {
  const response = await api.get(`/drug/${encodeURIComponent(drugName)}/profile`);
  return response.data;
}

export async function compareDrugs(drugs) {
  const response = await api.post('/query/compare', { drugs });
  return response.data;
}

// ─── Health & Status APIs ─────────────────────────────────────────────────────
export async function getHealth() {
  const response = await api.get('/health');
  return response.data;
}

export async function getIngestStatus() {
  const response = await api.get('/ingest/status');
  return response.data;
}

export async function triggerIngest() {
  const response = await api.post('/ingest/trigger');
  return response.data;
}

export default api;
