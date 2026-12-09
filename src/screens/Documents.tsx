import { useState } from 'react';
import { errorText } from '../api/errors';
import type { Account, RequiredDisclosure, Statement } from '../api/types';
import { Button, EmptyState, Notice, PageHeader, Panel } from '@ongem/design-system';
import { Select } from '../lib/Select';
import { Modal } from '../lib/ui';
import { useAsync } from '../lib/useAsync';
import { featureOn, useFeatures } from '../lib/features';
import { formatBankDate, formatMinor, formatPeriod } from '../lib/format';
import { t } from '../i18n';
import { useSession } from '../session';
import { ExportActivity } from './ExportActivity';
import {
  AcctLast4,
  Amt,
  Load,
  StatementUnavailable,
  statementAvailable,
  statementNotAvailable,
} from './common';
import { Glyph } from './glyphs';
import './documents.css';

/** One account's monthly statements as a panel of rows (prototype Statements: one panel per account). */
function AccountStatements({ account, onOpen }: { account: Account; onOpen(period: string): void }) {
  const { api } = useSession();
  const list = useAsync(() => api.statements(account.id), [api, account.id]);
  return (
    <li data-testid={`documents-account-${account.id}`}>
      <section className="fw-doc-panel" aria-labelledby={`stmt-${account.id}`}>
        <header className="fw-doc-panel__head">
          <h3 id={`stmt-${account.id}`} className="fw-doc-panel__title">
            <span className="fw-doc-tile fw-doc-tile--bank" aria-hidden="true">
              <Glyph name="bank" size={16} />
            </span>
            {account.name}
          </h3>
          <span className="fw-doc-panel__end">
            <AcctLast4 value={account.last4} />
          </span>
        </header>
        <Load state={list} label="statements">
          {(rows) =>
            rows.length ? (
              <ul className="fw-doc-rows">
                {rows.map((s) => (
                  <li key={s.period}>
                    {statementAvailable(s) ? (
                      <button
                        className="fw-doc-row"
                        data-testid={`documents-statement-${account.id}-${s.period}`}
                        onClick={() => onOpen(s.period)}
                      >
                        <span className="fw-doc-tile" aria-hidden="true">
                          <Glyph name="doc" size={16} />
                        </span>
                        <span className="fw-doc-row__text">
                          <span className="fw-doc-row__name">{formatPeriod(s.period)}</span>
                          <span className="fw-doc-row__sub">{t('app.documents.monthly')}</span>
                        </span>
                        <span className="fw-doc-row__go">
                          {t('app.documents.view')}
                          <Glyph name="chevr" size={16} />
                        </span>
                      </button>
                    ) : (
                      <div
                        className="fw-doc-row"
                        data-testid={`documents-statement-${account.id}-${s.period}`}
                      >
                        <span className="fw-doc-tile" aria-hidden="true">
                          <Glyph name="doc" size={16} />
                        </span>
                        <span className="fw-doc-row__text">
                          <span className="fw-doc-row__name">{formatPeriod(s.period)}</span>
                          <span className="fw-doc-row__sub">{t('app.statements.unavailable_text')}</span>
                        </span>
                        <span className="fw-doc-row__off">{t('app.statements.unavailable_label')}</span>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="fw-doc-empty">{t('app.documents.no_statements')}</p>
            )
          }
        </Load>
      </section>
    </li>
  );
}

/** A statement laid out as the page the bank prints: who and which account, the four totals, then the lines. */
function StatementView({
  open,
  onClose,
}: {
  open: { statement: Statement; account: Account } | null;
  onClose(): void;
}) {
  const s = open?.statement;
  const sum = (dir: string) =>
    (s?.transactions ?? []).filter((l) => l.direction === dir).reduce((n, l) => n + l.amount.amountMinor, 0);
  const currency = s?.opening.currency ?? '';
  return (
    <Modal
      open={Boolean(open)}
      title={t('app.accounts.statement_period', { period: formatPeriod(s?.period ?? '') })}
      onClose={onClose}
      closeLabel={t('app.common.close')}
    >
      {s && open && (
        <div className="fw-paper" data-testid="statement-view">
          <div className="fw-paper__head">
            <strong>{t('app.documents.paper_title')}</strong>
            <span>{formatPeriod(s.period)}</span>
          </div>
          <div className="fw-paper__who">
            <span>
              <small>{t('app.documents.account')}</small>
              {open.account.name} <AcctLast4 value={open.account.last4} />
            </span>
          </div>
          <dl className="fw-paper__sum">
            <div>
              <dt>{t('app.accounts.opening_balance')}</dt>
              <dd>
                <Amt value={s.opening} />
              </dd>
            </div>
            <div>
              <dt>{t('app.documents.money_in')}</dt>
              <dd>
                <Amt value={{ amountMinor: sum('CREDIT'), currency }} />
              </dd>
            </div>
            <div>
              <dt>{t('app.documents.money_out')}</dt>
              <dd>
                <Amt value={{ amountMinor: sum('DEBIT'), currency }} />
              </dd>
            </div>
            <div>
              <dt>{t('app.accounts.closing_balance')}</dt>
              <dd>
                <Amt value={s.closing} />
              </dd>
            </div>
          </dl>
          <table className="fw-paper__lines">
            <caption className="og-visually-hidden">{t('app.accounts.statement_lines')}</caption>
            <thead>
              <tr>
                <th scope="col">{t('app.accounts.col_date')}</th>
                <th scope="col">{t('app.accounts.col_in_or_out')}</th>
                <th scope="col" className="is-end">
                  {t('app.accounts.col_amount')}
                </th>
              </tr>
            </thead>
            <tbody>
              {s.transactions.length ? (
                s.transactions.map((l, i) => (
                  <tr key={i}>
                    <td>{l.date ? formatBankDate(l.date) : ''}</td>
                    <td>{t(l.direction === 'CREDIT' ? 'app.accounts.in' : 'app.accounts.out')}</td>
                    <td className={`is-end${l.direction === 'CREDIT' ? ' is-in' : ''}`}>
                      <span data-mask="">{formatMinor(l.amount)}</span>
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={3}>{t('app.documents.no_lines')}</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
    </Modal>
  );
}

function Disclosures() {
  const { api } = useSession();
  const list = useAsync(() => api.requiredDisclosures(), [api]);
  const [open, setOpen] = useState<{ d: RequiredDisclosure; text: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const read = (d: RequiredDisclosure) => {
    setError(null);
    api.disclosureText(d.versionId).then(
      (doc) => setOpen({ d, text: doc.text }),
      (e: unknown) => setError(errorText(e)),
    );
  };
  return (
    <Panel title={t('app.documents.disclosures')} padding="flush" data-testid="documents-disclosures">
      <Load state={list} label="disclosures">
        {(rows) =>
          rows.length ? (
            <ul className="fw-doc-rows">
              {rows.map((d) => (
                <li key={d.versionId} className="fw-doc-row fw-doc-row--static">
                  <span className="fw-doc-tile fw-doc-tile--violet" aria-hidden="true">
                    <Glyph name="shield" size={16} />
                  </span>
                  <span className="fw-doc-row__text">
                    <span className="fw-doc-row__name">{d.title}</span>
                    <span className="fw-doc-row__sub">
                      {t('app.documents.version', { version: d.version })}
                    </span>
                  </span>
                  <Button
                    variant="secondary"
                    size="sm"
                    data-testid={`documents-disclosure-${d.versionId}`}
                    onClick={() => read(d)}
                  >
                    {t('app.documents.read')}
                  </Button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="fw-doc-empty">{t('app.documents.no_disclosures')}</p>
          )
        }
      </Load>
      {error && <Notice status="failure">{error}</Notice>}
      <Modal
        open={Boolean(open)}
        title={open?.d.title ?? ''}
        onClose={() => setOpen(null)}
        closeLabel={t('app.common.close')}
      >
        <p className="fw-doc-text" data-testid="documents-disclosure-text">
          {open?.text}
        </p>
      </Modal>
    </Panel>
  );
}

/**
 * Documents (OG-035 R7): statements by account, the accounting exports of a picked account (OG-024) and the agreements
 * and disclosures the company was shown. Laid out as the prototype's Statements: one panel per account, the exports and
 * agreements beside them on a wide screen.
 */
export function DocumentsScreen() {
  const { api } = useSession();
  const accounts = useAsync(() => api.accounts(), [api]);
  const [picked, setPicked] = useState<string | null>(null);
  const [statement, setStatement] = useState<{ statement: Statement; account: Account } | null>(null);
  const [statementError, setStatementError] = useState<string | null>(null);
  const [statementMissing, setStatementMissing] = useState(false);
  const flags = useFeatures();
  const openStatement = (account: Account, period: string) => {
    setStatementError(null);
    setStatementMissing(false);
    api.statement(account.id, period).then(
      (s) => setStatement({ statement: s, account }),
      (e: unknown) =>
        statementNotAvailable(e) ? setStatementMissing(true) : setStatementError(errorText(e)),
    );
  };
  return (
    <>
      <PageHeader title={t('app.documents.title')} subtitle={t('app.documents.subtitle')} />
      <div className="fw-docs-page">
        <Load state={accounts} label="accounts">
          {(list) => {
            const account = list.find((a) => a.id === picked) ?? list[0];
            return list.length ? (
              <>
                {featureOn('statements', flags) && (
                  <section
                    className="fw-docs-page__main"
                    data-testid="documents-statements"
                    aria-labelledby="documents-statements-title"
                  >
                    <h2 id="documents-statements-title" className="og-visually-hidden">
                      {t('app.documents.statements')}
                    </h2>
                    <ul className="fw-doc-panels">
                      {list.map((a) => (
                        <AccountStatements key={a.id} account={a} onOpen={(p) => openStatement(a, p)} />
                      ))}
                    </ul>
                    {statementError && <Notice status="failure">{statementError}</Notice>}
                    {statementMissing && <StatementUnavailable />}
                  </section>
                )}
                <section
                  className="fw-docs__exports fw-docs-page__exports"
                  data-testid="documents-exports"
                  aria-label={t('app.documents.exports')}
                  hidden={!featureOn('exports', flags)}
                >
                  {account && featureOn('exports', flags) && (
                    <ExportActivity
                      key={account.id}
                      accountId={account.id}
                      picker={
                        list.length > 1 && (
                          <label className="fw-docs__pick">
                            <span>{t('app.documents.account')}</span>
                            <Select
                              aria-label={t('app.documents.account')}
                              data-testid="documents-export-account"
                              value={account.id}
                              onChange={setPicked}
                              options={list.map((a) => ({ value: a.id, label: a.name }))}
                            />
                          </label>
                        )
                      }
                    />
                  )}
                </section>
              </>
            ) : (
              <div className="fw-docs-page__main">
                <EmptyState title={t('app.documents.statements')}>
                  {t('app.documents.no_accounts')}
                </EmptyState>
              </div>
            );
          }}
        </Load>
        <div className="fw-docs-page__agree">
          <Disclosures />
        </div>
      </div>
      <StatementView open={statement} onClose={() => setStatement(null)} />
    </>
  );
}
