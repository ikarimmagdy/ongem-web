import { ApiError } from './errors';
import type { AssistantStreamEvent, AssistantTurn } from './types';

export const TURN_STREAM = 'text/event-stream';

/** One server-sent event: its name and its data lines joined. */
export function parseEvent(block: string): { event: string; data: string } | null {
  let event = 'message';
  const data: string[] = [];
  for (const line of block.split(/\r?\n/)) {
    if (!line || line.startsWith(':')) continue;
    const at = line.indexOf(':');
    const field = at < 0 ? line : line.slice(0, at);
    const value = at < 0 ? '' : line.slice(at + 1).replace(/^ /, '');
    if (field === 'event') event = value;
    else if (field === 'data') data.push(value);
  }
  return data.length ? { event, data: data.join('\n') } : null;
}

/**
 * Reads one streamed assistant turn (OG-111 R10): `tool` and `delta` events go to [onEvent] as they arrive, `turn`
 * is the finished turn the call returns, `error` is the turn's failure. A stream that ends without a turn failed.
 */
export async function readTurnStream(
  res: Response,
  onEvent: (e: AssistantStreamEvent) => void,
): Promise<AssistantTurn> {
  let turn: AssistantTurn | null = null;
  const handle = (block: string) => {
    const e = parseEvent(block);
    if (!e) return;
    const data = JSON.parse(e.data) as Record<string, unknown>;
    if (e.event === 'tool')
      onEvent({ type: 'tool', ...(data as Omit<Extract<AssistantStreamEvent, { type: 'tool' }>, 'type'>) });
    else if (e.event === 'delta') onEvent({ type: 'delta', text: String(data.text ?? '') });
    else if (e.event === 'turn') turn = data as unknown as AssistantTurn;
    else if (e.event === 'error')
      throw new ApiError(502, typeof data.code === 'string' ? data.code : 'assistant_unavailable');
  };
  const decoder = new TextDecoder();
  let buffer = '';
  const take = () => {
    const blocks = buffer.split(/\r?\n\r?\n/);
    buffer = blocks.pop() ?? '';
    blocks.forEach(handle);
  };
  const reader = res.body?.getReader();
  if (reader) {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      take();
    }
  } else {
    buffer = await res.text();
  }
  buffer += decoder.decode();
  take();
  if (buffer.trim()) handle(buffer);
  if (!turn) throw new ApiError(502, 'assistant_unavailable');
  return turn;
}
