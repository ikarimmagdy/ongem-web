import { useEffect, type ReactNode } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Permission } from '../api/client';
import { onPlanRefusal, planRefusalText, planWord, type PlanRefusal } from '../api/errors';
import { Button, Card, PageHeader } from '@ongem/design-system';
import { Modal } from '../lib/ui';
import { t } from '../i18n';
import { useSession } from '../session';
import { plansOf } from './api';
import {
  dismissUpgrade,
  PLAN_PATH,
  planGate,
  raiseUpgrade,
  resetPlan,
  setSubscription,
  usePlan,
} from './state';

/**
 * OG-106: reads the company's subscription once per company for the menu, the page gates and the upgrade prompt.
 * 404 `plans_not_offered`, the 404 of an older core and any other failure all leave it unset, without an error: then
 * nothing of plans shows and nothing is gated.
 */
export function PlanLoader() {
  const { api, can, permissions } = useSession();
  const asks = can(Permission.ACCOUNT_VIEW);
  // Before the person's permissions are read there is no answer yet, so nothing is asked on a guess (D9).
  const settled = permissions.size > 0;
  useEffect(() => {
    let alive = true;
    // A person who cannot read the plan has nothing gated by it (D9: the screens wait for this answer).
    if (!asks) {
      if (settled) setSubscription(null);
    } else
      plansOf(api)
        .subscription()
        .then(
          (s) => alive && setSubscription(s),
          () => alive && setSubscription(null),
        );
    return () => {
      alive = false;
      resetPlan();
    };
  }, [api, asks, settled]);
  return null;
}

/** The words of an upgrade prompt: what the plan leaves out or which limit was reached, and who can change it. */
function useUpgradeWords(refusal: PlanRefusal | null) {
  const { subscription } = usePlan();
  const title =
    refusal?.reason === 'feature'
      ? subscription?.features.find((f) => f.key === refusal.feature)?.title
      : refusal?.reason === 'allowance'
        ? subscription?.usage.find((u) => u.allowance === refusal.allowance)?.title
        : null;
  const plan = refusal?.plan && subscription?.plan.key === refusal.plan ? subscription.plan.name : null;
  return {
    heading:
      refusal?.reason === 'allowance'
        ? t('app.plan.upgrade.title_limit')
        : t('app.plan.upgrade.title_feature'),
    text: planRefusalText(refusal, title),
    plan: plan ? t('app.plan.upgrade.current', { plan }) : null,
    next:
      subscription && !subscription.canManage
        ? t('app.plan.upgrade.ask_owner')
        : refusal?.reason === 'allowance'
          ? t('app.plan.upgrade.next_limit')
          : t('app.plan.upgrade.next_feature'),
  };
}

/**
 * The one upgrade prompt of the app (OG-106 R13): the API client reports every action refused with 403
 * `plan_upgrade_required`, whichever screen made the call, and this dialog says what the plan does not include or
 * which limit was reached, with the way to the plan page.
 */
export function UpgradePrompt() {
  const { prompt, promptOpen } = usePlan();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const words = useUpgradeWords(prompt);
  useEffect(() => onPlanRefusal(raiseUpgrade), []);
  // A prompt belongs to the page whose action was refused.
  useEffect(() => dismissUpgrade, [pathname]);
  return (
    <Modal
      open={promptOpen}
      title={<span data-testid="upgrade-title">{words.heading}</span>}
      onClose={dismissUpgrade}
      footer={
        <>
          <Button variant="secondary" onClick={dismissUpgrade}>
            {t('app.plan.upgrade.not_now')}
          </Button>
          <Button
            data-testid="upgrade-see-plans"
            onClick={() => {
              dismissUpgrade();
              navigate(PLAN_PATH);
            }}
          >
            {t('app.plan.upgrade.see_plans')}
          </Button>
        </>
      }
    >
      <div data-testid="upgrade-prompt">
        <p>{words.text}</p>
        {words.plan && <p className="fw-hint">{words.plan}</p>}
        <p>{words.next}</p>
      </div>
    </Modal>
  );
}

/** The same prompt in the page, where a page or a read of a feature the plan does not include would have been. */
export function UpgradePanel({ refusal, title }: { refusal: PlanRefusal | null; title?: ReactNode }) {
  const words = useUpgradeWords(refusal);
  return (
    <Card title={title ?? words.heading} className="fw-upgrade" data-testid="upgrade-panel">
      <p>{words.text}</p>
      {words.plan && <p className="fw-hint">{words.plan}</p>}
      <p>{words.next}</p>
      <div className="fw-actions">
        <Link to={PLAN_PATH} className="og-btn og-btn--primary og-btn--md" data-testid="upgrade-panel-plans">
          {t('app.plan.upgrade.see_plans')}
        </Link>
      </div>
    </Card>
  );
}

/**
 * OG-106: a page of a feature the company's plan does not include is not hidden (a brand flag hides, a plan sells):
 * its menu entry stays and the page shows the upgrade prompt in place of its content, before it asks the API.
 */
export function PlanGate({ children }: { children: ReactNode }) {
  const { subscription } = usePlan();
  const { pathname } = useLocation();
  const feature = planGate(pathname, subscription);
  if (!feature) return <>{children}</>;
  const name = planWord('feature', feature, subscription?.features.find((f) => f.key === feature)?.title);
  return (
    <>
      <PageHeader title={name} />
      <UpgradePanel refusal={{ reason: 'feature', feature, plan: subscription?.plan.key ?? null }} />
    </>
  );
}
