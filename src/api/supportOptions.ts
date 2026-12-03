// content-check: data
import type { SupportOptions } from './types';

/** The default support policy's lists (ongem-core `support.triage_policy`, OG-114); the live API answers the one in force. */
export const DEFAULT_SUPPORT_OPTIONS: SupportOptions = {
  categories: ['PAYMENT', 'CARD', 'ACCOUNT', 'ONBOARDING', 'DISPUTE', 'OTHER'],
  journeys: [
    'sign_in',
    'onboarding_application',
    'onboarding_documents',
    'account_balance',
    'account_statements',
    'payment_send',
    'payment_receive',
    'internal_transfer',
    'recipients',
    'card_issue',
    'card_spend',
    'card_controls',
    'disputes',
    'team_access',
    'billing',
    'notifications',
    'assistant',
    'other',
  ],
};
