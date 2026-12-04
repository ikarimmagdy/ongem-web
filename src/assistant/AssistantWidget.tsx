import { useEffect, useRef, useState, type FormEvent } from 'react';
import { errorText } from '../api/errors';
import type { AssistantDraft, AssistantStreamEvent, AssistantTurn } from '../api/types';
import { Button, Input } from '@ongem/design-system';
import { t } from '../i18n';
import { useSession } from '../session';
import { useDrafts } from './drafts';
import { readLabel, toolLabel } from './readLabel';
import { useAssistantControl } from './control';

/** FA-054: a reply's "- " lines are a list, the other lines paragraphs; never raw markers. */
function Reply({ text }: { text: string }) {
  const blocks: Array<{ list: boolean; lines: string[] }> = [];
  for (const line of text.split('\n')) {
    const item = /^\s*[-*]\s+/.test(line);
    const last = blocks[blocks.length - 1];
    if (last && last.list === item && item) last.lines.push(line.replace(/^\s*[-*]\s+/, ''));
    else if (line.trim()) blocks.push({ list: item, lines: [item ? line.replace(/^\s*[-*]\s+/, '') : line] });
  }
  return (
    <div className="og-message__body fw-reply" data-mask="">
      {blocks.map((b, i) =>
        b.list ? (
          <ul key={i}>
            {b.lines.map((l, j) => (
              <li key={j}>{l}</li>
            ))}
          </ul>
        ) : (
          <p key={i}>{b.lines[0]}</p>
        ),
      )}
    </div>
  );
}

type ToolRun = { seq: number; tool: string; state: 'started' | 'done'; ok: boolean };

/** The turn being answered (OG-111 R10): the founder's words, each read as it runs, and the reply so far. */
interface LiveTurn {
  text: string;
  tools: ToolRun[];
  reply: string;
}

function applyEvent(live: LiveTurn, e: AssistantStreamEvent): LiveTurn {
  if (e.type === 'delta') return { ...live, reply: live.reply + e.text };
  const run: ToolRun = { seq: e.seq, tool: e.tool, state: e.state, ok: e.ok ?? true };
  const known = live.tools.some((x) => x.seq === e.seq);
  return {
    ...live,
    tools: known ? live.tools.map((x) => (x.seq === e.seq ? run : x)) : [...live.tools, run],
  };
}

/** The reads of a turn as cards: what the assistant looked at, with its own rights, and how each ended. */
function ToolCards({ tools }: { tools: ToolRun[] }) {
  if (!tools.length) return null;
  return (
    <ul className="fw-assistant__tools" aria-label={t('app.assistant.tool.list_label')}>
      {tools.map((x) => (
        <li
          key={x.seq}
          className="fw-assistant__tool"
          data-testid="assistant-tool"
          data-state={x.state === 'started' ? 'running' : x.ok ? 'done' : 'failed'}
        >
          {toolLabel(x.tool, x.state, x.ok)}
        </li>
      ))}
    </ul>
  );
}

/**
 * The assistant (OG-031 R4): reads and drafts only; a draft opens the normal screen for the founder to confirm. A
 * floating button opens it on a phone; on a desktop the command search opens it (OG-035 R9).
 */
export function AssistantWidget({
  recordingSessionId,
  fab = true,
}: {
  recordingSessionId?: string | null;
  /** The floating button (a phone); on a desktop the command search opens the assistant. */
  fab?: boolean;
}) {
  const { api } = useSession();
  const drafts = useDrafts();
  const { open, setOpen, pending, clearPending } = useAssistantControl();
  const [conversation, setConversation] = useState<string | null>(null);
  const [turns, setTurns] = useState<AssistantTurn[]>([]);
  const [live, setLive] = useState<LiveTurn | null>(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const end = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const opened = useRef(false);
  useEffect(() => {
    end.current?.scrollIntoView?.({ block: 'end' });
  }, [turns, live]);
  useEffect(() => {
    if (open) input.current?.focus();
    else if (opened.current)
      (
        root.current?.querySelector<HTMLButtonElement>('.fw-assistant__fab') ??
        document.querySelector<HTMLButtonElement>('[data-testid="assistant-open"]')
      )?.focus();
    opened.current = open;
  }, [open]);

  const send = async (e: FormEvent) => {
    e.preventDefault();
    await say(text.trim());
  };
  const say = async (message: string) => {
    if (!message) return;
    setBusy(true);
    setError(null);
    try {
      const id = conversation ?? (await api.startConversation('WEB', recordingSessionId)).id;
      setConversation(id);
      setText('');
      setLive({ text: message, tools: [], reply: '' });
      // OG-111 R10: the reads and the reply's words show as they come; the finished turn replaces them.
      const turn = await api.streamAssistantMessage(id, message, (e) =>
        setLive((x) => (x ? applyEvent(x, e) : x)),
      );
      setTurns((x) => [...x, turn]);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setLive(null);
      setBusy(false);
    }
  };
  // A query handed over by the command search (OG-035 R9) is sent once, as if typed.
  useEffect(() => {
    if (!open || pending === null) return;
    const q = pending;
    clearPending();
    void say(q);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, pending]);
  const rate = async (turn: AssistantTurn, rating: 'UP' | 'DOWN') => {
    try {
      await api.rateAssistantTurn(turn.id, rating);
      setTurns((list) => list.map((x) => (x.id === turn.id ? { ...x, rating } : x)));
    } catch (err) {
      setError(errorText(err));
    }
  };
  const dismiss = async (d: AssistantDraft) => {
    try {
      await drafts.dismiss(d);
    } catch (err) {
      setError(errorText(err));
    }
  };

  return (
    <div className="fw-assistant" ref={root}>
      {open && (
        <section
          id="assistant-panel"
          className="fw-assistant__panel"
          aria-label={t('app.assistant.title')}
          data-testid="assistant-panel"
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.stopPropagation();
              setOpen(false);
            }
          }}
        >
          <header className="fw-assistant__head">
            <strong>{t('app.assistant.title')}</strong>
            <Button
              variant="ghost"
              size="sm"
              aria-label={t('app.assistant.close_label')}
              onClick={() => setOpen(false)}
            >
              {t('app.assistant.close')}
            </Button>
          </header>
          <div className="fw-assistant__body" aria-live="polite">
            {turns.length === 0 && <p className="fw-row__sub">{t('app.assistant.intro')}</p>}
            {turns.map((turn) => {
              const state = turn.draft ? (drafts.decided[turn.draft.id] ?? turn.draft.state) : null;
              return (
                <div key={turn.id} className="fw-thread" data-testid="assistant-turn">
                  <div className="fw-msg fw-msg--mine" data-mask="">
                    {turn.text}
                  </div>
                  <div className="fw-msg" data-testid="assistant-reply">
                    <Reply text={turn.reply} />
                    {readLabel(turn.reads.map((r) => r.tool)) && (
                      <div className="fw-msg__who" data-testid="assistant-read">
                        {readLabel(turn.reads.map((r) => r.tool))}
                      </div>
                    )}
                  </div>
                  {turn.draft && (
                    <div className="fw-assistant__draft" data-testid="assistant-draft">
                      <span data-mask="">{turn.draft.summary}</span>
                      {state === 'OPEN' ? (
                        <div className="fw-actions">
                          <Button
                            size="sm"
                            data-testid="assistant-review"
                            onClick={() => drafts.review(turn.draft!)}
                          >
                            {t('app.assistant.review')}
                          </Button>
                          <Button size="sm" variant="ghost" onClick={() => void dismiss(turn.draft!)}>
                            {t('app.assistant.dismiss')}
                          </Button>
                        </div>
                      ) : (
                        <span className="fw-row__sub" data-testid="assistant-draft-state">
                          {state === 'CONFIRMED'
                            ? t('app.assistant.confirmed')
                            : t('app.assistant.dismissed')}
                        </span>
                      )}
                    </div>
                  )}
                  <div className="fw-actions">
                    <Button
                      size="sm"
                      variant={turn.rating === 'UP' ? 'secondary' : 'ghost'}
                      aria-label={t('app.assistant.helpful')}
                      aria-pressed={turn.rating === 'UP'}
                      onClick={() => void rate(turn, 'UP')}
                    >
                      {t('app.assistant.helpful')}
                    </Button>
                    <Button
                      size="sm"
                      variant={turn.rating === 'DOWN' ? 'secondary' : 'ghost'}
                      aria-label={t('app.assistant.not_helpful')}
                      aria-pressed={turn.rating === 'DOWN'}
                      onClick={() => void rate(turn, 'DOWN')}
                    >
                      {t('app.assistant.not_helpful')}
                    </Button>
                  </div>
                </div>
              );
            })}
            {live && (
              <div className="fw-thread" data-testid="assistant-live" aria-busy="true">
                <div className="fw-msg fw-msg--mine" data-mask="">
                  {live.text}
                </div>
                <ToolCards tools={live.tools} />
                <div className="fw-msg" data-testid="assistant-live-reply">
                  {live.reply ? (
                    <Reply text={live.reply} />
                  ) : (
                    <span className="fw-row__sub">{t('app.assistant.thinking')}</span>
                  )}
                </div>
              </div>
            )}
            {error && <p className="fw-stale">{error}</p>}
            <div ref={end} />
          </div>
          <form className="fw-assistant__form" onSubmit={send}>
            <label className="og-visually-hidden" htmlFor="assistant-input">
              {t('app.assistant.input_label')}
            </label>
            <Input
              ref={input}
              id="assistant-input"
              data-testid="assistant-input"
              value={text}
              maxLength={2000}
              placeholder={t('app.assistant.placeholder')}
              onChange={(e) => setText(e.target.value)}
            />
            <Button type="submit" data-testid="assistant-send" disabled={busy || !text.trim()}>
              {t('app.assistant.send')}
            </Button>
          </form>
        </section>
      )}
      {fab && (
        <Button
          variant="primary"
          className="fw-assistant__fab"
          data-testid="assistant-open"
          aria-label={t('app.assistant.fab_label')}
          aria-expanded={open}
          aria-controls="assistant-panel"
          onClick={() => setOpen((x) => !x)}
        >
          {t('app.assistant.title')}
        </Button>
      )}
    </div>
  );
}
