export const LEGAL_PAGES: string[];
export function disclosureKeys(keys: string[]): string[];
export function legalGaps(snapshot: unknown): string[];
export function legalGateMode(env: Record<string, string | undefined>): 'strict' | 'warn';
