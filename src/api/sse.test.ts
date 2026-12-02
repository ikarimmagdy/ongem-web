import { ApiError } from './errors';
import { LiveOnGemApi } from './live';
import { parseEvent, readTurnStream } from './sse';
import type { AssistantStreamEvent } from './types';

/** A response whose body arrives in the given chunks, as a slow network delivers a stream. */
function chunked(...parts: string[]): Response {
  const enc = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    start(c) {
      parts.forEach((p) => c.enqueue(enc.encode(p)));
      c.close();
    },
  });
  return new Response(body, { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
}

const turn = { id: 'atn_1', seq: 1, text: 'hi', reply: 'You have US$10.00.', outcome: 'ANSWERED', reads: [] };

describe('the streamed assistant turn (OG-111 R10)', () => {
  it('reads tools, words and the turn across chunk boundaries AC_R10_1', async () => {
    const events: AssistantStreamEvent[] = [];
    const res = chunked(
      'event:tool\ndata:{"seq":0,"tool":"list_accounts","state":"started"}\n\nevent:to',
      'ol\ndata:{"seq":0,"tool":"list_accounts","state":"done","ok":true}\n\n',
      'event:delta\ndata:{"text":"You have "}\n\nevent:delta\ndata:{"text":"US$10.00."}\r\n\r\n',
      `event:turn\ndata:${JSON.stringify(turn)}\n\n`,
    );
    const answer = await readTurnStream(res, (e) => events.push(e));
    expect(answer.id).toBe('atn_1');
    expect(events.map((e) => (e.type === 'tool' ? `${e.tool}:${e.state}` : e.text))).toEqual([
      'list_accounts:started',
      'list_accounts:done',
      'You have ',
      'US$10.00.',
    ]);
  });

  it('an error event or a stream with no turn is a failure AC_R10_2', async () => {
    await expect(
      readTurnStream(
        chunked('event:error\ndata:{"code":"model_unavailable","message":"x"}\n\n'),
        () => undefined,
      ),
    ).rejects.toMatchObject({ code: 'model_unavailable' });
    await expect(
      readTurnStream(chunked('event:delta\ndata:{"text":"a"}\n\n'), () => undefined),
    ).rejects.toBeInstanceOf(ApiError);
    expect(parseEvent(': keep-alive')).toBeNull();
    expect(parseEvent('data:a\ndata:b')).toEqual({ event: 'message', data: 'a\nb' });
  });

  it('the live call posts once with an Idempotency-Key and asks for events AC_R10_3', async () => {
    const seen: Array<{ url: string; headers: Record<string, string> }> = [];
    const api = new LiveOnGemApi({
      baseUrl: '',
      fetchImpl: (async (url: string, init: RequestInit) => {
        seen.push({ url, headers: init.headers as Record<string, string> });
        return chunked(`event:turn\ndata:${JSON.stringify(turn)}\n\n`);
      }) as unknown as typeof fetch,
      getToken: () => Promise.resolve('t'),
      reverify: () => Promise.resolve(true),
      newKey: () => 'k-1',
    });
    const answer = await api.streamAssistantMessage('acv_1', 'hi', () => undefined);
    expect(answer.reply).toBe('You have US$10.00.');
    expect(seen).toHaveLength(1);
    expect(seen[0]!.url).toBe('/v1/assistant/conversations/acv_1/messages/stream');
    expect(seen[0]!.headers['Idempotency-Key']).toBe('k-1');
    expect(seen[0]!.headers.Accept).toBe('text/event-stream');
  });
});
