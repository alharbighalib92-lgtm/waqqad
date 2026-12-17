# Phase 1b — Three mobile apps on the Phase 1 backend

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans. Steps use checkbox (`- [ ]`) syntax.

**Goal:** Customer, Partner and Mufassal each get their own iOS/Android app (Expo) with exactly the Phase 1 functions; the owner dashboard stays a website (D32).

**Architecture:** The Next.js app (`fasily/app`) keeps the owner dashboard and gains a JSON API under `/api/v1/*` authenticated by `Authorization: Bearer <session token>` (same `sessions` table, portal-scoped). The apps live in `fasily/mobile` (npm workspaces): `apps/customer`, `apps/partner`, `apps/mufassal` (Expo Router), sharing `packages/ui` (design tokens/components, D8) and `packages/api` (typed client + token storage).

**Tech Stack:** Expo SDK 58, expo-router, react-native-web (preview + e2e), expo-secure-store, expo-document-picker, @expo-google-fonts (Noto Kufi Arabic, IBM Plex Sans Arabic); Next.js route handlers; Vitest; Playwright.

**Spec:** `fasily/docs/01-requirements-and-operating-rules.md` (D32, §4, §5, §6, §7, §10.1).

## Design (short)

**Approaches considered.** (a) Expo/React Native apps + JSON API — real store apps, camera/AR later, SUNMI is Android; chosen (D32). (b) Wrap the web pages with Capacitor — fastest but thin-wrapper store risk and weak camera path for Phase 5. (c) PWA — no store presence, iOS limits. 

**Decisions.**
- Sessions: apps hold the raw session token (SecureStore on device, localStorage on the web preview); server stores only its hash (existing). Logout revokes it.
- Password sign-in (partner/mufassal) returns the server-signed challenge from `startPasswordLogin` to the app; verify step sends it back. The challenge is HMAC-signed so client custody is safe (C1 fix stays intact).
- Every endpoint re-validates input and permissions server-side; errors return `{ error: "<Arabic message>" }` or `{ errors: { field: message } }` with 4xx status.
- CORS only for origins listed in `APP_ORIGINS` (comma list; empty in production). Native apps send no Origin.
- Web pages for customer/partner/mufassal stay until the apps are published (then the site becomes a landing page) — removing them now would break the tested flows with nothing in stores yet.
- Document viewing inside the apps is deferred (list + status only); upload works.

## Global Constraints
- No demo data shown as real; the apps show the env banner «بيئة اختبار» outside production.
- Arabic RTL everywhere; black/white minimal design per D8; no gold.
- Any number shown to users comes from the server.
- Dev OTP code visible only when the API returns `devCode` (never in production).

## Review Focus
1. Bearer token of one portal used on another portal's endpoint → 401.
2. Multipart apply from the app with a disguised file → refused by the same magic-byte check.
3. Missing/garbage JSON body → 400 with a message, never 500.
4. CORS: an unlisted Origin gets no `Access-Control-Allow-Origin`.
5. Logout really revokes the token (next call 401).

---

### Task 1: API v1 on the server
**Files:** `fasily/app/src/server/api-v1.ts` (helpers: `json`, `readJson`, `bearer(req, portal)`, `cors`), route handlers under `fasily/app/src/app/api/v1/**/route.ts`, `fasily/app/tests/integration/api-v1.test.ts`.
**Endpoints:** `GET stores`; `POST customer/otp {phone,purpose}`; `POST customer/register`; `POST customer/login`; `GET customer/me`; `POST [portal]/apply-otp`; `POST [portal]/apply` (multipart); `POST [portal]/login`; `POST [portal]/login/verify`; `GET [portal]/me`; `POST [portal]/documents` (multipart); `POST session/logout`.
- [ ] Tests first (call handlers with `Request`): register→token→me; wrong OTP → 400 and no user; partner apply multipart → token → me shows `pending`; partner token on `/api/v1/mufassal/me` → 401; login (password → challenge → verify) → token; garbage JSON → 400; logout → me 401; unlisted Origin → no CORS header; stores lists approved only.
- [ ] Implement; run `npx vitest run` → all green.
- [ ] Commit.

### Task 2: Mobile workspace, shared UI and API client
**Files:** `fasily/mobile/package.json` (workspaces), `packages/ui/*`, `packages/api/*`.
- [ ] Tokens per D8, fonts, `Screen`, `Text` scale, `Button`, `Field`, `OtpField`, `Notice`, `StatusBadge`, `SeamProgress`, `SeamTimeline`, `EnvBanner`, `Logo`.
- [ ] `createApi(baseUrl, portal)` with token storage; typed calls for Task 1 endpoints.
- [ ] `npx tsc --noEmit` per package → clean. Commit.

### Task 3: Customer app
Tabs: الرئيسية (visitor hero + entry to stores), المتاجر (approved stores, no login), حسابي (login/register by OTP → profile, logout).
- [ ] Type-check; web export renders. Commit.

### Task 4: Partner app
Welcome (sign in / apply) → 5-step application with document picker → status screen (badge, timeline, documents, upload when allowed) → sign-in (password → SMS code), sign-out.
- [ ] Type-check; web export renders. Commit.

### Task 5: Mufassal app
Same structure as Task 4 with the 6-step Mufassal application.
- [ ] Type-check; web export renders. Commit.

### Task 6: End-to-end on the app web builds + preview
- [ ] Playwright (`fasily/mobile/e2e`): customer registers in the customer app; partner applies in the partner app and is not listed in the customer app's stores; owner approves on the website; store appears in the customer app; Mufassal applies in the Mufassal app.
- [ ] Phone-frame screenshots of key screens of all three apps sent to the owner.
- [ ] Commit and push.
