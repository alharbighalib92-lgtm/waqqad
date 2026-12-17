# Language and Onboarding Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** First-launch language picker, welcome and three intro slides in the customer app, with the whole customer app (and its server messages) in Arabic or English.

**Architecture:** Language lives in a React context in `@fasily/ui` (default `ar`, so the partner and mufassal apps are unchanged). Direction comes from the root view's `direction` style, not native `I18nManager`, so switching is instant and web previews match phones. Customer strings sit in one typed dictionary (`en` must have every `ar` key). The server picks English when `Accept-Language` starts with `en`.

**Tech Stack:** Expo SDK 58 / expo-router / reanimated 4, Next.js route handlers, Vitest, Playwright.

**Spec:** `fasily/docs/specs/2026-12-17-language-and-onboarding-design.md`

## Global Constraints
- Black and white only: ink `#000`, paper `#fff`, linen `#f4f4f5`, thread `#6b6b70`, seam `#dcdcdf`, chalk `#a1a1a6`.
- Store keys: `fasily.customer.lang` ∈ {`ar`,`en`}, `fasily.customer.onboarded` = `"1"`.
- No Google/Apple sign-in buttons. Language cards show the Saudi and UK flags in circles (owner's request), from `flag-icons` SVGs (MIT) copied into `apps/customer/assets/flags/{sa,gb}.svg`; flags are the only colour allowed outside black and white.
- Partner and mufassal apps stay Arabic and RTL; their screens must look exactly as before.
- Motion respects reduced motion (`useReducedMotion`).
- Digits stay Latin in both languages (as today).

## Review Focus
1. A deep link opened on first launch (e.g. `/stores`) must still pass through the language screen, then land in the app.
2. Switching language from «حسابي» while signed in keeps the session and returns to the account tab, now in the other language.
3. English mode: an Arabic store name inside English text still reads correctly (mixed direction); the price `250 SAR` is not reversed.
4. Partner app after this change: text still right-aligned, root still RTL (shared `T` and `Field` changed).
5. The server answers in Arabic for a missing or unknown `Accept-Language` (the partner and mufassal apps send none).

---

### Task 1: Server messages in English for the customer API

**Files:**
- Modify: `fasily/app/src/server/api-v1.ts`
- Test: `fasily/app/tests/integration/api-v1.test.ts`

**Interfaces:**
- Produces: `wantsEnglish(req: Request): boolean` (internal); `tr(req, ar, en): string` (internal). Customer handlers `apiCustomerOtp`, `apiCustomerRegister`, `apiCustomerLogin`, `apiCustomerMe`, and the shared `unauthorized` / `notFound` / invalid-request messages answer in English when `accept-language` starts with `en`.

- [ ] **Step 1: Write the failing test** `it("answers the customer API in English when the app asks for it")`: `req()` gains an `opts.lang`. Bad phone `"123"` with `lang: "en"` → 400, `error` = `"Enter a valid Saudi mobile number, e.g. 05XXXXXXXX"`; same without lang → the Arabic message unchanged; login for an unknown number with `en` → 404 `"No account uses this number. Create one instead."`; `apiCustomerMe` without token, `en` → 401 `"Your session ended. Sign in again."`.
- [ ] **Step 2: Run** `npx vitest run tests/integration/api-v1.test.ts` — Expected: FAIL on the English text.
- [ ] **Step 3: Implement** `tr` and use it in the four customer handlers, `tooMany`, `unauthorized`, `notFound`.
- [ ] **Step 4: Run** the same command — Expected: PASS; then `npx vitest run` — all pass.
- [ ] **Step 5: Commit.**

### Task 2: Language context and shared pieces

**Files:**
- Create: `fasily/mobile/packages/ui/src/lang.tsx`
- Modify: `packages/ui/src/{Text,Field,Seam,StatusBadge,Brand,OtpField,index}.tsx`, `packages/api/src/{format,client,session,index}.ts(x)`
- Create: `fasily/mobile/vitest.config.ts`, `fasily/mobile/packages/api/src/format.test.ts`
- Modify: `fasily/mobile/package.json` (devDependency `vitest`, script `test`)

**Interfaces:**
- Produces (`@fasily/ui`): `type Lang = "ar" | "en"`; `LangProvider({ lang, children })`; `useLang(): Lang`; `isRtl(lang): boolean`. `T` sets `writingDirection` and `textAlign` start from the lang; `Field` aligns inputs by lang; `PickerField` default placeholder `"اختر"`/`"Choose"`; `STATUS_LABEL`/`STATUS_TEXT` keyed by lang.
- Produces (`@fasily/api`): `formatSar(halalas, lang = "ar")` → `"250 ر.س"` / `"250 SAR"`; `dayText(iso, lang = "ar")` → `"31 ديسمبر 2026"` / `"31 December 2026"`; `offerLine(o, lang = "ar")` → `"20% off summer fabrics until 31 December 2026"`; `formatDate(iso, withTime, lang = "ar")`; `labels(lang)` → `{ season, part, offerScope }`; `setApiLanguage(lang)` makes every request send `Accept-Language`; `deviceStore` (the get/set/clear used by sessions), exported.

- [ ] **Step 1: Write the failing test** `format.test.ts`: the values above for both langs; `labels("en").season.all === "All seasons"`; existing Arabic outputs unchanged (`formatSar(18050) === "180.50 ر.س"`).
- [ ] **Step 2: Run** `npx vitest run` in `fasily/mobile` — Expected: FAIL (missing lang param).
- [ ] **Step 3: Implement** the signatures above; keep every current export working for the partner app.
- [ ] **Step 4: Run** tests — Expected: PASS. Run `npm run typecheck` — Expected: no errors.
- [ ] **Step 5: Commit.**

### Task 3: Customer app in two languages

**Files:**
- Create: `fasily/mobile/apps/customer/src/strings.ts`, `apps/customer/src/strings.test.ts`, `apps/customer/src/lang.tsx`
- Modify: `apps/customer/src/app/_layout.tsx`, `(tabs)/_layout.tsx`, `(tabs)/index.tsx`, `(tabs)/stores.tsx`, `(tabs)/account.tsx`, `store/[id].tsx`, `apps/customer/app.json`

**Interfaces:**
- Produces: `STRINGS: { ar: Strings; en: Strings }` where `Strings = typeof ar` (functions allowed for parameterised text); `useT(): Strings`; `CustomerLangProvider` (loads `fasily.customer.lang`, holds `{ lang, setLang, onboarded, finishOnboarding }`, calls `setApiLanguage`, sets `document.dir`/`lang` on web); `useCustomerLang()`.
- Root view `direction` = `rtl`/`ltr`; Stack animation `slide_from_left` (ar) / `slide_from_right` (en); app.json `expo-localization` `supportsRTL: false, forcesRTL: false` (direction is ours).
- «حسابي» (signed in and signed out) gets a row «اللغة: العربية» / «Language: English» opening `/language`.

- [ ] **Step 1: Write the failing test** `strings.test.ts`: every key of `ar` exists in `en` with the same type; no empty string; English strings contain no Arabic letters except the language name «العربية».
- [ ] **Step 2: Run** — Expected: FAIL (module missing).
- [ ] **Step 3: Implement** the dictionary and move every Arabic UI string of the customer screens into it.
- [ ] **Step 4: Run** tests and typecheck — Expected: PASS.
- [ ] **Step 5: Commit.**

### Task 4: Language, welcome and intro screens

**Files:**
- Create: `apps/customer/assets/flags/{sa,gb}.svg`, `apps/customer/src/app/language.tsx`, `apps/customer/src/app/welcome.tsx`, `apps/customer/src/components/LanguageCards.tsx`, `apps/customer/assets/onboarding/{fabric,measure,deliver}.jpg`
- Modify: `apps/customer/src/app/_layout.tsx` (first-launch redirect), `fasily/mobile/e2e/apps.spec.ts`, `e2e/preview-sheet.mjs`

**Interfaces:**
- Consumes: Task 3's `useCustomerLang`, `useT`.
- `/language?then=welcome` (first launch) or `/language` (from settings → `router.back()`); `/welcome` shows the black welcome then the three slides; «ابدأ التصفح» / «تخطي» call `finishOnboarding()` then `router.replace("/")`.
- Redirect: while `onboarded` is false and the current route is not `/language` or `/welcome`, replace with `/language?then=welcome`.

- [ ] **Step 1: Write the failing e2e**: fresh customer context → «اختر لغتك» visible; choose English → heading "Choose your language" and `html[dir=ltr]`; Continue → "Your thobe, made to measure" → Get started → Next → Next → "Start browsing" → tab "Stores" visible; reload keeps English; Account → Language → العربية → «حسابي» tab visible and `html[dir=rtl]`. A second fresh context opening `/stores` first lands on the language screen (Review Focus 1). The existing journey first picks العربية and taps «تخطي».
- [ ] **Step 2: Run** `npm run e2e -- --trace off` — Expected: FAIL (no language screen).
- [ ] **Step 3: Implement** the screens and redirect.
- [ ] **Step 4: Run** e2e and `npm run typecheck` — Expected: PASS.
- [ ] **Step 5: Commit**, add a `sheet-language.png` to the preview sheet, copy it to `fasily/docs/preview/`.
