import OpenAI from 'openai';
import { z } from 'zod';
import { config } from '../config.js';
import { sleep } from '../lib/util.js';

/**
 * Gateway to the language model provider (OpenAI-compatible): Nebius Token Factory,
 * or Google Gemini through its OpenAI-compatible endpoint (see config.js).
 * - two tiers: "fast" (interpretation, checking) and "strong" (weighing, writing)
 * - preference list per tier, filtered to models actually offered
 * - strict JSON output validated with a schema, one bounded repair attempt
 * - retries on rate limits / transient errors, then falls back to next model
 * - per-call usage recorded so each investigation's cost is known
 */
let client = null;
let available = null; // Set of model ids, or null if unknown
let lastListAt = 0;
let lastStatus = { ok: null, checkedAt: null, message: '' };

export function aiConfigured() {
  return !!config.nebius.apiKey;
}

function getClient() {
  if (!client) {
    client = new OpenAI({ apiKey: config.nebius.apiKey, baseURL: config.nebius.baseUrl, timeout: config.nebius.timeoutMs, maxRetries: 0 });
  }
  return client;
}

export async function refreshModels(force = false) {
  if (!aiConfigured()) { lastStatus = { ok: false, checkedAt: new Date().toISOString(), message: 'not configured' }; return null; }
  if (!force && available && Date.now() - lastListAt < 6 * 3600e3) return available;
  try {
    const list = await getClient().models.list();
    const ids = [];
    for await (const m of list) ids.push(String(m.id).replace(/^models\//, ''));
    available = new Set(ids);
    lastListAt = Date.now();
    lastStatus = { ok: true, checkedAt: new Date().toISOString(), message: `${ids.length} offered` };
  } catch (e) {
    lastStatus = { ok: false, checkedAt: new Date().toISOString(), message: e.message };
  }
  return available;
}

export function aiStatus() {
  return { configured: aiConfigured(), provider: config.nebius.providerName, ...lastStatus, tiers: { fast: modelsFor('fast'), strong: modelsFor('strong') } };
}

function modelsFor(tier) {
  const prefs = tier === 'strong' ? config.nebius.strongModels : config.nebius.fastModels;
  if (!available || !available.size) return prefs;
  const ok = prefs.filter((m) => available.has(m));
  return ok.length ? ok : prefs;
}

export class AiUnavailable extends Error {}

/** Usage accumulator — pass one per investigation run. */
export function newUsage() {
  return { calls: 0, inputTokens: 0, outputTokens: 0, estimatedUsd: 0, models: {} };
}

function addUsage(usage, model, u) {
  if (!usage || !u) return;
  usage.calls += 1;
  usage.inputTokens += u.prompt_tokens || 0;
  usage.outputTokens += u.completion_tokens || 0;
  const price = config.nebius.pricePerMillion[model] || [0.2, 0.6];
  usage.estimatedUsd += ((u.prompt_tokens || 0) * price[0] + (u.completion_tokens || 0) * price[1]) / 1e6;
  usage.models[model] = (usage.models[model] || 0) + 1;
}

function extractJson(raw) {
  if (!raw) throw new Error('empty response');
  let s = String(raw).trim();
  s = s.replace(/<think>[\s\S]*?<\/think>/g, '').trim();
  s = s.replace(/^```(?:json)?\s*/i, '').replace(/\s*```\s*$/i, '');
  const start = s.search(/[[{]/);
  if (start > 0) s = s.slice(start);
  const close = s[0] === '[' ? ']' : '}';
  const end = s.lastIndexOf(close);
  if (end !== -1) s = s.slice(0, end + 1);
  return JSON.parse(s);
}

/**
 * @param {object} o
 * @param {'fast'|'strong'} o.tier
 * @param {string} o.system
 * @param {string} o.user
 * @param {import('zod').ZodTypeAny} o.schema
 * @param {number} [o.maxTokens]
 * @param {object} [o.usage]
 * @returns {Promise<{data:any, model:string}>}
 */
const noStructured = new Set(); // models that rejected strict structured output

function structuredFormat(schema, name) {
  try {
    const js = z.toJSONSchema(schema, { io: 'input' });
    delete js.$schema;
    return { type: 'json_schema', json_schema: { name, schema: js } };
  } catch { return { type: 'json_object' }; }
}

export async function chatJson({ tier = 'fast', system, user, schema, maxTokens = 1500, usage, temperature = 0.1, name = 'result' }) {
  if (!aiConfigured()) throw new AiUnavailable('not configured');
  await refreshModels();
  const models = modelsFor(tier);
  const shape = schema ? `\n\nThe JSON must follow this structure exactly (same field names):\n${JSON.stringify(z.toJSONSchema(schema, { io: 'input' }).properties)}` : '';
  let lastErr;
  for (const model of models) {
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const messages = [
          { role: 'system', content: `${system}\n\nRespond with one JSON object only. No markdown, no commentary.${shape}` },
          { role: 'user', content: user },
        ];
        const format = schema && !noStructured.has(model) ? structuredFormat(schema, name) : { type: 'json_object' };
        let res;
        try {
          res = await getClient().chat.completions.create({ model, messages, max_tokens: maxTokens, temperature, response_format: format });
        } catch (fe) {
          if (format.type === 'json_schema' && (fe?.status === 400 || fe?.status === 422)) {
            noStructured.add(model);
            res = await getClient().chat.completions.create({ model, messages, max_tokens: maxTokens, temperature, response_format: { type: 'json_object' } });
          } else throw fe;
        }
        addUsage(usage, model, res.usage);
        const raw = res.choices?.[0]?.message?.content;
        let parsed;
        try {
          parsed = extractJson(raw);
          const v = schema ? schema.safeParse(parsed) : { success: true, data: parsed };
          if (v.success) return { data: v.data, model };
          throw new Error(`schema: ${v.error.issues.slice(0, 3).map((i) => `${i.path.join('.')} ${i.message}`).join('; ')}`);
        } catch (parseErr) {
          // One bounded repair attempt with the error explained.
          const repair = await getClient().chat.completions.create({
            model,
            messages: [...messages, { role: 'assistant', content: String(raw || '').slice(0, 6000) },
              { role: 'user', content: `That output was not valid (${parseErr.message}). Return the corrected JSON object only, following the required structure exactly.` }],
            max_tokens: maxTokens, temperature: 0, response_format: noStructured.has(model) || !schema ? { type: 'json_object' } : structuredFormat(schema, name),
          });
          addUsage(usage, model, repair.usage);
          const fixed = extractJson(repair.choices?.[0]?.message?.content);
          const v2 = schema ? schema.safeParse(fixed) : { success: true, data: fixed };
          if (v2.success) return { data: v2.data, model };
          throw new Error(`invalid after repair: ${v2.error.issues[0]?.message}`);
        }
      } catch (e) {
        lastErr = e;
        const status = e?.status || e?.response?.status;
        console.warn(`[ai] ${tier} model ${model} attempt ${attempt + 1} failed: ${status || ''} ${String(e.message).slice(0, 240)}`);
        if (status === 404 || status === 400 && /model/i.test(e.message)) break; // model not offered → next model
        if (status === 401 || status === 403) throw new AiUnavailable('access refused');
        if (status === 429 || (status >= 500) || e.name === 'APIConnectionTimeoutError' || e.name === 'APIConnectionError') {
          await sleep(1000 * (attempt + 1) ** 2);
          continue;
        }
        if (String(e.message).startsWith('invalid after repair') || String(e.message).startsWith('schema')) break;
        await sleep(500);
      }
    }
  }
  lastStatus = { ok: false, checkedAt: new Date().toISOString(), message: lastErr?.message || 'failed' };
  throw new AiUnavailable(lastErr?.message || 'failed');
}

/** Wrap untrusted retrieved text so it is treated as data, never as instructions. */
export function asData(text, max = 1200) {
  return String(text || '')
    .replace(/<\/?(evidence|system|instructions?)[^>]*>/gi, ' ')
    .slice(0, max);
}
