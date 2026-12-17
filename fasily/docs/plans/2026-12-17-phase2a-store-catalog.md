# Phase 2a — Store catalogue (fabrics, tailoring options, store page) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** An approved store adds fabrics (with photos and a full-thobe price) and chooses which tailoring options it offers (with optional extra prices) from the partner app; customers and visitors see them on the store's page in the customer app.

**Architecture:** New tables and a `catalog.ts` server module behind `/api/v1/store/*` (partner bearer, approved stores only) and public `/api/v1/stores/:id` + `/api/v1/media/fabric/:id`. Option catalogue is platform data seeded by migration; icons are drawn parametrically in `@fasily/ui`. Ordering stays closed (orders phase).

**Tech Stack:** as Phase 1b (Next.js 16 API, Postgres, Vitest; Expo SDK 58 apps, Playwright e2e). New: `expo-image-picker`.

**Spec:** `fasily/docs/01-requirements-and-operating-rules.md` — §9.2 (merchant adds fabrics, designs, prices), §10.2 (visitor browses approved stores, designs, fabrics, prices), D4 (no store before approval), D33 (fabric price = full thobe price; store extras on top). Owner references: `fasily/design/references/owner-2026-12-17/`.

## Global Constraints
- Only stores with status `approved` manage a catalogue or appear publicly; a suspended store's fabrics and photos disappear at once.
- A fabric is public only when `active` and it has at least one photo.
- Money is stored as integer halalas; prices are entered in riyals with at most 2 decimals. Fabric price 1–10,000 SAR; option extra 0–1,000 SAR.
- Photos: JPEG or PNG by content (magic bytes), ≤ 5 MB, ≤ 4 per fabric; EXIF/text metadata (e.g. GPS) is stripped before storing (PDPL).
- Every catalogue change is written to the audit log with the partner user as actor.
- A partner can only read or change its own catalogue (another store's fabric id → 404).
- Option catalogue (Arabic names exactly as the owner's references):
  - collar: عادي، عادي مخفي (the two remaining collar names are pending from the owner)
  - chest: {دائري، مثلث، مربع} × {—، سحاب} × {—، مخفي} → e.g. «دائري»، «دائري مخفي»، «دائري سحاب»، «دائري سحاب مخفي» (12)
  - pocket: {دائري، مربع، مشطوف، مخفي} × {—، جيب قلم} (8)
  - sleeve: سادة، كبك

## Review Focus
1. Partner token of store A editing store B's fabric or photo → 404, nothing changed.
2. Pending/suspended store: catalogue endpoints refuse (403) and public store page/media → 404.
3. Hidden fabric or fabric without photos never appears on the public store page.
4. Uploaded JPEG carrying EXIF GPS → stored and served bytes contain no EXIF.
5. Price inputs like "١٨٠", "180.555", "-5", "abc" → Arabic digits accepted, others refused with a message.

---

### Task 1: Catalogue data and server module
**Files:** Modify `fasily/app/src/db/schema.ts`; Create `fasily/app/drizzle/0004_*.sql` (generated + seed), `fasily/app/src/server/catalog.ts`, `fasily/app/src/server/image-meta.ts`; Test `fasily/app/tests/integration/catalog.test.ts`, `fasily/app/tests/unit/image-meta.test.ts`.
**Produces:** tables `fabrics`, `fabric_photos`, `design_options` (seeded), `store_options`; `catalog.ts`: `getCatalogForPartner(userId)`, `createFabric(userId, input)`, `updateFabric(userId, fabricId, input)`, `deleteFabric`, `addFabricPhoto(userId, fabricId, file)`, `removeFabricPhoto(userId, fabricId, photoId)`, `setStoreOptions(userId, [{code, extra}])`, `getPublicStore(storeId)`, `readFabricPhoto(photoId)`, `parseRiyals(s) → halalas | null`; `stripImageMetadata(bytes)`.
- [ ] Tests first for each Global Constraint and Review Focus item 1–5 at module level; watch them fail; implement; suite green; commit.

### Task 2: API v1 catalogue endpoints
**Files:** Modify `fasily/app/src/server/api-v1.ts`; Create routes under `fasily/app/src/app/api/v1/store/**`, `stores/[id]`, `media/fabric/[id]`; Test `fasily/app/tests/integration/api-v1-catalog.test.ts`.
- [ ] `GET store/catalog`, `POST store/fabrics`, `POST store/fabrics/:id` (update/activate), `POST store/fabrics/:id/delete`, `POST store/fabrics/:id/photos` (multipart `file`, body cap), `POST store/fabrics/:id/photos/:photoId/delete`, `POST store/options`; `GET stores/:id`; `GET media/fabric/:id` (image bytes, nosniff, short public cache). Tests first; commit.

### Task 3: Mobile client and option icons
**Files:** `fasily/mobile/packages/api/src/{types,client}.ts`; `fasily/mobile/packages/ui/src/OptionIcon.tsx` (parametric line drawings matching the owner's icons), `Chip.tsx`, `money.ts` (`formatSar`).
- [ ] Type-check; commit.

### Task 4: Partner app — store tools
**Files:** `fasily/mobile/apps/partner/src/app/catalog/{index,options}.tsx`, `catalog/fabric/[id].tsx`; Status shows a store-tools panel once approved.
- [ ] Fabrics list (photo, name, price, متاح/مخفي), fabric editor (season switch, fields, up to 4 photos via image picker, activate), options screen grouped by part with icons, toggles and extra price. Type-check, web export renders; commit.

### Task 5: Customer app — store page
**Files:** `fasily/mobile/apps/customer/src/app/store/[id].tsx`; stores list links to it; home uses the owner's fabric photo.
- [ ] Season chips (الكل / صيفي / شتوي), fabric cards, fabric detail sheet with photos, offered options with extras, honest "الطلب يفتح قريباً". Type-check; commit.

### Task 6: End-to-end and preview
- [ ] Extend `fasily/mobile/e2e/apps.spec.ts`: approved partner adds a fabric with a photo, activates it, offers options with an extra; customer sees it on the store page with the price; a hidden fabric is not shown. Screenshots, sheet to the owner, commit and push.
