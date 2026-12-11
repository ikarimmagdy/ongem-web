import { useEffect, useRef, useState } from 'react';
import { StatusBadge } from '../status/StatusBadge';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ApiError, errorText } from '../api/errors';
import { ActivateCard, AppOnlyNote, CancelCard, CardLimitsPanel } from '../uae/CardActions';
import {
  Button,
  CardFace,
  EmptyState,
  Field,
  Notice,
  PageHeader,
  Panel,
  type CardFaceProps,
} from '@ongem/design-system';
import type { Card as CardModel, CardPage } from '../api/types';
import { t } from '../i18n';
import { REGION_CONFIG } from '../region';
import { useAsync } from '../lib/useAsync';
import { featureOn } from '../lib/features';
import { Modal } from '../lib/ui';
import { Select } from '../lib/Select';
import { Permission } from '../api/client';
import { IS_AE } from '../region';
import { useDrafts } from '../assistant/drafts';
import { useSession } from '../session';
import type { CardWidgetKind, CardWidgetSession } from '../api/types';
import { CardWidget } from './CardWidget';
import { HeroBand, HeroStat, LineIcon, Load, SetRow, human } from './common';
import './cards.css';
import { FAN } from './cardFan';

const WIDGET_LABELS: Record<CardWidgetKind, string> = {
  REVEAL: 'app.cards.widget_reveal',
  GET_PIN: 'app.cards.widget_get_pin',
  SET_PIN: 'app.cards.widget_set_pin',
  ACTIVATE: 'app.cards.widget_activate',
};

/** One card face for a card (FA-001): the brand's card gradient for virtual cards, white for physical ones, frost when frozen. */
function faceOf(c: CardModel): CardFaceProps {
  return {
    last4: c.last4,
    holder: c.holderName,
    kind: human(c.form),
    base: c.form === 'PHYSICAL' ? 'white' : 'brand',
    frozen: c.state === 'FROZEN',
    frozenLabel: human('FROZEN'),
    status: c.state === 'ACTIVE' || c.state === 'FROZEN' ? undefined : human(c.state),
  };
}

/** The bank's card details close on their own after a minute (FA-003). */
const WIDGET_OPEN_MS = 60_000;

function CardDetail({ id, onListChanged }: { id: string; onListChanged?(): void }) {
  const { api } = useSession();
  const navigate = useNavigate();
  const drafts = useDrafts();
  const [n, setN] = useState(0);
  const card = useAsync(() => api.card(id), [api, id, n]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inFlight = useRef(false);
  const [widget, setWidget] = useState<CardWidgetSession | null>(null);
  const [opening, setOpening] = useState<CardWidgetKind | null>(null);
  // OG-022 T23: the bank's processor shows card details and the PIN in the app only; the web keeps the last four.
  const [appOnly, setAppOnly] = useState(false);
  const openWidget = async (kind: CardWidgetKind) => {
    if (opening) return;
    setOpening(kind);
    setError(null);
    setWidget(null);
    try {
      setWidget(await api.cardWidget(id, kind));
    } catch (e) {
      if (e instanceof ApiError && e.code === 'card_details_app_only') setAppOnly(true);
      else setError(errorText(e));
    } finally {
      setOpening(null);
    }
  };
  useEffect(() => {
    if (!widget) return;
    const timer = window.setTimeout(() => setWidget(null), WIDGET_OPEN_MS);
    return () => window.clearTimeout(timer);
  }, [widget]);
  const toggle = async (frozen: boolean) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError(null);
    try {
      await api.setCardFrozen(id, frozen);
      await drafts.done([frozen ? 'CARD_FREEZE' : 'CARD_UNFREEZE'], id, { cardId: id });
      setN((x) => x + 1);
      onListChanged?.();
    } catch (e) {
      setError(errorText(e));
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };
  const account = useAsync(() => api.accounts(), [api]);
  return (
    <Load state={card} label="card">
      {(c) => {
        const from =
          account.status === 'success' ? account.data.find((a) => a.id === c.fundingAccountId) : undefined;
        return (
          <div className="fw-grid2 fw-cards__detail">
            <div className="fw-stack">
              <Panel className="fw-cards__sel" data-testid="card-detail" aria-label={t('app.cards.card')}>
                <div className="fw-cards__selbody">
                  <div className="fw-cards__face">
                    <CardFace {...faceOf(c)} size="lg" />
                  </div>
                  <div className="fw-cards__state">
                    <StatusBadge
                      domain="card"
                      state={c.state}
                      label={<span data-testid="card-state">{human(c.state)}</span>}
                    />
                    <p className="fw-cards__holder">{c.holderName}</p>
                    <p className="fw-cards__last4" data-mask="">
                      {t('app.cards.ending', { last4: c.last4 })}
                    </p>
                  </div>
                </div>
                {error && <Notice status="failure">{error}</Notice>}
                {appOnly && <AppOnlyNote last4={c.last4} />}
                {c.activationRequired && (
                  <ActivateCard
                    card={c}
                    onDone={() => {
                      setN((x) => x + 1);
                      onListChanged?.();
                    }}
                  />
                )}
                {widget && (
                  <CardWidget
                    key={`${widget.kind}-${widget.expiresAt}`}
                    session={widget}
                    onClose={() => setWidget(null)}
                  />
                )}
                <div className="fw-cards__actions" data-testid="card-widget-actions" hidden={Boolean(widget)}>
                  {(appOnly
                    ? []
                    : c.state === 'ACTIVE' || c.state === 'FROZEN'
                      ? (['REVEAL', 'GET_PIN', 'SET_PIN'] as const)
                      : c.state === 'PENDING' && !c.activationRequired && REGION_CONFIG.cardWidgetActivation
                        ? (['ACTIVATE'] as const)
                        : []
                  ).map((k) => (
                    <Button
                      key={k}
                      variant={k === 'ACTIVATE' ? 'primary' : 'secondary'}
                      data-testid={`card-widget-${k.toLowerCase()}`}
                      disabled={opening !== null}
                      onClick={() => void openWidget(k)}
                    >
                      {k === 'REVEAL' && <LineIcon name="eye" size={16} />}
                      {k !== 'REVEAL' && k !== 'ACTIVATE' && <LineIcon name="key" size={16} />}
                      {t(WIDGET_LABELS[k])}
                    </Button>
                  ))}
                </div>
                <div className="fw-cards__actions">
                  {c.state === 'ACTIVE' && (
                    <Button
                      variant="secondary"
                      data-testid="card-freeze"
                      disabled={busy}
                      onClick={() => void toggle(true)}
                    >
                      <LineIcon name="snow" size={16} />
                      {t('app.cards.freeze')}
                    </Button>
                  )}
                  {c.state === 'FROZEN' && (
                    <Button data-testid="card-unfreeze" disabled={busy} onClick={() => void toggle(false)}>
                      <LineIcon name="snow" size={16} />
                      {t('app.cards.unfreeze')}
                    </Button>
                  )}
                  <Button
                    variant="ghost"
                    data-testid="card-dispute"
                    onClick={() => navigate(`/support/new?category=DISPUTE&card=${encodeURIComponent(c.id)}`)}
                  >
                    {t('app.cards.dispute')}
                  </Button>
                  <CancelCard
                    card={c}
                    onDone={() => {
                      setN((x) => x + 1);
                      onListChanged?.();
                    }}
                  />
                </div>
              </Panel>
            </div>
            <div className="fw-stack">
              <Panel title={t('app.cards.about')} padding="flush" className="fw-xpanel">
                <div className="fw-setrows">
                  <SetRow icon="user" title={t('app.cards.cardholder')} end={c.holderName} />
                  <SetRow icon="card" tone="blue" title={t('app.cards.type')} end={human(c.form)} />
                  <SetRow
                    icon="bank"
                    tone="mint"
                    title={t('app.cards.paid_from')}
                    end={
                      from ? (
                        <span data-mask="">
                          {from.name}
                          {from.last4 ? ` •• ${from.last4}` : ''}
                        </span>
                      ) : (
                        '…'
                      )
                    }
                  />
                  <SetRow
                    icon="lock"
                    tone="neutral"
                    title={t('app.cards.secure_view')}
                    sub={t('app.cards.secure_view_note')}
                  />
                </div>
              </Panel>
              <CardLimitsPanel card={c} />
              <Panel className="fw-cards__tip">
                <SetRow icon="shield" title={t('app.cards.tip_title')} sub={t('app.cards.tip_text')} />
              </Panel>
            </div>
          </div>
        );
      }}
    </Load>
  );
}

/**
 * OG-013-R1 (walkthrough 12 Dec D2): a founder with card:issue issues a virtual card for one of the company's owners,
 * paid from one of its accounts, confirmed with the second factor. The UAE bank's cards come through the team (its own
 * flow), so this is offered where the bank issues virtual cards to the founder.
 */
function IssueCardButton({ onIssued }: { onIssued(card: CardModel): void }) {
  const { api, can } = useSession();
  const [open, setOpen] = useState(false);
  const [ownerId, setOwnerId] = useState('');
  const [accountId, setAccountId] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const owners = useAsync(() => (open ? api.cardCandidates() : Promise.resolve([])), [api, open]);
  const accounts = useAsync(() => (open ? api.accounts() : Promise.resolve([])), [api, open]);
  if (IS_AE || !featureOn('cards') || !can(Permission.CARD_ISSUE)) return null;
  const ownerList = owners.status === 'success' ? owners.data : [];
  const accountList = accounts.status === 'success' ? accounts.data : [];
  const owner = ownerId || (ownerList.length === 1 ? (ownerList[0]?.ownerId ?? '') : '');
  const close = () => {
    setOpen(false);
    setError(null);
  };
  const issue = async () => {
    setBusy(true);
    setError(null);
    try {
      const card = await api.issueCard({ ownerId: owner, fundingAccountId: accountId });
      close();
      onIssued(card);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <Button data-testid="card-issue" onClick={() => setOpen(true)}>
        {t('app.cards.issue')}
      </Button>
      <Modal
        open={open}
        title={t('app.cards.issue_title')}
        onClose={close}
        footer={
          <>
            <Button variant="secondary" onClick={close} disabled={busy}>
              {t('app.uae.cancel')}
            </Button>
            <Button
              data-testid="card-issue-confirm"
              disabled={!owner || !accountId || busy}
              onClick={() => void issue()}
            >
              {t('app.cards.issue_confirm')}
            </Button>
          </>
        }
      >
        <p>{t('app.cards.issue_text')}</p>
        <Field label={t('app.cards.cardholder')}>
          <Select
            data-testid="card-issue-owner"
            value={owner}
            onChange={setOwnerId}
            options={[
              { value: '', label: t('app.cards.issue_choose_owner') },
              ...ownerList.map((o) => ({ value: o.ownerId, label: o.name })),
            ]}
          />
        </Field>
        <Field label={t('app.cards.paid_from')}>
          <Select
            data-testid="card-issue-account"
            data-mask=""
            value={accountId}
            onChange={setAccountId}
            options={[
              { value: '', label: t('app.cards.issue_choose_account') },
              ...accountList.map((a) => ({
                value: a.id,
                label: t('app.payments.form.account_ending', { name: a.name, last4: a.last4 ?? '' }),
              })),
            ]}
          />
        </Field>
        {error && (
          <Notice status="failure">
            <span data-testid="card-issue-error">{error}</span>
          </Notice>
        )}
      </Modal>
    </>
  );
}

export function CardsScreen() {
  const { api } = useSession();
  const { id } = useParams();
  const navigate = useNavigate();
  const [version, setVersion] = useState(0);
  const list = useAsync(() => api.cards(), [api, version]);
  // After a freeze the list is read again; the last one stays on screen meanwhile, so the opened card is not redrawn.
  const last = useRef<CardPage | null>(null);
  if (list.status === 'success') last.current = list.data;
  const shown: typeof list =
    list.status !== 'success' && last.current
      ? { status: 'success', data: last.current, reload: list.reload }
      : list;
  // The prototype shows the chosen card under the list at every width; the first card is chosen until one is picked.
  const items = shown.status === 'success' ? shown.data.items : [];
  const selected = id ?? items[0]?.id;
  const count = (state: string) => items.filter((c) => c.state === state).length;
  return (
    <div className="fw-cards">
      <PageHeader
        title={t('app.cards.title')}
        subtitle={t('app.cards.subtitle')}
        actions={
          <IssueCardButton
            onIssued={(c) => {
              setVersion((x) => x + 1);
              navigate(`/cards/${c.id}`);
            }}
          />
        }
      />
      <Load state={shown} label="cards">
        {(page) =>
          page.items.length ? (
            <>
              <HeroBand
                className="fw-cards__hero"
                testId="cards-hero"
                label={t('app.cards.hero_label')}
                figure={<span data-testid="cards-count">{page.items.length}</span>}
                meta={t('app.cards.hero_meta')}
                stats={
                  <>
                    <HeroStat tone="success" count={count('ACTIVE')}>
                      {human('ACTIVE')}
                    </HeroStat>
                    <HeroStat tone="info" count={count('FROZEN')}>
                      {human('FROZEN')}
                    </HeroStat>
                    <HeroStat tone="pending" count={count('PENDING')}>
                      {t('app.cards.not_activated')}
                    </HeroStat>
                  </>
                }
                aside={
                  <div className="fw-cards__fan" aria-hidden="true">
                    {page.items.slice(0, 3).map((c, i, all) => (
                      <div
                        key={c.id}
                        className="fw-cards__fancard"
                        style={{
                          transform: all.length === 1 ? FAN[1] : FAN[all.length === 2 ? i * 2 : i],
                          zIndex: i + 1,
                        }}
                      >
                        <CardFace {...faceOf(c)} size="sm" />
                      </div>
                    ))}
                  </div>
                }
              />
              <ul
                className="fw-card-tiles fw-cards__thumbs"
                data-testid="cards-list"
                aria-label={t('app.cards.choose')}
              >
                {page.items.map((c) => (
                  <li key={c.id}>
                    <button
                      className="fw-card-tile fw-cards__thumb"
                      data-testid={`card-${c.id}`}
                      aria-current={c.id === selected ? 'true' : undefined}
                      onClick={() => navigate(`/cards/${c.id}`)}
                    >
                      <CardFace {...faceOf(c)} size="sm" selected={c.id === selected} />
                      <span className="fw-cards__meta">
                        <span className="fw-cards__name">{c.holderName}</span>
                        <span className="fw-cards__digits" data-mask="">
                          •• {c.last4}
                        </span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
              {selected && <CardDetail id={selected} onListChanged={() => setVersion((x) => x + 1)} />}
            </>
          ) : (
            <EmptyState
              title={t('app.cards.empty_title')}
              action={
                featureOn('support') ? (
                  <Link
                    className="og-btn og-btn--secondary og-btn--md"
                    to="/support/new"
                    data-testid="cards-ask"
                  >
                    {t('app.cards.empty_ask')}
                  </Link>
                ) : undefined
              }
            >
              {t('app.cards.empty_text')}
            </EmptyState>
          )
        }
      </Load>
    </div>
  );
}
