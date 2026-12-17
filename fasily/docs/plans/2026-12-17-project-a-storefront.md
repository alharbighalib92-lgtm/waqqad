# Project A — Store front (banner, logo, gallery, contact, offers) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Each approved store gets its own branded front — banner, logo, photo gallery, contact details and one dated discount offer — managed from the partner app and shown on the customer's store list and store page; the calligraphy logo replaces the typed wordmark.

**Architecture:** A new server module `storefront.ts` beside `catalog.ts` (same approved-store gate, same image pipeline: magic-byte sniff → `stripImageMetadata` → private media dir → served by id only while approved). Offer pricing is one pure function used by the public payload now and by ordering (Project B) later. Mobile: one partner screen, upgraded customer list/page, shared `Logo` in `@fasily/ui`.

**Tech Stack:** Next.js 16 route handlers, Drizzle + raw `pg`, Vitest; Expo 58 (expo-image-picker, expo-image-manipulator, reanimated 4, react-native-svg); Playwright e2e.

**Spec:** `fasily/docs/specs/2026-12-17-roadmap-and-store-page-design.md` (Project A section), within `fasily/docs/01-requirements-and-operating-rules.md` (D4, D6, D7, D12, D33).

## Global Constraints
- No store data is public unless `partners.status = 'approved'` (D4); suspension hides profile, media and offer at once.
- No fake ratings, offers or contact data (D7): ratings section reads «لا تقييمات بعد» until Project D.
- The store's public contact phone is a separate field the partner types for display; the account phone is never exposed (D6).
- Uploads: JPEG/PNG by magic bytes, ≤ 5 MB, metadata stripped; media served only by unguessable id.
- Every partner change is audited (`store.profile.update`, `store.media.add`, `store.media.remove`, `store.offer.set`, `store.offer.clear`).
- Money in integer halalas; sale price = `Math.round(price * (100 - percent) / 100)`.
- Arabic UI, RTL, black and white (D8); motion respects reduced-motion.

## Review Focus
1. Store A's token deleting store B's media id → 404 and file kept.
2. Offer with end date before today, or starting tomorrow → not public, no sale price.
3. Offer scope `summer` → only fabrics with season `summer` get a sale price.
4. Suspended store → `/api/v1/media/store/<id>` 404 and store absent from list.
5. Contact phone "٠٥٥١٢٣٤٥٦٧" accepted (Arabic digits), "12345" refused with a message.

---

### Task 1: Server storefront module

**Files:**
- Modify: `fasily/app/src/db/schema.ts` (+ `drizzle/0005_storefront.sql` via `npx drizzle-kit generate --name storefront`)
- Create: `fasily/app/src/server/storefront.ts`
- Test: `fasily/app/tests/integration/storefront.test.ts`

**Interfaces:**
- Produces tables: `store_profiles(partner_id pk→partners, contact_phone, whatsapp, district, hours, updated_at)`, `store_media(id, partner_id, kind enum banner|logo|gallery, storage_key, mime, size, created_at)`, `store_offers(partner_id pk→partners, title, percent int check 1..70, scope enum all|summer|winter, starts_on date, ends_on date, created_at)`.
- Produces in `storefront.ts`:
  - `getStorefront(userId) → { ok:true; profile: StoreProfile; media: StoreMedia[]; offer: StoreOffer|null } | Fail`
  - `saveProfile(userId, input: {contactPhone?, whatsapp?, district?, hours?}) → {ok:true; profile} | Fail` (400 with `errors`)
  - `addStoreMedia(userId, kind: "banner"|"logo"|"gallery", file) → {ok:true; media: StoreMedia[]} | Fail` — banner/logo replace the old one (file unlinked); gallery max 8.
  - `removeStoreMedia(userId, mediaId) → {ok:true; media} | Fail`
  - `setOffer(userId, {title, percent: string, scope, startsOn, endsOn}) → {ok:true; offer} | Fail`; `clearOffer(userId)`.
  - `salePrice(price: number, offer: {percent, scope}|null, season: Season) → number|null` (pure).
  - `publicStorefront(storeId) → { bannerUrl, logoUrl, gallery: string[], contact, offer: {title, percent, scope, endsOn}|null } | null` (offer only when `starts_on <= today(Asia/Riyadh) <= ends_on`).
  - `readStoreMedia(mediaId) → {bytes, mime}|null` (approved only; missing file → null).
  - Types: `StoreMedia = {id, kind, url}` with url `/api/v1/media/store/<id>`.

- [ ] **Step 1: Write the failing tests** — `storefront.test.ts`, reusing the `store()` helper pattern from `catalog.test.ts`:
  - saves contact: `"٠٥٥١٢٣٤٥٦٧"` → stored `0551234567`; `"12345"` → 400 with `errors.contactPhone`; whatsapp `"0112345678"` → 400; district > 40 chars → 400; empty strings clear fields.
  - banner replaced: two `addStoreMedia(…,"banner",JPEG)` → one banner row, first file gone from disk; stored bytes contain no `Exif`.
  - gallery: 8 adds ok, 9th → 400 `"الحد 8 صور"`.
  - store B removing store A's media → 404, row and file kept.
  - pending store → 403 on every write; `publicStorefront` null; `readStoreMedia` null.
  - offer validation: percent `"0"`, `"71"`, `"abc"` → 400; `endsOn` before `startsOn` → 400; `endsOn` in the past → 400; title 1 char → 400; `"٢٠"` → 20.
  - `salePrice(25000, {percent:20, scope:"summer"}, "summer") === 20000`; winter fabric → null; scope `all` → applies to every season; `salePrice(9999, {percent:15,scope:"all"},"all") === 8499`.
  - offer starting tomorrow → `publicStorefront().offer === null`; today..+7 → offer present.
  - audit rows written for each action name above.
- [ ] **Step 2:** `npx vitest run tests/integration/storefront.test.ts` → FAIL (module missing).
- [ ] **Step 3:** Implement schema, migration, `storefront.ts` (reuse `approvedStore`-style gate; export the gate and `mediaDir` helpers from `catalog.ts` rather than duplicating). Phone: `toAsciiDigits`, strip spaces/dashes; contact `^(05\d{8}|01\d{8}|9200\d{5}|800\d{7})$`, whatsapp `^05\d{8}$`.
- [ ] **Step 4:** same command → PASS; full `npx vitest run` green.
- [ ] **Step 5:** commit.

### Task 2: Server API and public payloads

**Files:** Modify `src/server/api-v1.ts`, `src/server/partners.ts` (`listPublicStores`), `src/server/catalog.ts` (`getPublicStore`); create routes `src/app/api/v1/store/front/route.ts` (GET), `store/front/profile/route.ts`, `store/front/media/route.ts` (multipart `file` + `kind`), `store/front/media/[id]/delete/route.ts`, `store/front/offer/route.ts`, `store/front/offer/delete/route.ts`, `media/store/[id]/route.ts`. Test: `tests/integration/api-v1-storefront.test.ts`.

**Interfaces:**
- Consumes Task 1.
- Produces: `GET /api/v1/stores` items gain `bannerUrl|null, logoUrl|null, offer: {title, percent}|null`; `GET /api/v1/stores/<id>` gains `store.{bannerUrl, logoUrl, gallery, contact:{phone, whatsapp, district, hours}}`, `offer`, and each fabric `salePrice: number|null`. Media headers same as fabric media.

- [ ] **Step 1: failing tests:** partner token round-trip of profile/media/offer through the routes (201/200), list and page payloads carry the new fields, fabric `salePrice` set for summer offer, media route 200 then 404 after suspension, customer token on `store/front` → 401.
- [ ] **Step 2:** run → FAIL. **Step 3:** implement. **Step 4:** run → PASS, full suite green. **Step 5:** commit.

### Task 3: Calligraphy logo

**Files:** Create `fasily/mobile/packages/ui/src/LogoMark.tsx` (SVG paths), `fasily/design/brand/fasily-logo.svg`; modify `Brand.tsx` (`Logo` renders the mark + «FASILY» caption + `sub`), web owner pages that use the typed wordmark if any.
- [ ] Trace the owner's logo (`fasily/design/references/owner-2026-12-17/logo-calligraphy.jpg`, copied from the upload) to a single-colour SVG (potrace via `pip install potracer` or equivalent), drop the drop-shadow and the thobe drawing for the mark; keep the thobe+mark lock-up as `fasily-logo-full.svg`. `inverse` renders white. Type-check; visual check in an exported screenshot; commit.

### Task 4: Partner app — store front screen

**Files:** Create `apps/partner/src/photos.ts` (move `preparePhoto` from `catalog/fabric/[id].tsx`, add `maxEdge` param), `apps/partner/src/app/storefront.tsx`; modify `components/StoreTools.tsx` (third row «واجهة المتجر»), `packages/api/src/{types,client}.ts`.

**Interfaces:** `api.store(token).front()`, `.saveFrontProfile(input)`, `.addFrontMedia(kind, form)`, `.removeFrontMedia(id)`, `.setOffer(input)`, `.clearOffer()`; types `StoreFront`, `StoreOfferInput`, `PublicStore` extended per Task 2.
- [ ] Screen sections: banner (16:9 preview, «تغيير البنر», max edge 1800), logo (circle preview, max edge 600), gallery grid up to 8 with ×, contact fields (Field, `ltr` for numbers), offer card (title, percent field, scope Segmented الكل/صيفي/شتوي, start/end with `maskDate`, «حفظ العرض» / «إيقاف العرض», live preview «خصم 20% على الأقمشة الصيفية حتى 2026-12-31»). Server errors shown per field. Type-check, web export; commit.

### Task 5: Customer app — list, store page, home

**Files:** Modify `apps/customer/src/app/(tabs)/stores.tsx`, `store/[id].tsx`, `(tabs)/index.tsx`.
- [ ] List card: banner (16:9, linen placeholder), logo overlapping, name/city, black offer badge «خصم 20%».
- [ ] Store page: banner hero with parallax on scroll (reanimated `useAnimatedScrollHandler`, off with reduced motion), logo on the banner edge, offer strip (title + «حتى …»), fabric cards with sale price and struck-through old price, gallery strip, contact buttons (`Linking.openURL("tel:…")`, `https://wa.me/966…`), «التقييمات — لا تقييمات بعد». Store without banner/logo keeps today's look.
- [ ] Home: the new logo; a «محلات الثياب» category card (cuff photo) leading to stores.
- [ ] Type-check; commit.

### Task 6: End-to-end and preview
- [ ] Extend `fasily/mobile/e2e/apps.spec.ts`: approved partner sets banner, logo, one gallery photo, contact phone, a 20% summer offer from today; customer sees the badge on the list, «200 ر.س» and struck «250 ر.س», the contact button, the gallery; API check that a winter fabric has `salePrice: null`. Screenshots → `sheet-storefront.png`, sent to the owner; commit and push.
