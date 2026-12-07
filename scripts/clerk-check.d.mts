import type { HeadersPolicy } from './acceptance-headers.mjs';
export function isProduction(env: Record<string, string | undefined>): boolean;
export function clerkHost(key: string | undefined): string | null;
export function clerkConfigErrors(env: Record<string, string | undefined>): string[];
export function clerkHeaders(base: HeadersPolicy, env: Record<string, string | undefined>): HeadersPolicy;
