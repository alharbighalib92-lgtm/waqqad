# FASILY | فَصْلِي — Payments & AI Measurement API

Backend for the FASILY platform: **real payments through Moyasar** (mada, Visa, Mastercard, **Apple Pay**, **STC Pay**) and **AI body measurement through Bodygram**.

- `server/` — Node.js 22 + Fastify + PostgreSQL API
- `client/` — browser modules for checkout and the Bodygram camera scanner. They add behaviour only, with no styling, because the approved FASILY design is applied by the front-end team.

---

## بالعربي — الملخص

**الدفع (Moyasar):** الخادم يحسب مبلغ الطلب من قاعدة البيانات وينشئ *Payment Intent* في Moyasar يثبّت المبلغ والعملة ورقم الطلب، فلا يستطيع التطبيق تغيير السعر. بيانات البطاقة وتوكن Apple Pay تذهب من جهاز العميل إلى Moyasar مباشرة ولا تمر على خوادم فصلي (متطلب PCI). لا يُعتمد الطلب كـ"مدفوع" إلا بعد أن يقرأ الخادم الدفعة من Moyasar بالمفتاح السري ويطابق المبلغ والعملة ورقم الطلب. الطرق المدعومة: مدى، فيزا، ماستركارد (مع 3-D Secure)، Apple Pay، STC Pay. يوجد Webhook موثّق بسر، ودفتر مالي (عمولة فصلي 12٪، مستحق المتجر، ضريبة 15٪)، واسترداد جزئي أو كامل بصلاحية مالية فقط، واسترداد تلقائي لأي دفعة مكررة، وسجل تدقيق لكل عملية.

**القياس الذكي (Bodygram):** مفتاح Bodygram لا يخرج من الخادم أبداً. طريقتان:
1. **ماسح Bodygram بالكاميرا:** الخادم يصدر جلسة قياس (Scan Token) مربوطة بالعميل، والتطبيق يفتح الماسح، وعند الانتهاء يتحقق الخادم أن القياس يخص هذه الجلسة نفسها.
2. **API مباشر:** إرسال العمر والجنس والطول والوزن (مع صورتين أمامية وجانبية اختيارياً). الصور لا تُخزَّن.

النتيجة تُحفظ في "مقاساتك" مع تحويلها إلى مقاسات الثوب بالسنتيمتر (الرقبة، الياقة، الصدر، الخصر، عرض الكتف، طول الكم، طول الثوب...)، مع المجسم ثلاثي الأبعاد (‎.obj) لصاحب الحساب فقط، وإمكانية حذف البيانات نهائياً من فصلي ومن Bodygram (متوافق مع نظام حماية البيانات الشخصية PDPL).

**الصلاحيات:** تُفرض في الخادم وليس في الواجهة فقط. الحساب الموقوف يُمنع فوراً، والعميل يجب أن يكون رقم جواله موثقاً، وموظف الإدارة يحتاج صلاحية صريحة (`payments:read` / `payments:refund`)، والمالك (super_admin) يملك كل الصلاحيات.

---

## Platform API (all five systems) — منظومة فصلي

> بالعربي: الخادم يغطي الآن الأنظمة الخمسة: تطبيق العميل ووضع الزائر، تطبيق المتاجر، تطبيق المفصّل، لوحة الإدارة، والسوبر أدمن. كل الصلاحيات تُطبق في الخادم، والآيبان والهوية مشفرة ولا تظهر كاملة، والمستندات خاصة ومشفرة، وكل عملية حساسة تُسجل في سجل التدقيق. لا يُعتمد أي متجر أو مفصّل إلا بعد اجتياز كل فحوصات التحقق بمراجعة موثقة.

| System | Base paths |
|---|---|
| Accounts (OTP, sessions, profile, addresses, notifications) | `/v1/auth/*`, `/v1/me/*`, `/v1/notifications` |
| Visitor mode (no login) | `GET /v1/catalog/stores`, `/v1/catalog/stores/:id`, `/products`, `/reviews`, `/v1/catalog/products/:id`, `/v1/media/:id` |
| Customer | `/v1/orders` (+ `/cancel`, `/review`), `/v1/orders/:id/checkout`, `/v1/measurements/*` (AI scan, `manual`, `home-requests`), `/v1/support/tickets` |
| FASILY Partner | `/v1/partner/application`, `/products`, `/media`, `/logo`, `/dashboard`, `/orders`, `/orders/:id/status`, `/devices` |
| SUNMI V2 device | `POST /v1/devices/pair`, `/v1/device/feed`, `/v1/device/orders`, `/orders/:id/status`, `/orders/:id/receipt?type=store|customer` |
| AL-MUFASSAL | `/v1/mufassal/application`, `/availability`, `/home`, `/jobs/available`, `/jobs/:id/accept`, `/jobs/:id/status`, `/jobs/:id/submit`, `/earnings` |
| Admin Dashboard | `/v1/admin/overview`, `/customers`, `/users/:id/suspend`, `/partners`, `/mufassals`, `/verifications`, `/risk-flags`, `/documents/:id`, `/orders`, `/payments`, `/finance/summary`, `/finance/payables`, `/payouts`, `/stores/:id/featured`, `/reviews/:id/visibility`, `/support/tickets`, `/audit-logs` |
| Super Admin | `/v1/admin/staff`, `/v1/admin/permissions`, `/v1/admin/settings` (+ `scripts/create-super-admin.js` for the first owner) |

**Rules enforced on the server:**
- Customers need a verified phone (OTP). Admin roles cannot self-register.
- Stores and Al-Mufassal work only after approval. Approval is refused until phone, email, CR/identity, freelance document, IBAN and documents all pass, no document expires within `DOCUMENT_MIN_VALID_DAYS`, and no risk flag (e.g. a duplicate IBAN) is open.
- A check passes only from OTP/email, or from a staff review with a note saying what was checked and where.
- An hourly sweep moves accounts with expired documents to `documents_required`.
- Order status follows a strict sequence. A store rejection or an admin cancellation needs a reason and refunds the customer automatically.
- Stores see customer contact details only while an order is active. Al-Mufassal see street and phone only after accepting, and only while the job is active. Staff need `customers:pii` to see full phone numbers.
- Commission is locked on each order when it is created.

**Needs a decision or a provider before go-live:**
- SMS provider for OTP: `SMS_PROVIDER` must be connected.
- Official verification sources (Wathq for CR, Nafath/Absher for identity, the freelance platform, IBAN name match). Until they are integrated, staff verify manually and record evidence.
- Whether every store is VAT-registered. FASILY currently adds 15% VAT to every order, and tax invoices (ZATCA QR) are printed only for stores with a VAT number.
- Who pays for home measurement. The customer is not charged; the Al-Mufassal earns `MUFASSAL_PAYOUT_HALALAS`.
- ZATCA phase 2 (e-invoice integration).
- Courier API integration.
- Wallet, coupons and saved cards.
- The apps' UI, which waits for the approved design files.

## Payment provider: Tap (default) or Moyasar

`PAYMENT_PROVIDER=tap` (default) uses **Tap Payments**; `PAYMENT_PROVIDER=moyasar` switches to Moyasar. Both run through the same API, database and ledger.

**Tap flow:**
- `POST /v1/orders/:id/checkout` creates a Tap charge with the amount from the database and returns `redirect_url`. Tap's hosted page shows mada, Visa/Mastercard, Apple Pay and STC Pay, whichever are enabled on your Tap account. To show only one method, send `{ "source": "src_sa.mada" | "src_sa.stcpay" | "src_card" }`.
- Native iOS Apple Pay: send `{ "apple_pay_token": <PKPayment.token.paymentData> }`. The server exchanges it with Tap and charges it immediately. Register your Apple Pay merchant CSR/certificate through Tap first.
- Tap returns the customer to `/v1/payments/callback?tap_id=chg_...`. The server reads the charge from Tap, then redirects to `APP_RETURN_URL`.
- Webhooks arrive at `/v1/webhooks/tap` and are verified with the `hashstring` HMAC.
- Refunds use `POST /v1/admin/payments/:id/refund`. Tap does not support void: captured payments are refunded instead.

**Keys:** `TAP_SECRET_KEY` / `TAP_PUBLIC_KEY` come only from your server's secret store. Never put them in code, in the app or in git. Use `sk_test_` until go-live.

> الدفع عبر Tap: الخادم ينشئ عملية الدفع بالمبلغ من قاعدة البيانات، والعميل يدفع في صفحة Tap (مدى، فيزا/ماستركارد، Apple Pay، STC Pay)، ثم يتحقق الخادم من Tap قبل اعتماد الطلب. المفاتيح السرية لا توضع في الكود أبداً.

## Quick start (development)

```bash
cd fasily/server
npm install
cp .env.example .env     # fill in test keys (sk_test_ / pk_test_)
npm run migrate          # creates tables in DATABASE_URL
npm start
npm test                 # 28 tests; needs a PostgreSQL database (TEST_DATABASE_URL)
```

Until the FASILY auth (phone OTP) service is connected, `node scripts/issue-dev-token.js <user-uuid>` prints a one-hour access token. It refuses to run in production.

## Accounts to set up

| Provider | Where | Values |
|---|---|---|
| Moyasar | dashboard.moyasar.com → Settings → API Keys | `MOYASAR_SECRET_KEY`, `MOYASAR_PUBLISHABLE_KEY` |
| Moyasar webhook | Settings → Webhooks: URL `{PUBLIC_API_URL}/v1/webhooks/moyasar`, events `payment_paid`, `payment_failed`, `payment_refunded`, `payment_voided`, `payment_authorized`, `payment_captured` | same random string in *Secret token* and `MOYASAR_WEBHOOK_SECRET`. The server answers Moyasar's verification code automatically. |
| Apple Pay (web) | Settings → Apple Pay Domains: add the domain the checkout page runs on, upload the association file to `/.well-known/apple-developer-merchantid-domain-association`, Validate, Register | `APPLE_PAY_DOMAIN` |
| Apple Pay (iOS app) | Apple Developer account → Merchant ID + payment processing certificate uploaded to Moyasar (Settings → Apple Pay Certificates) | — |
| STC Pay | enabled on the Moyasar account | — |
| Bodygram | platform.bodygram.com → Account page (5 free scans, then contact sales) | `BODYGRAM_ORG_ID`, `BODYGRAM_API_KEY` |

## API

All amounts are integer **halalas** (100 = 1 SAR). Customer endpoints need `Authorization: Bearer <token>`.

### Orders and payments

| Method | Path | Who | What |
|---|---|---|---|
| POST | `/v1/orders` | customer | `{store_id, items:[{product_id, quantity}], measurement_profile_id?}`, priced on the server from the database, plus 15% VAT. Approved stores only. |
| GET | `/v1/orders`, `/v1/orders/:id` | customer | own orders |
| POST | `/v1/orders/:id/checkout` | customer | creates a Moyasar payment intent; returns `intent {id, client_secret}`, amount, publishable key, Apple Pay config |
| POST | `/v1/payments/:paymentId/confirm` | customer | `{moyasar_payment_id}` after Apple Pay / STC Pay / form completion; the server re-reads it from Moyasar |
| GET | `/v1/orders/:id/payments` | customer | payment status (polling) |
| GET | `/v1/payments/callback` | Moyasar redirect | 3-D Secure return URL: reconciles, then redirects to `APP_RETURN_URL?order_id=&payment_id=&status=` |
| POST | `/v1/payments/applepay/validate-merchant` | Apple Pay sheet | merchant validation through Moyasar (Apple gateway URLs only) |
| POST | `/v1/webhooks/moyasar` | Moyasar | authenticated by `secret_token`, deduplicated, retried |
| GET | `/v1/admin/payments?status=flagged` | admin `payments:read` | finance list |
| POST | `/v1/admin/payments/:id/refund` | admin `payments:refund` | `{amount?, reason}`, partial or full |
| POST | `/v1/admin/payments/:id/void` | admin `payments:refund` | `{reason}` |
| POST | `/v1/admin/payments/:id/sync` | admin `payments:read` | re-read from Moyasar |

**Payment safety rules in the code:** an order becomes paid only inside `reconcile()`. It fetches the payment from Moyasar with the secret key and checks `metadata.order_id`, `metadata.payment_id`, amount and currency against the database. If anything differs, the payment is marked `flagged` and the order stays unpaid. Status in URLs or webhook bodies is never trusted. A second charge for an already-paid order is refunded automatically.

### Paying from each platform

- **Web (mada / Visa / Mastercard / Apple Pay / STC Pay):** `client/fasily-checkout.js` → `mountCheckout({apiBase, accessToken, orderId, element})` renders the Moyasar form bound to the intent. See `client/example.html`.
- **iOS app, Apple Pay (native PassKit):** call `/checkout`, show `PKPaymentRequest` (merchant ID, `SA`, `SAR`, networks `mada, visa, masterCard`), then in `didAuthorizePayment` post to Moyasar with the **publishable** key:
  ```
  POST https://api.moyasar.com/v1/payment_intents/{intent.id}/fulfill
  Authorization: Basic base64(pk_live_xxx:)
  {"client_secret": "<intent.client_secret>",
   "source": {"type": "applepay", "token": "<String(data: payment.token.paymentData, encoding: .utf8)>"}}
  ```
  Then call `POST /v1/payments/{payment_id}/confirm` with the returned payment `id`.
- **STC Pay (custom UI in apps):** fulfil with `"source": {"type": "stcpay", "mobile": "05xxxxxxxx"}`. Then submit the OTP to the returned `source.transaction_url` with `otp_value`, and call `/confirm`.
- **Cards in apps:** use the Moyasar iOS / Android / Flutter SDK or a WebView of the web checkout. Card numbers must never be sent to the FASILY server.

### Measurements (Bodygram)

| Method | Path | What |
|---|---|---|
| POST | `/v1/measurements/scan-sessions` | `{locale: 'ar'\|'en', prefill?: {age, gender, height_cm, weight_kg}}` returns `scanner_url` (hosted Bodygram Scanner) |
| POST | `/v1/measurements/scan-sessions/:id/complete` | `{scan_id}` from the scanner's `type: 2` message. Accepted only if the scan was made with this session's token. |
| POST | `/v1/measurements/scans` | direct: `{age, gender, height_cm, weight_kg, front_photo?, right_photo?}` (base64 JPEG). Returns 201, or 422 with `error_code` when Bodygram rejects the photos. |
| GET | `/v1/measurements`, `/v1/measurements/:id` | own profiles with `thobe` sizes in cm |
| GET | `/v1/measurements/:id/avatar.obj` | 3D avatar (Wavefront OBJ) |
| DELETE | `/v1/measurements/:id` | erase here and at Bodygram |

Web scanner: `client/fasily-bodygram-scanner.js` → `openBodygramScanner({apiBase, accessToken, container, onProfile})`. In Android/iOS WebViews, load `scanner_url` and listen through `window.BGScanflowJSWebviewInterface` (`onSuccess` gives the `scanId`). Scanning is limited to 10 scans per customer per hour, because every scan uses Bodygram quota.

The `thobe` sizes are **body** measurements (`neck`, `collar`, `chest`, `waist`, `hip`, `shoulderWidth`, `sleeveLength`, `upperArm`, `wrist`, `thobeLength`, ...). The store adds its own ease when cutting.

## Before go-live (from the FASILY acceptance list)

- [ ] Test with Moyasar test keys. Test cards and Apple Pay test amounts (200–300 SAR = approved) are in Moyasar's docs. STC Pay test OTP: `123456`.
- [ ] Register the Apple Pay domain and set up the iOS merchant certificate.
- [ ] Switch to `sk_live_`/`pk_live_` keys. The server refuses mixed test/live keys in production.
- [ ] Restrict the Moyasar secret key to the server's IPs (Moyasar dashboard → Allowed IPs).
- [ ] Buy Bodygram scans beyond the 5 free ones.
- [ ] Connect the FASILY auth service (phone OTP) to issue tokens signed with `JWT_SECRET`.

Not in this module yet: partner/store and Al-Mufassal apps, document verification (commercial register, freelance permit, IBAN), SUNMI V2, notifications, delivery, and store payouts. The schema and ledger are ready for them.
