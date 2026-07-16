import Groq from 'groq-sdk';
import dotenv from 'dotenv';
dotenv.config();

// ─── Client Initialization ──────────────────────────────────────────────────
const groq = new Groq({ apiKey: process.env.GROQ_API_KEY });

// Model routing constants
export const FAST_MODEL = process.env.GROQ_MODEL_FAST || 'llama-3.1-8b-instant';
export const SMART_MODEL = process.env.GROQ_MODEL_SMART || 'llama-3.3-70b-versatile';

// ─── Core LLM Call ──────────────────────────────────────────────────────────
/**
 * Standard completion call to Groq API
 * @param {string} systemPrompt - System instruction
 * @param {string} userMessage  - User message
 * @param {string} model        - Model identifier
 * @param {number} maxTokens    - Max tokens in response
 * @param {number} temperature  - Sampling temperature
 * @returns {Promise<string>}   - Raw text response
 */
export async function callGroq(
  systemPrompt,
  userMessage,
  model = FAST_MODEL,
  maxTokens = 2000,
  temperature = 0.1
) {
  try {
    const completion = await groq.chat.completions.create({
      model,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userMessage },
      ],
      max_tokens: maxTokens,
      temperature,
    });

    return completion.choices[0]?.message?.content || '';
  } catch (error) {
    console.error(`[GroqService] callGroq error (model=${model}):`, error.message);
    throw error;
  }
}

// ─── JSON-Structured LLM Call ───────────────────────────────────────────────
/**
 * Call Groq and parse response as JSON, with one retry on parse failure
 * @param {string} systemPrompt - System instruction
 * @param {string} userMessage  - User message
 * @param {string} model        - Model identifier
 * @param {number} maxTokens    - Max tokens in response
 * @returns {Promise<object>}   - Parsed JSON object
 */
export async function callGroqJSON(
  systemPrompt,
  userMessage,
  model = FAST_MODEL,
  maxTokens = 2000
) {
  const attempt = async () => {
    const raw = await callGroq(systemPrompt, userMessage, model, maxTokens, 0.05);
    return parseJSON(raw);
  };

  try {
    return await attempt();
  } catch (firstError) {
    console.warn('[GroqService] JSON parse failed on first attempt, retrying...');
    try {
      return await attempt();
    } catch (secondError) {
      console.error('[GroqService] JSON parse failed on retry:', secondError.message);
      throw new Error(`Failed to parse JSON from Groq response: ${secondError.message}`);
    }
  }
}

// ─── JSON Parser Helper ─────────────────────────────────────────────────────
function parseJSON(raw) {
  if (!raw || typeof raw !== 'string') {
    throw new Error('Empty or non-string response from Groq');
  }

  let cleaned = raw.trim();

  // Strip markdown code fences (```json ... ``` or ``` ... ```)
  cleaned = cleaned.replace(/^```(?:json)?\s*/i, '').replace(/\s*```\s*$/i, '');

  // Strip any leading/trailing text before the first { or [
  const jsonStart = Math.min(
    cleaned.indexOf('{') !== -1 ? cleaned.indexOf('{') : Infinity,
    cleaned.indexOf('[') !== -1 ? cleaned.indexOf('[') : Infinity
  );
  if (jsonStart > 0 && jsonStart !== Infinity) {
    cleaned = cleaned.slice(jsonStart);
  }

  // Find matching closing bracket
  const firstChar = cleaned[0];
  const closingChar = firstChar === '{' ? '}' : ']';
  const lastIndex = cleaned.lastIndexOf(closingChar);
  if (lastIndex !== -1) {
    cleaned = cleaned.slice(0, lastIndex + 1);
  }

  return JSON.parse(cleaned);
}

// ─── Health Check ────────────────────────────────────────────────────────────
export async function checkGroqHealth() {
  if (!process.env.GROQ_API_KEY || process.env.GROQ_API_KEY === 'your_groq_api_key_here') {
    return { status: 'missing', message: 'GROQ_API_KEY not configured' };
  }
  try {
    await callGroq('Say OK', 'ping', FAST_MODEL, 10, 0);
    return { status: 'ok' };
  } catch (err) {
    return { status: 'error', message: err.message };
  }
}
