# FASILY Phase 1 — Accounts, Registration & Verification — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A working FASILY web platform where customers register by phone OTP, stores and Mufassals apply with documents, and the owner (and authorised staff) review, approve, reject, request documents, suspend — with server-side permissions, private documents, owner-editable settings, and an append-only audit log.

**Architecture:** One Next.js (App Router) application in `fasily/app` with four portals that never share a session: customer (`/`), partner (`/partner`), mufassal (`/mufassal`), owner (`/owner`). All business rules live in `src/server/**` modules called from server actions and route handlers; pages never touch the database directly. PostgreSQL holds everything, including settings; the audit log is append-only by a database trigger.

**Tech Stack:** Next.js 16, React, TypeScript (strict), Tailwind CSS v4, PostgreSQL 16, Drizzle ORM + drizzle-kit, node `crypto` (scrypt, randomBytes, sha256), Zod, Vitest (unit + integration on a real `fasily_test` database), Playwright (e2e), `@fontsource/ibm-plex-sans-arabic`.

**Spec:** `fasily/docs/01-requirements-and-operating-rules.md` (v1.0). Section numbers below (§) refer to it.

## Global Constraints

- Arabic first, `dir="rtl"`, English secondary later. Brand: black & white, minimal, luxury, Apple-inspired, **no gold** (D8).
- Every money value and operational number is read from the `settings` table; no literal 12, 22, 750, 48 in business code (D23). Initial values seeded: `commission_rate=0.12`, `mufassal_fee_sar=22`, `delivery_commission_rate=0`, `sunmi_price_sar=750`, `cancel_response_hours=48`, `issue_report_hours=48`, `doc_expiry_alert_days=[30,7]`, `fasily_free_measurement_promo=false`, `service_fee_sar=0`, `min_order_sar=null`, `max_order_sar=null`.
- Every setting change stores old value, new value, timestamp, actor (D24).
- Permissions are enforced in `src/server/**`; hiding UI is never the control (D6).
- Account statuses exactly: `pending`, `under_review`, `documents_required`, `approved`, `rejected`, `suspended` (§5), transitions only as the §5 table.
- Only `approved` stores are returned by any public query (D4); only `approved` Mufassals can see requests (D5).
- Documents are stored outside `public/`, served only by an authorised route that audits each open (§7.2).
- IBAN shown masked to everyone except owner and staff with `finance.view_full_iban` (last 4 digits) (§7.1).
- Expired documents are rejected at upload (§6.2).
- Duplicate rules: one customer per phone; one store per CR number; one Mufassal per national ID; duplicate IBAN is flagged, not rejected (§6.3).
- Demo data only when `APP_ENV=staging|development`, and the UI shows a «بيئة اختبار» banner there (§11). The console SMS provider refuses to run when `APP_ENV=production`.
- New admin staff have zero permissions until the owner grants them (D11).

## Review Focus

1. Saudi phone input in every shape (`05xxxxxxxx`, `5xxxxxxxx`, `+9665…`, `009665…`, Arabic-Indic digits ٠-٩) must normalise to one `+9665XXXXXXXX` — otherwise duplicates slip through. Test in Task 4.
2. A user of one portal pasting another portal's URL (`/owner/...`, `/api/files/<id>`) must get 404/redirect, never data. Tests in Tasks 5 and 9.
3. Two reviewers acting on the same application at once must not produce two transitions from the same state. Test in Task 10 (`transition` uses `UPDATE … WHERE status = $from`).
4. OTP brute force: 6th wrong attempt and 4th send within 10 minutes are refused. Test in Task 4.
5. Uploads: a non-PDF/JPEG/PNG file or one over 10 MB is refused even if its extension lies (magic-byte check). Test in Task 9.

---

## File Structure

```
fasily/app/
  package.json, next.config.ts, tsconfig.json, drizzle.config.ts, vitest.config.ts, playwright.config.ts, .env.example
  src/
    db/schema.ts            all tables
    db/client.ts            pg pool + drizzle instance
    db/seed-settings.ts     initial settings (idempotent)
    server/config.ts        env parsing (APP_ENV, DATABASE_URL, STORAGE_DIR, SESSION_SECRET)
    server/phone.ts         normalisePhone
    server/otp.ts           issueOtp, verifyOtp
    server/sms.ts           SmsProvider, ConsoleSmsProvider, getSmsProvider
    server/password.ts      hashPassword, verifyPassword
    server/session.ts       createSession, getSession, revokeSession (portal-scoped cookies)
    server/access.ts        PERMISSIONS, requirePortal, requirePermission, can
    server/audit.ts         audit
    server/settings.ts      getSetting, updateSetting, listSettingHistory
    server/validation.ts    isValidIban, isValidCr, isValidNationalId, isNotExpired
    server/files.ts         saveDocument, readDocumentForUser
    server/accounts.ts      transition, ALLOWED_TRANSITIONS, expireDocuments
    server/customers.ts     registerCustomer, loginCustomer
    server/partners.ts      applyPartner, listPublicStores
    server/mufassals.ts     applyMufassal
    server/staff.ts         createOwner, createStaff, setStaffPermissions
    app/                    routes (see tasks)
    components/ui/*         design system
  tests/unit/*.test.ts, tests/integration/*.test.ts, tests/e2e/*.spec.ts
  scripts/create-owner.ts
```

---

### Task 1: Project scaffold and databases

**Files:** Create everything under `fasily/app/` listed above at config level; `src/server/config.ts`; `src/db/client.ts`; `tests/integration/db.test.ts`.

**Interfaces:** Produces `db` (drizzle instance), `config: { appEnv: 'development'|'staging'|'production'|'test'; databaseUrl; storageDir; sessionSecret }`.

- [ ] Create Next.js app (TypeScript, App Router, Tailwind, `src/`), add drizzle-orm, pg, zod, vitest, @playwright/test.
- [ ] Create local Postgres cluster under `fasily/app/.pg` (gitignored) on port 5433; databases `fasily_dev`, `fasily_test`. Script `npm run db:start`.
- [ ] Test `db.test.ts`: `select 1` returns 1 against `fasily_test`. Run `npm test` → PASS.
- [ ] Commit.

### Task 2: Schema, migrations, append-only audit log, settings seed

**Files:** `src/db/schema.ts`, `drizzle/` migrations, `src/server/audit.ts`, `src/server/settings.ts`, `src/db/seed-settings.ts`, `tests/integration/audit.test.ts`, `tests/integration/settings.test.ts`.

Tables: `users(id uuid, kind enum[customer,partner,mufassal,staff,owner], full_name, phone unique-per-kind, email, email_verified_at, password_hash, created_at)`, `customers(user_id, customer_no unique)`, `partners(id, owner_user_id, trade_name, owner_name, cr_number unique, unified_number, national_address, iban, bank_name, store_description, city, status, iban_flagged bool, created_at)`, `mufassals(id, user_id, national_id unique, freelance_doc_number, freelance_doc_expiry date, region, city, address, iban, status, iban_flagged, terms_accepted_at)`, `documents(id, owner_kind, owner_id, doc_type, storage_key, mime, size, expires_on, uploaded_by, created_at)`, `status_history(id, account_kind, account_id, from_status, to_status, reason, actor_user_id, at)`, `otp_codes(id, phone, purpose, code_hash, expires_at, attempts, consumed_at)`, `sessions(id, token_hash unique, user_id, portal, expires_at, revoked_at)`, `staff_permissions(user_id, permission)`, `audit_logs(id bigserial, actor_user_id, action, entity, entity_id, meta jsonb, at)`, `settings(key pk, value jsonb, updated_at, updated_by)`, `settings_history(id, key, old_value, new_value, actor_user_id, at)`, `rate_events(key, at)`.

**Interfaces:** Produces `audit(input: { actorUserId: string|null; action: string; entity: string; entityId?: string; meta?: object }): Promise<void>`; `getSetting<T>(key: SettingKey): Promise<T>`; `updateSetting(key: SettingKey, value: unknown, actorUserId: string): Promise<void>` (writes history + audit in one transaction); `listSettingHistory(key?): Promise<HistoryRow[]>`.

- [ ] Test: `UPDATE audit_logs` and `DELETE FROM audit_logs` raise an error (trigger).
- [ ] Test: after seeding, `getSetting('commission_rate') === 0.12`, `getSetting('mufassal_fee_sar') === 22`, `getSetting('sunmi_price_sar') === 750`.
- [ ] Test: `updateSetting('commission_rate', 0.1, ownerId)` → history row `{old: 0.12, new: 0.1, actor: ownerId}` and an audit row `settings.update`.
- [ ] Implement, migrate, run → PASS. Commit.

### Task 3: Validation helpers

**Files:** `src/server/validation.ts`, `src/server/phone.ts`, `tests/unit/validation.test.ts`, `tests/unit/phone.test.ts`.

**Interfaces:** `normalisePhone(input: string): string | null` → `+9665XXXXXXXX`; `isValidIban(s): boolean` (SA, 24 chars, mod-97); `isValidCr(s): boolean` (10 digits); `isValidNationalId(s): boolean` (10 digits, starts 1 or 2, Luhn-style Saudi checksum); `isNotExpired(date: string, today = new Date()): boolean` (expiry must be after today); `maskIban(s): string` → `SA•• •••• •••• •••• •••• 1234`.

- [ ] Tests: `normalisePhone('0501234567')`, `('501234567')`, `('+966501234567')`, `('00966501234567')`, `('٠٥٠١٢٣٤٥٦٧')` all → `'+966501234567'`; `('0401234567')` → null. `isValidIban('SA0380000000608010167519') === true`, one digit changed → false. `isNotExpired('2020-01-01') === false`. `maskIban` keeps only last 4.
- [ ] Implement → PASS. Commit.

### Task 4: OTP, SMS provider, passwords, sessions

**Files:** `src/server/otp.ts`, `src/server/sms.ts`, `src/server/password.ts`, `src/server/session.ts`, `tests/integration/otp.test.ts`, `tests/integration/session.test.ts`.

**Interfaces:** `issueOtp(phone, purpose: 'register'|'login'|'owner_2fa'|'settings_2fa'): Promise<{ ok: true } | { ok: false; reason: 'rate_limited' }>` (6 digits, sha256 stored, 5 min TTL, max 3 sends / 10 min / phone); `verifyOtp(phone, purpose, code): Promise<boolean>` (max 5 attempts, single use); `getSmsProvider(): SmsProvider` (throws in production if no real provider configured); `hashPassword/verifyPassword` (scrypt, timing-safe); `createSession(userId, portal: 'customer'|'partner'|'mufassal'|'owner'): Promise<string>` sets cookie `fs_<portal>` httpOnly, sameSite=lax, secure in prod, 30 days (owner: 12 hours); `getSession(portal): Promise<{ user, sessionId } | null>`; `revokeSession(portal)`.

- [ ] Tests: correct code verifies once, second use false; 6th wrong attempt false even with right code; 4th issue in 10 min → `rate_limited`; `getSmsProvider()` throws when `APP_ENV=production` and no provider; a session created for `partner` is not returned by `getSession('owner')`.
- [ ] Implement → PASS. Commit.

### Task 5: Access control

**Files:** `src/server/access.ts`, `tests/integration/access.test.ts`.

**Interfaces:** `PERMISSIONS = ['verification.review','accounts.suspend','staff.manage','settings.finance','finance.view_full_iban','audit.view','customers.view'] as const`; `can(user, permission): Promise<boolean>` (owner → always true; staff → only granted rows; others → false); `requirePortal(portal)` → user or redirect to that portal's login; `requirePermission(permission)` → user or `notFound()`.

- [ ] Tests: new staff `can(...)` false for every permission; owner true for all; partner user false for all.
- [ ] Implement → PASS. Commit.

### Task 6: UI foundation (design system)

**Files:** `src/app/layout.tsx`, `src/app/globals.css`, `src/components/ui/{Button,Field,Card,StatusBadge,Stepper,OtpInput,FileDrop,EnvBanner,Logo}.tsx`.

Design calls (D8): pure black `#0A0A0A` / white, neutral greys, one radius scale, generous whitespace, IBM Plex Sans Arabic, large confident headings, glassy sticky headers, subtle motion; status colours only for status badges (muted green/amber/red), never gold. Every portal shares these components.

- [ ] Build components; `EnvBanner` renders «بيئة اختبار» when `APP_ENV !== 'production'`.
- [ ] Visual check with Playwright screenshot of a components page at 390 px and 1440 px. Commit.

### Task 7: Customer registration and login

**Files:** `src/server/customers.ts`, `src/app/(customer)/login/page.tsx`, `src/app/(customer)/register/page.tsx`, `src/app/(customer)/account/page.tsx`, `src/app/(customer)/page.tsx` (welcome + entry points), `tests/integration/customers.test.ts`.

**Interfaces:** `registerCustomer({ fullName, phone, email?, otp }): Promise<{ ok: true; customerNo: string } | { ok: false; reason: 'otp_invalid'|'phone_taken'|'invalid' }>`; `loginCustomer({ phone, otp })`.

- [ ] Tests: register with valid OTP → user + `customer_no` like `FC-000001`; without/invalid OTP → `otp_invalid` and no row; same phone again (any shape) → `phone_taken`.
- [ ] Implement server + pages (phone → OTP → name). Commit.

### Task 8: Partner application

**Files:** `src/server/partners.ts`, `src/app/partner/{apply,login,status}/page.tsx`, `tests/integration/partners.test.ts`.

**Interfaces:** `applyPartner(input: PartnerApplication, files: { cr: File; ibanCert: File; ownership?: File }): Promise<{ ok: true; partnerId } | { ok: false; errors: Record<string,string> }>` — creates partner user (phone OTP-verified + password), status `pending`, `iban_flagged` when IBAN exists on any other partner or mufassal, status_history row, audit `partner.apply`. `listPublicStores(): Promise<PublicStore[]>` — `approved` only.

- [ ] Tests: valid application → `pending`; same CR again → error `cr_number`; CR document with past expiry → error `cr_expiry`; IBAN already used by another account → created with `iban_flagged=true`; `listPublicStores()` excludes pending/under_review/documents_required/rejected/suspended.
- [ ] Multi-step form: owner & contact → OTP → business (CR, unified no., national address, city) → bank (IBAN live-validated, bank name) → documents → review & submit. Status page shows current status and requested documents. Commit.

### Task 9: Mufassal application and private documents

**Files:** `src/server/mufassals.ts`, `src/server/files.ts`, `src/app/mufassal/{apply,login,status}/page.tsx`, `src/app/api/files/[id]/route.ts`, `tests/integration/mufassals.test.ts`, `tests/integration/files.test.ts`.

**Interfaces:** `applyMufassal(input, files: { idDoc: File; freelanceDoc: File; ibanCert: File; photo?: File })` same result shape; `saveDocument({ ownerKind, ownerId, docType, file, expiresOn? })` — rejects non PDF/JPEG/PNG by magic bytes and > 10 MB; `readDocumentForUser(docId, user): Promise<{ stream, mime } | null>` — allowed for the document's owner user, owner, or staff with `verification.review`; every successful read audited `document.open`.

- [ ] Tests: duplicate national ID → error; freelance doc expired → error; terms not accepted → error; `.exe` renamed `.pdf` → rejected; another partner reading a document → null; staff without permission → null; staff with permission → stream + audit row.
- [ ] Implement + pages. Commit.

### Task 10: Account status machine and document expiry

**Files:** `src/server/accounts.ts`, `tests/integration/accounts.test.ts`.

**Interfaces:** `ALLOWED_TRANSITIONS` (exactly §5 table); `transition({ kind: 'partner'|'mufassal', id, to, actor, reason? }): Promise<{ ok: true } | { ok: false; reason: 'not_allowed'|'reason_required'|'conflict'|'forbidden' }>` — reason required for `rejected`, `suspended`, `documents_required`; requires `verification.review` (or `accounts.suspend` for suspend/reinstate); single `UPDATE … WHERE status = from`; history + audit. `onDocumentUploaded(kind, id)` moves `documents_required → under_review`. `expireDocuments(today)` moves `approved` accounts with an expired required document to `documents_required` with reason «انتهت صلاحية الوثيقة».

- [ ] Tests: `pending→approved` → `not_allowed`; `under_review→rejected` without reason → `reason_required`; two concurrent `under_review→approved` → one ok, one `conflict`; partner approved then appears in `listPublicStores()`; suspended disappears; expiry job demotes an approved Mufassal whose freelance doc expired yesterday.
- [ ] Implement → PASS. Commit.

### Task 11: Owner portal

**Files:** `scripts/create-owner.ts`, `src/server/staff.ts`, `src/app/owner/{login,page,applications,applications/[kind]/[id],staff,settings,audit}/…`, `tests/integration/staff.test.ts`, `tests/e2e/phase1.spec.ts`.

**Interfaces:** `createOwner({ fullName, phone, password })` (CLI only, refuses if an owner exists); `createStaff({ fullName, phone, password }, actor)` requires `staff.manage`; `setStaffPermissions(userId, permissions, actor)` requires `staff.manage`, cannot grant to owner, audited. Owner/staff login = phone + password + OTP (2FA). Settings save requires a fresh `settings_2fa` OTP.

Screens: overview (counts by status, pending queue size, flagged IBANs), applications queue with filters (type, status, flagged), application detail (all fields, IBAN masked unless permitted, documents viewer, history timeline, actions with reason dialog), staff (list, create, toggle permissions), settings (grouped financial / operational, history per key, "applies to new orders only" confirmation), audit log (search by actor, action, entity, date).

- [ ] Test: staff without `staff.manage` calling `createStaff` → forbidden; owner cannot be demoted.
- [ ] E2E (Playwright, against `fasily_test`, console SMS reads OTP from the test hook): customer registers; partner applies; partner not in public stores; owner logs in with 2FA, approves partner; partner visible; owner suspends; partner hidden; partner session cannot open `/owner`; staff with no permissions sees an empty owner portal; owner changes commission with 2FA → history shows old/new/actor.
- [ ] Commit.

### Task 12: Phase 1 acceptance run

- [ ] Run every §10.1 checkbox against the implementation; record pass/fail per line in `fasily/docs/phase1-acceptance.md`.
- [ ] `grep` business code for the literals `0.12`, `12`, `22`, `750`, `48` outside seeds/tests → none.
- [ ] Commit and push.
