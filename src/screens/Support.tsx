import { useRef, useState } from 'react';
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { errorText } from '../api/errors';
import {
  Button,
  EmptyState,
  Field,
  Input,
  Notice,
  PageHeader,
  Panel,
  StatusChip,
  TextArea,
} from '@ongem/design-system';
import { Select } from '../lib/Select';
import { formatDate } from '../lib/format';
import { useAsync } from '../lib/useAsync';
import { useDrafts } from '../assistant/drafts';
import { useSession } from '../session';
import { Load, human, stateStatus } from './common';
import { DisputeForm } from './Dispute';
import { has, t } from '../i18n';
import { capIds, faq } from '../public/content';
import { SITE } from '../public/site';
import { useBrandConfig } from '../lib/brand';
import { Glyph, type GlyphName } from './glyphs';
import './documents.css';
import './support.css';

const CATEGORIES = ['PAYMENT', 'CARD', 'ACCOUNT', 'ONBOARDING', 'DISPUTE', 'OTHER'];

const REF = /^[A-Za-z0-9_-]{1,64}$/;
const ref = (v: string | null) => (v && REF.test(v) ? v : '');

/** The words for a journey id; an id this build has no words for is shown as it is. */
export const journeyLabel = (id: string) =>
  has(`app.support.journey.${id}`) ? t(`app.support.journey.${id}`) : id;

function NewTicket() {
  const { api } = useSession();
  const drafts = useDrafts();
  const navigate = useNavigate();
  const [q] = useSearchParams();
  const options = useAsync(() => api.supportOptions(), [api]);
  const [subject, setSubject] = useState(q.get('subject') ?? '');
  const [category, setCategory] = useState(q.get('category') ?? 'OTHER');
  const [journey, setJourney] = useState(q.get('journey') ?? '');
  const [body, setBody] = useState(q.get('body') ?? '');
  // OG-114: the payment or account the assistant found the problem on; the founder can remove it before sending.
  const [payment, setPayment] = useState(ref(q.get('payment')));
  const [account, setAccount] = useState(ref(q.get('account')));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const fromAssistant = drafts.pending?.kind === 'SUPPORT_TICKET';
  const categories = options.status === 'success' ? options.data.categories : CATEGORIES;
  const journeys = options.status === 'success' ? options.data.journeys : [];
  // FA-039: a card dispute is its own form, starting from the charge.
  if (category === 'DISPUTE') return <DisputeForm />;
  const open = async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError(null);
    try {
      const opened = await api.openTicket({
        subject: subject.trim(),
        category,
        body: body.trim(),
        ...(journey ? { journey } : {}),
        ...(payment ? { paymentId: payment } : {}),
        ...(account ? { accountId: account } : {}),
        source: fromAssistant ? 'ASSISTANT' : 'FORM',
      });
      await drafts.done(['SUPPORT_TICKET'], opened.ticket.id);
      navigate(`/support/${opened.ticket.id}`);
    } catch (e) {
      setError(errorText(e));
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };
  return (
    <Panel title={t('app.support.new_request')} data-testid="ticket-form">
      <div className="fw-form">
        {fromAssistant && <Notice status="info">{t('app.support.from_assistant')}</Notice>}
        <Field label={t('app.support.subject')}>
          <Input
            data-testid="ticket-subject"
            maxLength={200}
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
          />
        </Field>
        <Field label={t('app.support.about')}>
          <Select
            value={category}
            onChange={setCategory}
            options={categories.map((c) => ({ value: c, label: human(c) }))}
          />
        </Field>
        {journeys.length > 0 && (
          <Field label={t('app.support.journey')} hint={t('app.support.journey_hint')}>
            <Select
              data-testid="ticket-journey"
              value={journey}
              onChange={setJourney}
              options={[
                { value: '', label: t('app.support.journey_unset') },
                ...journeys.map((j) => ({ value: j, label: journeyLabel(j) })),
              ]}
            />
          </Field>
        )}
        <Field label={t('app.support.message')} hint={t('app.support.message_hint')}>
          <TextArea
            data-testid="ticket-body"
            rows={5}
            value={body}
            onChange={(e) => setBody(e.target.value)}
          />
        </Field>
        {(payment || account) && (
          <ul className="fw-support-refs" data-testid="ticket-refs">
            {payment && (
              <li>
                <span data-mask>{t('app.support.reference_payment', { id: payment })}</span>{' '}
                <Button variant="secondary" size="sm" onClick={() => setPayment('')}>
                  {t('app.support.remove_reference')}
                </Button>
              </li>
            )}
            {account && (
              <li>
                <span data-mask>{t('app.support.reference_account', { id: account })}</span>{' '}
                <Button variant="secondary" size="sm" onClick={() => setAccount('')}>
                  {t('app.support.remove_reference')}
                </Button>
              </li>
            )}
          </ul>
        )}
        {error && <Notice status="failure">{error}</Notice>}
        <Button
          data-testid="ticket-send"
          disabled={busy || !subject.trim() || !body.trim()}
          onClick={() => void open()}
        >
          {t('app.support.send_request')}
        </Button>
      </div>
    </Panel>
  );
}

function Ticket({ id }: { id: string }) {
  const { api } = useSession();
  const drafts = useDrafts();
  const [q] = useSearchParams();
  const [n, setN] = useState(0);
  const ticket = useAsync(() => api.ticket(id), [api, id, n]);
  const [reply, setReply] = useState(q.get('reply') ?? '');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const once = async (f: () => Promise<void>) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError(null);
    try {
      await f();
    } catch (e) {
      setError(errorText(e));
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };
  const send = () =>
    once(async () => {
      await api.replyToTicket(id, reply);
      setReply('');
      await drafts.done(['TICKET_REPLY'], id, { ticketId: id });
      setN((x) => x + 1);
    });
  const attach = (input: HTMLInputElement) => {
    const file = input.files?.[0];
    // Cleared so the same file can be chosen again after a failure.
    input.value = '';
    if (!file) return;
    void once(async () => {
      await api.attachToTicket(id, file);
      setN((x) => x + 1);
    });
  };
  return (
    <Load state={ticket} label="ticket">
      {(tk) => (
        <Panel
          title={tk.ticket.subject}
          data-testid="ticket-detail"
          headerEnd={
            <StatusChip status={stateStatus(tk.ticket.status)}>{human(tk.ticket.status)}</StatusChip>
          }
        >
          <div className="fw-help-thread" data-testid="ticket-thread">
            {tk.messages.map((m) => (
              <div
                key={m.id}
                className={`fw-help-bubble${m.authorKind === 'MEMBER' ? ' fw-help-bubble--mine' : ''}`}
              >
                <div className="fw-help-bubble__who">
                  {m.authorName} · {formatDate(m.at, { time: true })}
                </div>
                <p className="og-message__body">{m.body}</p>
              </div>
            ))}
            {tk.attachments.map((a) => (
              <div key={a.id} className="fw-help-attach" data-testid="ticket-attachment">
                <Glyph name="doc" size={14} />
                {t('app.support.attached', { name: a.name })}
              </div>
            ))}
          </div>
          {tk.resolution && <Notice status="success">{tk.resolution}</Notice>}
          <div className="fw-form">
            <Field label={t('app.support.reply')}>
              <TextArea
                data-testid="ticket-reply"
                rows={3}
                value={reply}
                onChange={(e) => setReply(e.target.value)}
              />
            </Field>
            <div className="fw-actions">
              <Button
                data-testid="ticket-reply-send"
                disabled={busy || !reply.trim()}
                onClick={() => void send()}
              >
                {t('app.support.send_reply')}
              </Button>
              <label className="og-btn og-btn--secondary og-btn--md">
                {t('app.support.attach')}
                <input
                  data-testid="ticket-file"
                  type="file"
                  className="og-visually-hidden"
                  accept="image/*,application/pdf"
                  disabled={busy}
                  onChange={(e) => attach(e.currentTarget)}
                />
              </label>
            </div>
            {error && <Notice status="failure">{error}</Notice>}
          </div>
        </Panel>
      )}
    </Load>
  );
}

/** The help topics: getting started, then each capability that has questions (cards only where the region has them). */
type Topic = { id: string; label: string; sub: string; icon: GlyphName; tone: string };
const TOPIC_LOOK: Record<string, { icon: GlyphName; tone: string }> = {
  general: { icon: 'building', tone: 'blue' },
  accounts: { icon: 'in', tone: 'mint' },
  payments: { icon: 'out', tone: '' },
  cards: { icon: 'card', tone: 'violet' },
  approvals: { icon: 'shield', tone: 'mint' },
  companies: { icon: 'users', tone: 'blue' },
  assistant: { icon: 'chat', tone: 'violet' },
};

function topics(): Topic[] {
  return ['general', ...capIds()]
    .filter((id) => faq(id as 'general').length > 0)
    .map((id) => ({
      id,
      label: id === 'general' ? t('app.support.topic_general') : t(`web.product.${id}.nav`),
      sub: has(`app.support.topic_sub.${id}`) ? t(`app.support.topic_sub.${id}`) : '',
      ...(TOPIC_LOOK[id] ?? { icon: 'help' as GlyphName, tone: '' }),
    }));
}

/** A question's answer without the public site's footnote marks (the notes live on the site's pages). */
const plain = (s: string) => s.replace(/[¹²³⁴⁵⁶⁷⁸⁹⁰]/g, '').trim();

function Questions({ query, topic, list }: { query: string; topic: string; list: Topic[] }) {
  const q = query.trim().toLowerCase();
  const rows = list
    .filter((tp) => !topic || tp.id === topic)
    .flatMap((tp) => faq(tp.id as 'general').map((f) => ({ ...f, tp })))
    .filter((f) => !q || `${f.q} ${f.a}`.toLowerCase().includes(q));
  if (!rows.length)
    return (
      <p className="fw-doc-empty" data-testid="help-no-match">
        {t('app.support.no_match', { query: query.trim() })}
      </p>
    );
  return (
    <div data-testid="help-questions">
      {rows.map((f, i) => (
        <details key={`${f.tp.id}-${f.q}`} className="fw-faq" open={Boolean(q) && i === 0}>
          <summary>
            <span>
              <span className="fw-faq__tag">{f.tp.label}</span>
              {f.q}
            </span>
            <Glyph name="chevd" size={16} />
          </summary>
          <p className="fw-faq__a">{plain(f.a)}</p>
        </details>
      ))}
    </div>
  );
}

function Conversations({ current }: { current?: string }) {
  const { api } = useSession();
  const navigate = useNavigate();
  const list = useAsync(() => api.tickets(), [api, current]);
  return (
    <Panel title={t('app.support.conversations')} padding="flush" className="fw-help-panel">
      <Load state={list} label="tickets">
        {(rows) =>
          rows.length ? (
            <ul className="fw-doc-rows" data-testid="tickets-list">
              {rows.map((r) => {
                const done = stateStatus(r.status) === 'success';
                return (
                  <li key={r.id}>
                    <button
                      className={`fw-doc-row${r.id === current ? ' is-active' : ''}`}
                      aria-current={r.id === current ? 'true' : undefined}
                      data-testid={`ticket-${r.id}`}
                      onClick={() => navigate(`/support/${r.id}`)}
                    >
                      <span className={`fw-doc-tile ${done ? 'fw-doc-tile--mint' : 'fw-doc-tile--violet'}`}>
                        <Glyph name={done ? 'check' : 'chat'} size={16} />
                      </span>
                      <span className="fw-doc-row__text">
                        <span className="fw-doc-row__name">{r.subject}</span>
                        <span className="fw-doc-row__sub">{formatDate(r.updatedAt)}</span>
                      </span>
                      <StatusChip status={stateStatus(r.status)}>{human(r.status)}</StatusChip>
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : (
            <div className="fw-help-empty">
              <EmptyState title={t('app.support.empty_title')}>{t('app.support.empty_text')}</EmptyState>
            </div>
          )
        }
      </Load>
    </Panel>
  );
}

function Contact() {
  const navigate = useNavigate();
  const brand = useBrandConfig();
  const line = (icon: GlyphName, lead: string, text: string) => (
    <li className="fw-help-contact__ln">
      <Glyph name={icon} size={16} />
      <span>
        <strong>{lead}</strong> {text}
      </span>
    </li>
  );
  return (
    <Panel title={t('app.support.person_title')} className="fw-help-panel">
      <ul className="fw-help-contact">
        {line('chat', t('app.support.person_messages'), t('app.support.person_messages_text'))}
        {brand.support.email &&
          line('mail', t('app.support.person_email'), t('app.support.person_email_text'))}
        {SITE.cards && line('shield', t('app.support.person_card'), t('app.support.person_card_text'))}
      </ul>
      <Button variant="secondary" data-testid="help-start" onClick={() => navigate('/support/new')}>
        <Glyph name="chat" size={16} />
        {t('app.support.start')}
      </Button>
    </Panel>
  );
}

/** Help (prototype Help): answers first in a search and by topic, then the person's conversations and how to reach us. */
function HelpHome() {
  const [query, setQuery] = useState('');
  const [topic, setTopic] = useState('');
  const list = topics();
  return (
    <>
      <section className="fw-help-hero" aria-labelledby="help-hero-title">
        <div className="fw-help-hero__in">
          <div>
            <p className="fw-help-hero__lbl">{t('app.support.hero_label')}</p>
            <h2 id="help-hero-title" className="fw-help-hero__big">
              {t('app.support.hero_title')}
            </h2>
            <p className="fw-help-hero__meta">{t('app.support.hero_text')}</p>
            <label className="fw-help-search">
              <Glyph name="search" size={18} />
              <input
                type="search"
                data-testid="help-search"
                value={query}
                placeholder={t('app.support.search_placeholder')}
                aria-label={t('app.support.search_label')}
                onChange={(e) => setQuery(e.target.value)}
              />
            </label>
          </div>
          <div className="fw-help-hero__thread" aria-hidden="true">
            <div className="fw-help-hero__att">
              <Glyph name="out" size={14} />
              {t('app.support.sample_payment')}
            </div>
            <div className="fw-help-hero__b fw-help-hero__b--me">
              <span>{t('app.support.sample_you')}</span>
              {t('app.support.sample_ask')}
            </div>
            <div className="fw-help-hero__b fw-help-hero__b--us">
              <span>{t('app.support.sample_us')}</span>
              {t('app.support.sample_answer')}
            </div>
            <div className="fw-help-hero__b fw-help-hero__b--me">{t('app.support.sample_thanks')}</div>
          </div>
        </div>
      </section>
      <div className="fw-help-topics" role="group" aria-label={t('app.support.topics')}>
        {list.map((tp) => (
          <button
            key={tp.id}
            type="button"
            className="fw-help-topic"
            aria-pressed={topic === tp.id}
            data-testid={`help-topic-${tp.id}`}
            onClick={() => setTopic(topic === tp.id ? '' : tp.id)}
          >
            <span className={`fw-doc-tile fw-help-topic__tile${tp.tone ? ` fw-doc-tile--${tp.tone}` : ''}`}>
              <Glyph name={tp.icon} size={18} />
            </span>
            <span className="fw-doc-row__text">
              <span className="fw-help-topic__n">{tp.label}</span>
              {tp.sub && <span className="fw-doc-row__sub">{tp.sub}</span>}
            </span>
          </button>
        ))}
      </div>
      <div className="fw-help-grid">
        <Panel
          title={t('app.support.questions')}
          padding="flush"
          className="fw-help-panel"
          headerEnd={
            topic ? (
              <button type="button" className="og-panel__link" onClick={() => setTopic('')}>
                {t('app.support.show_all')}
              </button>
            ) : undefined
          }
        >
          <Questions query={query} topic={topic} list={list} />
        </Panel>
        <div className="fw-help-stack">
          <Conversations />
          <Contact />
        </div>
      </div>
    </>
  );
}

export function SupportScreen() {
  const { id } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const isNew = location.pathname.endsWith('/support/new');
  const detail = isNew || Boolean(id);
  return (
    <>
      <PageHeader
        title={t('app.support.title')}
        subtitle={t('app.support.subtitle')}
        actions={
          <Button data-testid="ticket-new" onClick={() => navigate('/support/new')}>
            <Glyph name="chat" size={16} />
            {t('app.support.new_request')}
          </Button>
        }
      />
      {detail ? (
        <div className="fw-help-detail">
          <div className="fw-help-detail__list">
            <Conversations current={id} />
          </div>
          <div className="fw-help-detail__main">
            <Button variant="ghost" className="fw-split__back" onClick={() => navigate('/support')}>
              {t('app.support.back')}
            </Button>
            {isNew ? <NewTicket /> : id ? <Ticket id={id} /> : null}
          </div>
        </div>
      ) : (
        <HelpHome />
      )}
    </>
  );
}
