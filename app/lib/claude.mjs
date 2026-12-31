// The two ways the app talks to Claude: one short answer, or a long streamed one.

/** A problem worth showing to the person as it is. */
export class EvaluationError extends Error {}

const DEFAULT_MODEL = 'claude-sonnet-5-5';

export const modelFor = (env) => env.ANTHROPIC_MODEL || DEFAULT_MODEL;

/** POST one message request. Returns the raw response. */
export function claudeRequest(params, { fetch = globalThis.fetch, env = process.env, timeout }) {
  const model = modelFor(env);
  return fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    signal: AbortSignal.timeout(timeout),
    headers: { 'x-api-key': env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01', 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model,
      // Without this the model's up-front thinking can use up the token limit.
      ...(model === DEFAULT_MODEL ? { thinking: { type: 'between_tools' } } : {}),
      ...params,
    }),
  });
}

/** Claude's answer, streamed because a full report takes minutes. Never a partial one. */
export async function askClaude(system, content, { fetch, env = process.env, maxTokens = 32_000 } = {}) {
  if (!env.ANTHROPIC_API_KEY) throw new EvaluationError('ANTHROPIC_API_KEY is not set on the server.');
  const res = await claudeRequest({
    max_tokens: maxTokens,
    stream: true,
    system: [{ type: 'text', text: system, cache_control: { type: 'ephemeral' } }],
    messages: [{ role: 'user', content }],
  }, { fetch, env, timeout: 15 * 60_000 });
  if (!res.ok) {
    const detail = await res.json().then((b) => b.error?.message, () => '');
    throw new EvaluationError(`Claude answered with an error (${res.status}). ${detail || ''}`.trim());
  }
  let text = '';
  let stop = null;
  let finished = false;
  let buffer = '';
  const decoder = new TextDecoder();
  for await (const chunk of res.body) {
    buffer += decoder.decode(chunk, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop();
    for (const line of lines) {
      if (!line.startsWith('data:')) continue;
      const event = JSON.parse(line.slice(5));
      if (event.type === 'content_block_delta' && event.delta.type === 'text_delta') text += event.delta.text;
      if (event.type === 'message_delta') stop = event.delta.stop_reason;
      if (event.type === 'message_stop') finished = true;
      if (event.type === 'error') throw new EvaluationError(`Claude stopped with an error: ${event.error?.message || 'unknown'}`);
    }
  }
  if (stop === 'max_tokens') throw new EvaluationError('The answer was cut off because it got too long. Nothing was saved.');
  if (!finished || stop !== 'end_turn' || !text.trim()) throw new EvaluationError('Claude’s answer was empty or incomplete. Nothing was saved.');
  return { text: text.trim(), model: modelFor(env) };
}
