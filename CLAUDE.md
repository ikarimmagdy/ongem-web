# ongem-web: project brain

OnGem's founder web app (OG-030, ADR-0041, ADR-0045): the same features as the founder mobile app (ongem-app) in the
browser, on the same customer API and the console's theme tokens. Founders sign in with Clerk's customer instance (never
the ops instance); until its key exists the app runs in demo mode on sample data. It must never store a token, a full
account or identity number or a balance in the browser, never use a Clerk secret key, and never hard-code a colour, font
or radius.

Workspace rules live in the OnGem workspace `Career/Others/other-1/` (WS): `constitution/`, `docs/adr/`, the spec
`ongem-engineering/specs/OG-030-founder-web-app/` and, for the assistant and recording, `OG-031-...`.

## Tech stack

- ongem-admin's stack and versions: Vite 8, React 18, TypeScript strict, React Router 7, Vitest 5, the shared design system
  `@ongem/design-system` (git dependency pinned to a tag, v1.3.0 since 3 Dec 2026), Clerk `@clerk/react`, Vitest and
  Testing Library, ESLint 9, Prettier, Playwright with axe. Pinned versions (`.npmrc` save-exact).

## Where things live

| Path              | What                                                                                                                                                                                                                                                             |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/api/`        | `OnGemApi` (call for call as ongem-app's `OnGemApi.kt`), `live.ts` (bearer, Idempotency-Key, 401 refresh, reverification retry), `demo.ts` and `demoData.ts` (ongem-app's demo), `paths.ts`, `openapi-paths.json` (`npm run api:paths -- <openapi.json or URL>`) |
| `src/session.tsx` | Demo or live mode, role permissions, the demo step-up dialog                                                                                                                                                                                                     |
| `src/screens/`    | Home, Accounts (statements), Payments, Recipients, Cards, Onboarding, Support, Settings                                                                                                                                                                          |
| `src/test/`       | Component tests (`*.test.tsx`) and Playwright e2e (`*.e2e.ts`)                                                                                                                                                                                                   |

## Commands

- `source ~/.nvm/nvm.sh && nvm use 22`
- `npm run dev` (port 5190), `npm run build`, `npm run preview` (port 5190; `/api-dev` proxies to api-dev.ongem.com)
- `npm run lint`, `npm run typecheck`, `npm test`, `npm run e2e` (against `E2E_BASE_URL`, default the local preview)
- Content (OG-033): `npm run build` pulls the content snapshot from the region's API (`ONGEM_CONTENT_API` overrides)
  and stops if it cannot; `npm run content:snapshot [-- --region ae]` turns the seed into a snapshot file for
  `npm run build -- --content-snapshot content-snapshot.<region>.json` (CI). `npm run content:check` finds authored text.
- Config: `VITE_CLERK_PUBLISHABLE_KEY` (customer instance publishable key; blank means demo only), `VITE_API_BASE_URL`.
- Region (OG-022 R18): `VITE_REGION` is `US` (default) or `AE`. AE build: `VITE_REGION=AE npm run build -- --outDir dist-uae`
  (`scripts/build.mjs` passes `--outDir` to the client build and the prerender). AE shows UAE content only: no US bank,
  BaaS or partner names, AED, UAE IBANs, Aani and UAEFTS, Emirates ID or passport, a licensed UAE bank (never named).

## Rules for this repo

- No words in code (OG-033, ADR-0051): every text is a content entry read with `t('key', { name })`, `tn`, `tList`,
  `<T k>` or `<Md k>` from `src/i18n`, never at module load. A new text is a new key in `content-seed/<region>/<channel>.json`
  (`web.` public, `app.` signed in, `blog.`, `faq.`; `legal.` is written by legal) with `en`, `ar`, a description and
  its placeholders. `scripts/check-content.mjs` (test AC-R1.1) fails on authored text; sample data files start with
  `// content-check: data`.
- Copy: plain English, money as US$1,250.00 (AED 1,250.00 in AE) from minor units (`formatMinor`), Latin digits in
  Arabic too, dates as 20 Oct 2026 (Arabic month names in Arabic), no em or en dashes.
- Arabic is right to left: use start and end (logical) CSS properties, never left or right.
- Region differences are data: `src/region.ts` (`REGION_CONFIG`, its words are content keys) and each region's seed.
  Never name a US partner or bank in the AE seed (test AC-R12.2).
- No hex, rgb, font family or radius literals outside the theme (`src/test/no-literals.test.ts`).
- Every screen has loading, empty, error and success states. Test names carry the spec's AC ids.

## Git

- Identity: Karim Magdy <ikarimmagdy@gmail.com> (`.claude/git-identity`; `git config core.hooksPath .githooks`).
- Branch `develop` (main is production). `origin` fetches GenZone-LLC/ongem-web and pushes to both GenZone-LLC/ongem-web
  and ikarimmagdy/ongem-web (remote `personal`); first pushed 2026-11-12. No AI references in commits.

## Change log

- 2026-10-31: created for OG-030 from ongem-admin's stack and the project template.
- 2026-10-31: OG-031 assistant widget (`src/assistant/`: reads and drafts only; Review opens the normal screen prefilled and
  the screen's own action, with step-up, confirms the draft), recording (`src/recording/`: SCREEN and ACTION events and
  rrweb, masked at capture with `[data-mask]` and `maskAllInputs`; demo mode keeps events in memory) and the privacy line.
  Mark any element showing money, an account number or an identity value with `data-mask`.
- 2026-10-31: review fixes (report `ongem-engineering/outputs/review/2026-10-31-ongem-web.md`): `security-headers.json` is
  the CloudFront response headers policy (CSP and security headers) that ongem-infra applies; `npm run preview` serves the
  same headers so e2e runs under the CSP. rrweb masks every text node (`maskNodeText`), API calls send no cookies.
- 2026-10-31: cross-repo follow-ups: every customer call carries `X-Device-Id` (`src/api/device.ts`: a P-256 key made by
  WebCrypto with a non-exportable private key, kept per person in IndexedDB, bound by a signed challenge on each start;
  a revoked device drops its key), 409 `idempotency_in_progress` is retried with backoff and the same key, draft, step-up
  and permission refusals have their own copy, and the demo assistant drafts `TICKET_REPLY` as ongem-core's stub does.
- 2026-11-01: first screen prerendered (PERF-WEB-04): `npm run build` ends with `scripts/prerender.mjs`, which renders
  `src/prerender.tsx` (the sign-in screen, default theme variables on `<html>`) into `dist/index.html`; `main.tsx`
  renders over it. A build without `VITE_CLERK_PUBLISHABLE_KEY` never bundles Clerk (`src/auth/key.ts`). The signed-in
  chunk is prefetched 1.5 s after load. `node scripts/lcp-probe.mjs [url] [runs]` measures cold FCP, LCP and CLS at
  phone width on a throttled connection.
- 2026-11-02: card widgets (Synctera widgets, WS `docs/synctera/cards.md` s6): `src/screens/CardWidget.tsx` loads the
  bank's widget script (assets or assets-sandbox only) and renders its element in a `data-block` host, so rrweb records
  neither the frame nor the token; `security-headers.json` allows both asset hosts in script-src and frame-src and the
  asset and API hosts in connect-src. Home greets the founder and shows the company and the bank identity state; the
  assistant's tool line is `src/assistant/readLabel.ts` words, never a raw tool name.
- 2026-11-03: screen recording off (G-156, Karim: not needed): `RECORDING_ENABLED` in `src/recording/Recorder.tsx` is
  the one switch, false; the shell does not mount the Recorder, so nothing reaches /v1/recording. CI
  (`.github/workflows/ci.yml`, as ongem-admin's) runs lint, typecheck, tests, build and OSV-Scanner failing on high and
  critical (G-125); it runs once the GitHub remote exists.
- 2026-11-03: founder features from ongem-core 2da3ccf, f606441 and 31d24a4. ID capture (G-111) on Onboarding while the
  bank is checking: in this browser (the bank's capture link, https only, opens in a new tab, never kept) or a text
  message, then the session's stage polled. Add money (G-40, `src/screens/TopUp.tsx`, /payments/top-up): accounts at
  other banks (typed in, verified by the bank), top-ups by ACH debit, and Approve or Decline on a payment waiting for a
  second person (`payment:approve`). Scheduled payments (G-120, `src/screens/Schedules.tsx`, /payments/schedules): ACH
  only (Q-128), create, pause, resume, cancel, next payment date and the runs; bank dates go through `src/lib/schedule.ts`
  (`formatDay` never shifts a day by time zone).
- 2026-11-08: OG-022 T9, region build switch (R18): `VITE_REGION=AE` gives the UAE founder web. `src/region.ts` holds
  currency, bank time (Asia/Dubai, GST), rails (Aani, UAEFTS, book), owner ID types, IBAN masking and limits;
  `public/content.ae.ts` and `api/demoData.ae.ts` hold the AE copy and demo (Dune Trading LLC, AED); `public/blog/ae/` is
  the AE blog (US-only posts left out). AE leaves out the US-recorded screenshots, gallery and videos (the vite plugin
  drops `videos/` and unreferenced images) and allows no card widget host. Tests `region-ae.test.tsx` (AC-R18.1, grep of
  rendered pages for US names) and `region-us.test.tsx` (AC-R18.2); the US prerendered home is byte-identical to before.
- 2026-11-08: OG-033 T4 and OG-022 T4. Every text is a content entry (`src/i18n`): the build's snapshot of the public
  channels (`virtual:ongem-content`, Arabic in its own chunk) and, on load, the API's newer texts by ETag, cached in
  localStorage by version. `content-seed/us|ae/` holds today's texts in English and Arabic (the words of `content.ts`,
  `content.ae.ts` and the blog markdown are gone). Language switch (English, العربية) in the header and in Settings
  (PUT /v1/me/preferences); Arabic sets `<html lang="ar" dir="rtl">` and uses IBM Plex Sans Arabic after the brand
  faces. Legal pages at `/legal/<slug>` from the `legal` channel. After sign-in banking calls move to whereami's
  `apiBaseUrl` when the company lives in another region (`regionApiBase` in `session.tsx`).
- 2026-11-10: OG-023 T6 multi-company. The switcher (`CompanySwitcher`, `lib/company.ts` `loadCompanies`) lists the
  person's ACTIVE companies from GET /v1/me on every region this build has an API for (`VITE_API_BASE_URL_US`,
  `VITE_API_BASE_URL_AE`; `OnGemApi.forRegion`), marked with region, lifecycle and unread count; a region that does not
  answer leaves a notice. A pick in another region moves every call to that region's API
  (`session.switchCompany(id, region)`). A FROZEN, CLOSING or CLOSED company opens read-only (`READ_ONLY` permissions and a banner). `?company=<id>`
  on any link switches first (`LinkCompany`). Team invitations in Settings (`TeamInvites`, member:invite), accept at
  `/invite/:token` (`screens/Invite.tsx`), and "Between my companies" transfers (rail INTERNAL) on the payment form.
- 2026-11-10: OG-022 T15 (R24, R25, ADR-0052): after sign-in `findRegionBase` (`session.tsx`) asks whereami on the
  build's region, then, when it knows no company, on the other region (`VITE_OTHER_REGION_API_BASE_URL`, default the other
  region's dev API; a 409 `wrong_region` names it too). whereami never binds a device, and the signed-in screens wait
  (`regionPending`) until the region is known, so a region that does not hold the person gets no call that writes.
  Tests: `region-routing.test.tsx` (AC-R24.1, AC-R25.1, AC-R25.2).
- 2026-11-10: OG-024 accounting exports (R16): `src/screens/ExportActivity.tsx` on the account screen. An owner
  (`export:create`) picks last full month or dates and a format, the run is read again until Ready (download link naming
  the file, fresh link), Refused or Failed; others see the no-permission text. Texts `app.exports.*` in both seeds.
  Test `src/test/exports.test.tsx` (AC-R16.1, R16.2, R16.4).
- 2026-11-11: OG-034 public site structure (spec `ongem-engineering/specs/OG-034-website-structure/`). `src/public/`:
  `site.ts` (region facts `live` and `cards`, `VITE_SITE_URL`, `VITE_OTHER_SITE_URL`, `VITE_CONTACT_EMAIL`, hreflang),
  `content.ts` (page map, menus, capability and audience readers, `faqFor`, old `/product#x` anchors to pages), `Nav.tsx`
  (header with disclosure menus, phone panel, region chooser, five-column footer), `seo.ts` (title, description,
  canonical, hreflang, Organization and FAQPage JSON-LD, `?lang=`), `pages/` (home, product overview, one page per
  capability at `/product/<id>`, `/for/<audience>`, pricing, security, partners, guides, FAQ, status, contact, `/demo`
  which opens the demo). The reveal never hides content (motion only, off with reduced motion and in print); screens
  load eagerly. The AE build says coming soon (Talk to us) and has no card page, post or claim. The build's snapshot
  backs keys the API does not serve yet (`src/i18n/store.ts`), so deploy ongem-core first, then the web. Tests
  `og034-site.test.tsx`, `og034-site-ae.test.tsx`.
- 2026-11-11: OG-035 information structure and Home (spec `ongem-engineering/specs/OG-035-app-structure-home/`), the same
  as ongem-app. `src/nav.ts`: `NAV` (side bar: Home, Accounts, Payments, Cards, Team, Documents, Support, Settings),
  `PHONE_TABS` (Home, Accounts, Pay to /payments/new, Cards, More), `MORE`. The shell (`SignedIn.tsx`, `src/app-shell.css`,
  `lib/useWide.ts` at 901 px) shows the company once, as the switcher: top of the side bar, or start of the phone top bar.
  Desktop has the command search (`CommandSearch.tsx`, Cmd K or Ctrl K: screens, accounts, recipients, Assistant,
  "Ask the assistant" hands the query over through `assistant/control.tsx`) and a profile menu; a phone has the
  floating assistant button and More (`screens/More.tsx`). Home: application steps (`ApplicationSteps.tsx`), compact
  balance card, Needs you (`NeedsYou.tsx`, pure `lib/needs.ts`; approvals need payment:approve) beside it from 1024 px,
  recent payments by payee (`payeeName`). Payments tabs (`PAYMENT_TABS`, `visiblePaymentTabs`): All payments, Send,
  Scheduled, Recipients (`/payments/recipients`; `/recipients` redirects with its query), Add money, Waiting for
  approval (`Approvals`). Team (`screens/Team.tsx`, invitations moved out of Settings) and Documents
  (`screens/Documents.tsx`: statements by account through `StatementModal`, exports, agreements). The bank identity
  state moved from Home to Settings. Demo data has `pay_demo_approval` (US and AE). Tests: `og035.test.tsx`,
  `og035-ae.test.tsx`, `lib/needs.test.ts`, e2e `OG-035 ...` in `founder.e2e.ts`; `asPhone()` in `test/render.tsx` lays
  the shell out at phone width in jsdom.
- 2026-11-12: UI and UX review follow-up (WS `ongem-engineering/outputs/review/ui-ux-2026-11-12/founder-app/fixes-followup.md`),
  on ongem-core's new fields. Approvals and the payment detail say who asked (`requestedBy`); Decline takes an optional
  reason (280 characters, `rejectPayment(id, reason)`) and a declined payment shows who declined and why. Account
  transactions lead with the other party (`counterparty`) and the method under it. Settings > Security and devices shows
  the authenticator and recent sign-ins (`securitySummary`, GET /v1/me/security; words in `lib/signins.ts`) above the
  devices; the last sign-in (`LastSignIn`) sits under the bank disclosure in the side bar and in Settings. Download receipt
  (`paymentReceipt`, GET /v1/payments/{id}/receipt, a PDF blob saved by a temporary link; `call` takes an Accept for
  binary answers) on the confirmation and on a sent payment's detail; demo mode answers with `api/samplePdf.ts`. The card
  widget's own copy buttons announce Copied. "Transfer between your accounts" is the one term, the same key as the app.
  Tests `src/test/fa-followup.test.tsx` (`FA_011` to `FA_055`).
- 2026-11-12: public site review follow-up. PS-013: the entry is `src/boot.ts` (the first screen's stylesheets only); on
  the prerendered home it imports the app (`main.tsx`) once the hero screens have loaded (`boot-gate.ts`), and the
  prerender leaves every other image, poster and caption track out (`public/first-paint.ts`, `FirstPaint`). Clerk loads
  before the first render only on an app path or with a Clerk session cookie (`auth/defer.ts`); otherwise when the
  visitor opens an app path. PS-008: the prerender also writes `404.html` and `routes.json` (public pages and app path
  segments, `siteRoutes()`), which ongem-infra's routing function and the Azure Front Door rules read for a 404 status.
  PS-005: `record-videos.mjs` follows the OG-035 shell (Send in the Payments header, named step-up, confirmation after
  sending, dispute form), hides the demo bar and takes posters without the caption.
- 2026-11-12: OG-037 telemetry to SigNoz (spec `ongem-engineering/specs/OG-037-otel-signoz/`, ADR-0054). `src/telemetry/`:
  `index.ts` (in the first-load bundle: config from `VITE_OTEL_ENDPOINT`, unset is the dev collector, blank is off,
  none for a production build or `VITE_REGION=AE`; uncaught errors and rejections queued; loads `start.ts` after load
  and idle), `start.ts` (lazy chunk: errors as OTLP logs with type, scrubbed message, stack and route template; document
  load and route change spans; API call spans with the path template and `traceparent` to the same-origin `/api-dev`,
  api-dev.ongem.com and api.ongem.com; a call to a UAE API pauses everything until the next US call; web vitals LCP, INP,
  CLS as histograms `web.vitals.*`; batches, backoff, 200 item cap, no credentials), `otlp.ts` (OTLP JSON by hand, path
  templates, scrubbing). Demo mode sends errors only, under `service.namespace` demo. `security-headers.json` allows the
  collector in connect-src. `__APP_VERSION__` (vite.config.ts) is `service.version`. Tests `src/telemetry/telemetry.test.ts`,
  e2e `src/test/telemetry.e2e.ts`; `ONGEM_OTEL_LIVE=1 npx vitest run src/telemetry/live.test.ts` posts to the real collector.
- 2026-11-12: OG-038 clean design (WS `ongem-engineering/outputs/review/clean-design-2026-11-12/`). Theme v3 in
  `src/themes/ongem-themes.json` (WS `streams/ongem/output/docs/ongem-theme-tokens-v4-2026-11-12.json`): label face Inter
  in sentence case, radii 8 to 20, neutral canvas and borders, softer shadows, `--font-size-4xl/5xl`, `--space-4xl/5xl`.
  Public site (`public.css` OG-038 block): white page, 96 px sections, white hero without the glow, one navy band per
  page besides the footer (security on home), hairline cards without lift, pill buttons, quiet header tools, Sign in and
  the demo as words beside one filled Get started. App shell (`app-shell.css` OG-038 block): one-ink side bar icons,
  application steps on a white card with a blue start edge, `og-card` hairline without shadow.
- 2026-11-12: OG-039 payment acceptance through Whop (ADR-0055 proposed), off unless `VITE_ACCEPTANCE_ENABLED=true`
  and never in an AE build. `src/acceptance/`: `api.ts` (the core's `/v1/acceptance` endpoints through the live client;
  demo mode reads it as off), `GetPaid.tsx` (/get-paid, side bar and More: open the merchant account, verify identity and
  business with the KYC element after the core starts a prefilled verification, balances read live, payment request with
  the checkout element on the core's checkout configuration, activity, withdraw), `WhopSurfaces.tsx` (lazy chunk with
  `@whop/elements` and `@whop/elements-react` 1.10.0: tokens minted by the core per surface, never a payout scope; the
  ads pixel and element analytics off; Withdraw host-driven so the core makes every payout with step-up), `appearance.ts`
  (elements styled from the theme: mode, nearest accent to the primary colour, radius, body font). A build with it on is
  deployed with `npm run acceptance:headers` (dist/security-headers.acceptance.json adds the element frames and API).
  Texts `app.get_paid.*`, `app.nav.get_paid` in the US seed. Test `src/test/acceptance.test.tsx`.
- 2026-11-13: OG-040 redesign (WS `ongem-engineering/outputs/review/redesign-2026-11-13/`). Theme v4 tokens (WS
  `streams/ongem/output/docs/ongem-theme-tokens-v5-2026-11-13.json`): Inter only (headings 600 at -0.025em), IBM Plex
  Sans Arabic, weights 400, 500, 600, no condensed face; real neutrals and a neutral dark theme; OnGem blue `#2F4BE8` as
  the accent. Header (`Nav.tsx`, `public.css` OG-040 block): one 64 px row from 1024 px (measured 1024 to 1440 px, English
  and Arabic), nav in Inter 500 at 15 px for both menus and links, one region and language control (globe, test id
  `region-chooser`, panel with the region links and `language-choice`) beside the theme icon; the footer no longer repeats
  it. Below 1024 px: brand, theme, Get started and the menu panel (region and language inside it). White sections, cards
  with one hairline, the statement band on the soft blue tint, the navy footer the only dark block; sign-in form as one card.
  App shell (`app-shell.css` OG-040 block): cards on the default hairline at 16 px radius, side bar text secondary with
  the active entry in brand blue. Share images re-rendered in Inter.
- 2026-11-13: OG-040 founder web v2 (WS `ongem-engineering/outputs/review/redesign-2026-11-13/`, RD-24 to RD-26 and the
  app-v2 captures). Shell (`SignedIn.tsx`, `app-shell.css` "founder web v2" block): side menu in groups (`NAV_GROUPS` in
  `nav.ts`, headings `app.nav.group.*`), 14 px rows with one-ink icons, a count on Payments (approvals waiting for this
  person) and Support (open requests), an icon rail remembered in localStorage `ongem.side-rail` (test id `side-rail`),
  the company switcher at the top and the person (initials, name, role; Settings and Sign out, test id `profile-menu`)
  at the foot. Top bar: section and page as a trail (`top-title`), search, bell. RD-24: the phone top bar is one row
  (company switcher, Demo, bell; no wordmark). Home: the balance as the hero (accounts in a row), Needs you with a
  priority mark per item and a count, recent payments as a table (RD-25). Filters (`FilterChips` in `screens/common.tsx`)
  on the payments list (status) and an account's transactions (in or out). One white surface with hairline panels, 48 px
  list rows, tables with tabular figures, settings at a form's width. RD-26: the demo bar is one slim line with Get
  started and Back to the site as text links. New keys `app.shell.breadcrumb`, `app.shell.collapse_menu`,
  `app.shell.expand_menu`, `app.nav.group.money`, `app.nav.group.company`, `app.nav.count_waiting`,
  `app.payments.filter.all`, `app.payments.filter.label`, `app.accounts.filter_label` (both seeds; ongem-core's seed
  still needs them for a build that pulls content from the API).
- 2026-11-14: OG-042 bank-tested quick fixes. Idle logout (`src/lib/idle.ts`, `src/auth/IdleLogout.tsx`, mounted in the
  signed-in shell, live mode only): `leave()` (Clerk `signOut`) after 30 minutes with no pointer, key or window focus
  activity, a warning 60 seconds before (`app.idle.*` in both seeds; ongem-core's seed needs them too), the last activity
  time shared by every tab through localStorage `ongem.idle.last`. The build writes `/.well-known/security.txt`
  (RFC 9116, `scripts/security-txt.mjs`): contact security@ongem.com, Expires one year from the build, Canonical
  `VITE_SITE_URL`, else app.platform.ongem.com for a production build, else the region's dev site.
- 2026-11-17: OG-049 Home across accounts. Each account row names its institution from the content key the API sends
  (`institution`, `app.accounts.institution.home_bank`: Piermont Bank, Member FDIC in the US seed, a licensed UAE bank
  in the AE seed); a foreign balance with no institution names none. One currency keeps its exact total; across
  currencies Home asks `GET /v1/accounts/total` and shows its `indicative` total with `app.home.indicative_total` and
  `.indicative_note`, else no total and the card is titled Accounts. More than three accounts read as one list. Demo
  review states `?state=currencies` and `?state=currencies_total`. Tests `og049.test.tsx`, `og049-ae.test.tsx`.
- 2026-11-17: OG-051, the open and low items of the OG-050 register (WS `ongem-engineering/outputs/review/og051-2026-11-17/web/`).
  Select: an option with the value '' is the placeholder, muted while chosen (W-12). Post and legal titles 32 to 44 px
  (`--font-size-3xl` to `--font-size-4xl`, W-13). Demo badge in the info tint, not pending amber (W-15, `app-shell.css`).
  Language choice is one segmented control (`fw-lang__option`, W-16). Paired links keep a gap (`p.pub-more`, W-17).
  `PrefixedInput` and `currencyPrefix` moved to `screens/common.tsx`; schedule and top-up amounts carry US$ or AED (W-18).
  public.css: 194 overridden declarations and 8 dead rules removed, 200 public captures pixel-identical (W-14). Home
  section eyebrows that repeated the heading removed (RD-15). Tests `og051.test.tsx`.
- 2026-11-19: OG-054 multi-currency (contract WS `ongem-engineering/outputs/review/og054-2026-11-19/multi-currency-api.md`,
  ongem-core ead17d3). Every part shows only when the API says it is on: `useFxFeatures` (`screens/fxCommon.tsx`) reads
  corridors, currency account options and accounts. Money follows `GET /v1/currencies` (`lib/currencies.ts`, loaded by
  the shell; `currencyExponent` asks it first, `formatMoney` no longer fixes 2 decimals). Accounts: Open a currency
  account (owners, `account:open`, step-up `account_open`, `screens/CurrencyAccounts.tsx`), the institution the API names
  (`lib/fx.ts` `institutionLabel`: content key, else `institutionName`, never FDIC wording), local details read on request
  with copy buttons, FX under converted transactions. Payments > International (`/payments/international`, `convert`,
  `abroad`, `movements/:id`): `Convert.tsx` (quote with `toAccountId`, cross-bank through an own account in the sold
  currency at the other bank, `viaFor`), `SendAbroad.tsx` (corridor, recipient, amount within the corridor limits in its
  currency, quote with `corridorId`), `Movements.tsx` (legs in plain words, in transit while a first-party leg is
  SUBMITTED, approve, decline, cancel, new price on AWAITING_QUOTE, receipt). International recipients beside the
  domestic ones (`InternationalRecipients.tsx`, checks in `lib/bankDetails.ts` mirror ongem-core: IBAN length and mod 97,
  BIC, sort code, ABA, local). Movements waiting for a second person also list under Approvals. Every contract error code
  is `app.errors.<code>` (`OG054_CODES`); texts `app.fx.*` in both seeds (ongem-core's seed needs them too). Demo:
  `api/demoFx.ts` (sample bank, corridors to DE, GB, JP and KW, a settled and a waiting payment abroad). Tests
  `og054.test.tsx`, `lib/bankDetails.test.ts`, `lib/fx.test.ts`.
- 2026-11-20: OG-055 Get paid with Stripe (contract WS `ongem-engineering/outputs/review/og055-2026-11-20/get-paid-api.md`).
  Provider-neutral: `GetPaid.tsx` reads `GET /v1/acceptance/get-paid` once (headline `state`, verification, live
  balances, payout destination, recent payments and payouts) and loads the provider the API names. Stripe
  (`StripeSurfaces.tsx`, lazy chunk with `@stripe/stripe-js` 10.2.1 and `@stripe/react-stripe-js` 7.0.1): the Payment
  Element in deferred mode from `client-config` (publishable key and connected account from the API only), Pay makes a
  ConfirmationToken and posts its id to `confirm` (one Idempotency-Key per tap, 202 `acceptance_outcome_unknown` asked
  again with it; `call` takes the key), 3D Secure through `handleNextAction`, declines as text. Owners open the
  provider's onboarding or remediation link at once (`onboarding-link`, never kept) and link the OnGem account as the
  payout destination; Withdraw pays out to it with step-up. The buyer checkout is `/get-paid/checkout/:checkoutId`.
  Whop companies keep `WhopSurfaces`. Demo: `acceptance/demo.ts` (`DemoOnGemApi.acceptance`, only in a build with Get
  paid on); `VITE_DEMO_STRIPE_PUBLISHABLE_KEY` (a test publishable key, reviews only) shows the real Payment Element.
  `scripts/build.mjs` turns Get paid on for a non-production US build unless `VITE_ACCEPTANCE_ENABLED` is set (blank or
  false is off), and then writes `dist/security-headers.acceptance.json` (Whop and Stripe sources); ongem-infra must
  deploy dev with `-c founderWebHeaders=../ongem-web/dist/security-headers.acceptance.json` for the card form to load.
  Bundle: the Recorder (and rrweb) load only when recording is on; the shared first-load chunk is split into `react`,
  `content`, `design-system` and `i18n` (`CHUNK_GROUPS` in vite.config.ts). Texts `app.get_paid.*` (US seed). Test
  `og055.test.tsx`.
- 2026-11-20: OG-023 round two (contract WS `ongem-engineering/outputs/review/og023-2026-11-20/multi-company-api.md`).
  Permissions per company come from `memberships[].permissions` on GET /v1/me when the API sends them
  (`session.setCompanyPermissions`), else from the role. Invitations waiting for the person (`GET /v1/me/invites` in
  each region that holds them, `lib/company.ts` `loadMyInvites`) show in the switcher as Accept invite rows (the switcher
  shows with one company when one waits); accepting (`POST /v1/me/invites/{id}/accept`) reloads the companies and opens
  the new one. A 403 `company_not_member` on a picked company drops the pick (`LiveOptions.onCompanyNotMember`). The
  last pick is remembered per person in localStorage `ongem.company.last` (id and region only) and reopened while it
  is still theirs. Demo review state `?state=invites`. Test `og023.test.tsx`.
- 2026-11-20: OG-014 notifications (contract WS `ongem-engineering/outputs/review/og014-2026-11-20/notifications-exports-push-api.md`).
  The bell reads `GET /v1/notifications/unread-count` on page change, window focus and after a read. The inbox shows
  each notice's `category`, filters by category (`FilterChips`, test id `notice-filter`) and marks one notice read in
  place (Mark read). Choices (`NotificationChoices.tsx`): per kind and channel (In app, Email, SMS, Phone alert),
  grouped by category; a mandatory kind keeps In app and Email on; scope "All my companies" (the person's choices) or
  this company (`/v1/notifications/preferences/company`: each kind's `source`, reset with DELETE). Demo has the full
  32-kind catalogue (`NOTICE_KINDS` with categories; Get paid kinds US only) and company overrides. New links map
  `accounts/<id>/...`, `movements/<id>`, `get-paid`, `team`. Texts `app.notifications.category.*`,
  `app.notifications.choices.*`, `app.demo.notice_kind.*` (both seeds; ongem-core's seed needs them too). Test
  `og014.test.tsx`.
- 2026-11-20: OG-024 accounting formats (contract section 3). The format picker lists `GET /v1/exports/formats` (labels
  from each `labelKey`; CSV alone when the call fails): CSV, QuickBooks Online (bank upload) and Xero (bank statement
  import); an accounting format shows that it holds posted lines for the account's currency only. Recent exports name
  their format. Texts `app.exports.format_quickbooks`, `.format_xero`, `.format_note_accounting` (both seeds). Tests in
  `exports.test.tsx` (`OG024_*`).
- 2026-11-22: OG-069 beneficial owner threshold (contract WS `ongem-engineering/outputs/review/og069-2026-11-22/owner-threshold-api.md`).
  Onboarding's owners card reads `GET /v1/onboarding/owner-threshold` (`ownerThreshold`) and says owners at or above
  `collectAtOrAbove` are listed and verified (`app.onboarding.owners_threshold`, both seeds; ongem-core's seed needs it
  too); no percentage is written in the web. Demo answers the core's seed (10 and 10). Test `og069.test.tsx`.
- 2026-11-22: OG-058 pay links (contract WS `ongem-engineering/outputs/review/og058-2026-11-22/pay-link-api.md`). Get paid
  has a Payment links tab (`acceptance/PayLinks.tsx`, Stripe companies only): every limit from
  `GET /v1/acceptance/pay-links/settings` (ISO 8601 durations, `lib/duration.ts`), amount, what it is for, expiry day,
  one or a set number of payments, optional customer email, copy and share, the list with state and uses, revoke with a
  confirm. The buyer's page `/pay/:token` (`acceptance/PayLinkPage.tsx`, own chunk, routed before sign-in in `App.tsx`,
  noindex) calls the public paths with no bearer or cookies (`acceptance/publicPay.ts`), mounts the shared Stripe card
  form (`StripeCardForm`; Stripe.js lazily, `allowedPaymentMethodTypes` from the API's `paymentMethodTypes`, since
  Stripe.js 10 refuses `paymentMethodTypes`), one Idempotency-Key per Pay tap, 202 outcome unknown asked again with the
  same key and token (Check again), 3D Secure then the core's re-read, and Paid, Expired, Revoked, Unavailable and not
  found states. `routes.json` lists `pay` (and `get-paid` is an app path), telemetry treats the segment after `pay` as a
  secret, and `dist/security-headers.acceptance.json` notes that it covers the page. Texts `app.get_paid.pay_link.*`,
  `app.get_paid.pay_page.*`, `.check_again`, `.outcome_unknown` (US seed; ongem-core's seed needs them). Test `og058.test.tsx`.
- 2026-11-23: OG-070 onboarding rules as configuration (contract WS `outputs/review/og070-2026-11-23/onboarding-rules-api.md`).
  Onboarding reads `GET /v1/onboarding/rules` (`onboardingRules`): the owner ID types offered are the configured
  `identifiers.ownerIdTypes` that this region issues (`acceptedOwnerIds` in `region.ts`; the formats stay in code as legal
  facts, so the AE passport is not offered while the core cannot list it), none or no answer shows
  `app.onboarding.id_types_unavailable` with Try again; `ownerLimits.maxOwners` holds Confirm with
  `app.onboarding.owner_limit`; an owner the rule does not ask reads `app.onboarding.id_not_required`. Demo answers the
  core's seed and refuses as the core does (`owner_id_type_not_accepted`, `owner_limit_exceeded`). Test `og070.test.tsx`
  fails if an owner limit, control person count, ownership bound, trade licence length or ID type list is written again.
- 2026-11-26: OG-073 recording on at launch from configuration: `main.tsx` reads ongem-core's `GET /v1/public/recording`
  (`ongem.assistant.recording.enabled`, `.mask-digit-run`) into `recording/privacy.ts`; until it answers, or if it cannot,
  recording is off. The mask hides every run of three or more digits (the configured length) besides amounts, inputs
  and blocked areas. Tests in `recording.test.tsx`.
- 2026-11-26: OG-082 white label (ADR-0058). `src/lib/brand.ts` holds the brand: the bundled ones in `src/lib/brands.json`
  (`ongem`, and `harbor`, the neutral demo brand), `VITE_BRAND` names the environment's (default ongem), and `main.tsx`
  reads ongem-core's `GET /v1/public/brand` (nulls keep the bundled value; a failure keeps the bundled brand). `?brand=`
  is passed through as a query only in a non-production build or in demo mode, kept for the tab (sessionStorage
  `ongem.brand`); in the demo `DemoOnGemApi.brand` answers it, so Harbor works without the core. The brand gives the
  theme (`theme.tokens` when served, else the bundled `theme.light`/`theme.dark`; only the brand's themes are offered),
  the title, favicon, wordmark (theme logo when `logo` is null), card face, Organization JSON-LD and `og:site_name`, the
  browser frame address, the contact address (only a served brand's) and the demo's support name. Every text says
  `{brand}` (or `{legalName}`), filled by `t()`; content from ongem-core arrives already filled. `index.html` carries
  `%BRAND_PRODUCT%` and the web manifest is generated (vite plugin `ongem-brand`). `src/test/white-label.test.tsx` fails
  on the product name in screens, components, the public site, acceptance, demo data and the seeds.
- 2026-11-28: OG-087 spend management (contract WS `outputs/review/og087-2026-11-28/spend-api.md`, local only, never
  deployed). `src/spend/`: `api.ts` (shapes, `spendPaths`, `LiveSpend` on the live client, `spendOf(api)`), `demo.ts`
  (`DemoOnGemApi.spend`: Northwind Labs LLC as ongem-core's demo seed leaves it, US only; `?state=spend_review` adds a
  waiting claim, an unmatched receipt and a proposal by another person; `/demo?demo=employee` signs in as Lea Fontaine,
  role EMPLOYEE), `access.tsx` (GET /v1/spend/program once per company; `navShown` hides Spend unless ACTIVE; an
  EMPLOYEE sees Spend and Settings only and starts at `/spend/me`), `SpendScreen.tsx` (`/spend/*`: Overview, Expenses
  with filters and keyset paging, expense detail with recode, approve and reject with a reason, Employees with invite,
  suspend, reactivate, offboard, card issue with step-up and one Idempotency-Key per issue, freeze, Teams, Unmatched
  receipts with manual match, Policy with propose, four-eyes approve, reject and withdraw, Exports), `MySpend.tsx` (my
  card with freeze and the bank's widget, my expenses with coding, receipt upload with amount and date hints, submit,
  my receipts with matching, claims). Roles EMPLOYEE and the `spend:*` permissions in `api/client.ts`. Every contract
  error code is `app.spend.error.<code>`; texts `app.spend.*` in both seeds (ongem-core's seed needs them too). Tests
  `og087.test.tsx`, `og087-live.test.ts`.
- 2026-11-28: OG-087 core follow-up (ongem-core `5c97bed`). `content-seed/*/web_app.json` are ongem-core's files again,
  byte for byte (they now hold the app's `app.mobile.*` texts too). 422 `policy_invalid` shows one text per
  `problems[].code` (`app.spend.policy.problem.<code>`, `POLICY_PROBLEM_CODES`, `ApiError.problems`); an own expense is
  found by the expense employee's `personId` (`GET /v1/spend/employees/{id}`) against `/v1/me`; expenses and policy
  versions say who decided (`decidedByName`); unmatched receipts say who uploaded them and offer only that employee's
  expenses (409 `receipt_employee_mismatch`); a spend export may not end after today. Tests in `og087.test.tsx`
  (`OG087_core_*`) and `og087-live.test.ts`.
- 2026-11-29: OG-101 feature flags per brand (ADR-0060). `src/lib/features.ts` reads `GET /v1/public/brand/features` once with the brand, missing means on; `navShown`, payment tabs, Home, Accounts, Documents, command search and `FeatureRoutes` hide what is off; tests `features.test.ts`, `og101.test.tsx`.
- 2026-11-30: OG-106 subscription plans and add-ons (contract WS `specs/OG-106-subscription-plans-and-add-ons/contracts/subscriptions-api.md`). `src/plans/`: `api.ts` (`plansOf(api)`, `LivePlans`, `loadPublicCatalogue`), `demo.ts` (`DemoOnGemApi.plans`: Ultra with one add-on; `?state=plan_limits`, `?state=plan_grace`), `state.ts` (the subscription read once per company, `planGate`), `PlanScreen.tsx` (Plan and billing at `/settings/plan`, side bar Company group and More, only while `GET /v1/subscription` answers; a 404 means no page, no entry, nothing gated), `UpgradePrompt.tsx` (403 `plan_upgrade_required` becomes `planRefused` in `api/errors.ts`: a refused write opens the one dialog, a refused read and a page of a feature the plan leaves out show the panel; entries stay, marked Upgrade). Pricing reads `GET /v1/public/brand/plans` and keeps the old page when it cannot. Every price and saving is the API's. Texts `app.plan.*` in both seeds (ongem-core's seed needs them too); tests `og106.test.tsx`, `og106-live.test.ts`.
- 2026-12-01: OG-108 founder handover (contract WS `specs/OG-108-partner-api-launch-readiness/contracts/partner-api.md` section 2). `/start/:ref` (`screens/Handover.tsx`, routed before sign-in in `App.tsx`, an app path in `routes.json`, noindex): signed out it reads `GET /v1/public/handover/{ref}` with no token or cookies and shows the company, the masked email and Create your login and Sign in, or the not valid, already opened, no longer open and unreachable states; the ref waits in sessionStorage `ongem.handover` (`lib/handover.ts`, a routing value only) and after sign-in `POST /v1/onboarding/handover/{ref}/open` selects the company (`switchCompany`) and opens `/onboarding`; 409 `handover_email_mismatch` keeps the ref and offers Sign out, 404 and `handover_ended` forget it, any other refusal (409 `application_not_ready` in the first second after intake) offers Try again. Demo: `hnd_demo...` sample links. Texts `app.handover.*` in both seeds (ongem-core's seed has them too). Test `og108.test.tsx`. Also: the browser title and description of `/pricing` no longer say "talk to us" (`web.page.pricing.title`, `.description` in `web_public.json`, with `replaces` so seeded stores take the new text).
- 2026-12-01: OG-109 requested documents (ADR-0063, WS `specs/OG-109-document-intake/`). `screens/Onboarding.tsx` `DocumentsCard`: the open requests of the application (`GET /v1/onboarding/applications/{id}/documents`), one upload per request (multipart with an Idempotency-Key from the live client), a 10 MB check in the browser and every other check by the API, progress while it uploads, the refusal codes in plain words, Replace for a clean document the bank does not have yet, and the state after (scanning, accepted, sent to the bank, not accepted, replaced). Route `/onboarding/documents` and the notice link `onboarding/documents` land on it (`noticeRoute`). ID photo capture unchanged. Texts `app.onboarding.docs_*` in both seeds (ongem-core has the same files). `openapi-paths.json` from the local build. Tests `onboarding.test.tsx` OG_109_R8_1, R8_2, `notifications.test.tsx`.
- 2026-12-02: design system v1.0.0 and the founder overview (design `ongem-design-system/docs/design-reference/founder-overview-2026-12-01.jpg`). The `src/design-system` fork and `src/themes` are gone; the app depends on `@ongem/design-system#v1.0.0` (ThemeProvider with the web brand's themes from `brandThemes` in `lib/appearance.ts`, storage prefix `ongem-admin` as before; LocaleProvider follows the app's language through `ChromeLocale` in `App.tsx`; `configureFormat` with the region's money style; SSR bundles the package, `ssr.noExternal`). What the package does not offer yet stays in the app: `lib/ui.tsx` (Modal with `hideTitle`, `closeLabel` and the inert page, Table with `hideCaption` and `stack`, Skeleton and the table's empty words from content), `lib/Select.tsx` (the select that takes a test id, ref and key handler), `lib/useDismiss.ts`, `lib/useAnchor.ts`, and in `web.css` the menu, environment badge, dialog head and focus ring room. Inter and IBM Plex Sans Arabic load 400 to 700. The shell is `AppShell variant="app"` (`SignedIn.tsx`): company card switcher, the menu in the design's order (Overview, Accounts, Payments, Get paid, Cards, Currency exchange while `useFxFeatures().convert`, Spend, Team, Statements, Recipients, then Plan and billing and Settings), the help card in place of Support with its open count, the bank disclosure and last sign-in, the top bar's search opening `CommandSearch` (click and Cmd K are taken before the shell's own quick jump), Demo, the bell with a dot and the avatar menu (Settings, Sign out); the phone keeps its tab bar and the switcher in the top bar; the breadcrumb heads the content. Home (`screens/Home.tsx`, figures in `lib/overview.ts`): greeting by time of day, Send money, Exchange, Get paid and Add money, the total as the posted balance with available and funds on hold (posted less available) and the payments on the way, the balance chart and the cash flow rebuilt from posted transactions (100 per account, cut short and said so when the read hits the limit, the region's currency when accounts mix), accounts with the routing and account number read on request, cards, recent and upcoming activity, Needs you with Ask for help, and the team with invited people; the eye hides every amount. Tests use `navLink(id)`, `findNav(id)` and `findSearch()` from `test/render.tsx` (the design system's menu has no test ids). New texts `app.home.*`, `app.nav.overview|exchange|recipients|statements|with_upgrade`, `app.shell.company_account|help_*` in both seeds (ongem-core's seed needs them too). Tests `lib/overview.test.ts`, `test/ds1-overview.test.tsx`.
- 2026-12-02: design system v1.0.1 (pin `#v1.0.1`). Workarounds gone: `lib/useDismiss.ts` and `lib/useAnchor.ts` (the package's `useDismiss`), the copied Modal, Table and Skeleton in `lib/ui.tsx` (now the package's; `Modal` only adds `inertPage`, FA-033), the copied select in `lib/Select.tsx` (now the package's Select, an option with value '' marked `placeholder`, W-12), `CommandSearch`'s capture of the search field's click and of Cmd K (AppShell `onSearch`, which opens it once the person is known and never over another dialog), Home's `PanelRoute` (PanelLink `to`), the app's `formatMoney` (the package's, in the currency's minor units; Home's StatBlocks pass the API table's exponent), and in the CSS the environment badge, menu panel, dialog head, table caption and stacked rows, placeholder colour, dialog focus ring room, the phone search field's name, the key cap direction and the tab bar's list margin. The Upgrade mark is the menu entry's `extra` (a StatusPill) with `extraLabel`; the help card shows the open requests as its `count`; menu links carry `nav-<id>` test ids (`navLink`, and the recorder names their action by it). The tab bar now centres Pay (the package's `og-nav` drops the list's padding too). `ssr.noExternal` stays: the prerender bundles the package so the logo has its built URL. Lint, typecheck, 697 tests, content check and the US and AE builds pass.
- 2026-12-02: security patch: react-router-dom 7.18.7 (react-router 7.18.7, GHSA-2rq8-3rm6-2w8f, GHSA-qhgm-jj2j-75wj) and typescript-eslint 8.74.0 (minimatch 11.0.10); cross-spawn 7.1.2 and ws 8.23.1 moved in the lockfile inside their parents' ranges, no overrides. `npm audit` 11 (1 critical, 3 high, 7 moderate) to 0.
- 2026-12-02: design v7 (OnGem Web App Prototype), design system v1.1.0 (pin `#v1.1.0`, tokens v7). Fonts: Sora 500 to 700, Geist 400 to 600 and Geist Mono 400 and 500 replace Inter (`src/fonts.ts`; `@fontsource/sora`, `geist`, `geist-mono`; the share images and the video recorder use Sora and Geist). Home sized to the prototype in `app-shell.css`: balance panel 0.82 to 1.3 with the prototype's padding, available and on hold always side by side, panels 16 px apart (three panels 1.05, 1, 1.05; activity 1.55 to 1), cash flow money in and out side by side; a "Design v7" block for the phone tab bar (10.5 px labels, active in violet without a tint, Pay a 44 px rounded square) and the phone overview (24 px greeting, 42 px actions). Captures and differences: WS `specs/OG-035-app-structure-home/outputs/review/prototype-match/`. Lint, typecheck, 707 tests, content check and the US and AE builds pass.
- 2026-12-03: prototype match v2 (WS `specs/OG-035-app-structure-home/outputs/review/prototype-match/v2-2026-12-03.md`),
  design system v1.3.0 (pin `#v1.3.0`). Inner screens laid out as the OnGem Web App Prototype: Payments as a hub
  (in-flight hero, Needs you, On the way, Scheduled, payment detail in a side sheet, `Drawer` in `screens/common.tsx`),
  Recipients and Notifications (`payments.css`, `drawer.css`); Send (`SendForm.tsx`, step track, route card, summary
  panel), Exchange, Add money and Scheduled (`flow.css`); Cards, Team, Settings and Accounts on the navy hero band
  (`HeroBand`, `SetRow`, `Tile`, `Ring`, `LineIcon` in `common.tsx`; `hero.css`, `cards.css`, `team.css`,
  `settings.css`, `accounts.css`); Statements, Help, the application and More (`documents.css`, `support.css`,
  `onboarding.css`, `more.css`, `glyphs.tsx`). Sign-in and sign-up: the brand panel beside the form, the form on the
  page with no card; Clerk themed with `clerkAppearance(theme, { embedded: true })` (no card, shadow, border or grey
  footer of its own, our button without Clerk's gradient and arrow, inputs through the `og-clerk-input` class in
  `web.css`), the account dialog keeps one card; Clerk speaks Arabic with `@clerk/localizations` 4.23.0 `arSA` and our
  placeholders. Clerk's "Development mode" badge comes from the development instance and stays. Top bar: Move money
  (`MenuPopover`: send, exchange, add money, receive), the bell opens the five newest notices (Mark all read, See all),
  the profile menu with icons and detail lines. New texts `web.auth.brand_title|sign_in_sub|sign_up_sub|placeholder_*`,
  `app.shell.move_*`, `app.shell.profile_notifications`, `app.notifications.menu_*` and the screens' keys in both seeds
  (ongem-core's seed needs the `web_app` ones too). Tests `design-v7-menus.test.tsx`, `proto-flows.test.tsx`,
  `prototype-v2-cards.test.tsx`, `prototype-docs.test.tsx`.
- 2026-12-04: production readiness UI fixes (WS `outputs/review/2026-12-04-readiness-ui-ux.md`, solutions
  `2026-12-04-solutions-ui-ux.md`). Amounts: `lib/amount.ts` `parseAmount` reads the reader's decimal mark, refuses an
  ambiguous one and echoes what is sent (UX-A-02). Statuses explain themselves: `status/StatusBadge.tsx` with the
  catalog `status/catalog.json` (words `app.status.*` in both seeds; `npm run status:catalog` exports it for ongem-app).
  Motion tokens in `src/motion.css` (120, 200, 320 ms, standard easing, all off with reduced motion). `lib/ErrorBoundary.tsx`
  per screen and at the root (UX-A-21). An unknown error code shows one sentence with the request's reference, never
  the server's text; the demo's refusals are `DemoApiError` (UX-A-11). A figure the API does not know reads Not known
  (UX-A-04). The page owns its title (`lib/title.ts`, UX-A-06). On a phone the Assistant is a tab bar item and the top
  bar never scrolls sideways (UX-A-22, UX-A-05). `scripts/legal-gate.mjs`: a production build stops while a legal page
  is unpublished or `web.disclosures` lacks `meta.approved` (`VITE_LEGAL_GATE` strict or warn, UX-A-01).
  `VITE_PUBLIC_PRICING` (off in production until fees are approved, UX-A-09) and `VITE_SIGN_IN_DEMO` (UX-A-32). Names
  follow the founder app: Home, Documents, Send money, Add money (UX-A-16); the send form has no step track (UX-A-17).
- 2026-12-09: OG-022 T33, the UAE bank in the web (ADR-0070). New module `src/uae/` (`api.ts` types, paths and the live
  client, `uaeOf(api)`; `demoData.ts` the demo backend; `common.tsx`). `/onboarding/record` (`Record.tsx`): company,
  licence (PUT after confirm), owners with several identity documents (number sent once, last four shown), tax
  self-certification against `app.consent.placeholder` with `selfCertificationVersion` `draft`, and the bank's party
  checks as `app.record.check.*` (409 `party_checks_failed`, `business_country_not_accepted`); the document types are
  `RECORD_DOCUMENTS` in `region.ts`. `/second-bank` (`SecondBank.tsx`) only while `GET /v1/second-bank` says enabled and
  the person has `onboarding:manage`, from Settings: consent, start, then `POST {apiBaseUrl}/v1/second-bank/linked-
  applications` with the start kept in memory (https only); 409 `second_bank_link_unknown` shows a retry state.
  `/deposits` (feature `term_deposits`): products, book with review, detail, maturity change, early closure quote.
  `/bills` (feature `bill_payments`): categories, billers, the biller's fields, inquiry, pay with review, history. Cards:
  activate, limits, cancel with a reason; `client=web` on the widget token, and `card_details_app_only` shows
  `app.cards.app_only`. `FEATURE_KEYS` adds `term_deposits`, `bill_payments`, `bank_cases` (without an answer on only in
  a development build for AE). Every write carries an Idempotency-Key kept until it succeeds. Content keys are lower
  case (core's `content_entries` key check). Tests `og022-t33.test.tsx`.
- 2026-12-10: OG-022 leftovers. AE recipients carry a top-level `address` (line 1 required, line 2 optional, at most 35
  ASCII characters each, the bank refuses Arabic letters) on add and on the new AE edit (`PUT /v1/recipients/{id}` with
  a reason, a blank IBAN keeps the account; `?edit=<id>` on `/payments/recipients` opens it); the detail shows the
  address. A statement listed with `available: false`, or answered 409 `statement_not_available`, reads
  `app.statements.unavailable_text` with nothing to open; 503 stays a failure. A PRECHECKED payment shows its
  `pendingReason` (`app.payments.pending_reason.<reason>.label|text`), and `failureCode` `payee_address_required`
  says to add the address with a link to edit the recipient. Tests `og022-leftovers.test.tsx`.
