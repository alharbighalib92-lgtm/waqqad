# FASILY: Phase 1 acceptance record

**Date:** 2026-12-16 · **Branch:** `claude/fasily-thobe-platform-did0jx`
**Checklist source:** `01-requirements-and-operating-rules.md` §10.1

**How it was run:**
- `npx vitest run`: 111/111 tests pass (after the final review fix pass). These are unit tests plus integration tests against a real PostgreSQL database (`fasily_test`).
- `npm run e2e -- --trace off`: one full browser journey passes. It runs on a separate database (`fasily_e2e`) through the real interface: password, SMS code and file upload.

| # | Acceptance item | Result | Evidence |
|---|---|---|---|
| 1 | Customer registration with an OTP-verified number succeeds; without a correct OTP it is refused | ✅ Pass | `customers.test.ts`: «creates a customer… when the OTP is right», «creates nothing when the OTP is wrong»; e2e step 1 (customer number FC-000001) |
| 2 | A second customer with the same mobile number is refused | ✅ Pass | `customers.test.ts`: «refuses the same phone twice in any shape» (05…, +966…, 9665…, Arabic-Indic digits) |
| 3 | Registering a store with all documents creates an account in Pending status | ✅ Pass | `partners.test.ts`: «creates a pending store with its documents»; e2e step 2 |
| 4 | A Pending store does not appear in any public query and cannot receive an order | ✅ Pass (display) · ⏳ Phase 2 (orders) | `partners.test.ts`: «never lists a store that is not approved» covers all five non-approved statuses; e2e steps 3, 5 and 6 (hidden, then shown after approval, then hidden after suspension). The ordering system does not exist yet, so that half is tested in Phase 2 on the same rule: `listPublicStores` = approved only |
| 5 | Uploading an expired document is refused | ✅ Pass | `partners.test.ts`: «refuses an expired CR»; `mufassals.test.ts`: «refuses an expired freelance document»; `accounts.test.ts`: «refuses an expired replacement document» |
| 6 | Registering a Mufassal with a valid document creates a Pending account that sees no measurement requests | ✅ Pass (registration) · ⏳ Phase 2/3 (requests) | `mufassals.test.ts`: «creates a pending Mufassal with documents». The Mufassal portal shows only the application status before approval. Measurement requests do not exist yet; their approval check is tested when they are built |
| 7 | A duplicate IBAN is flagged for review | ✅ Pass | `partners.test.ts`: «flags, but accepts, an IBAN used by another account»; the owner portal shows a red warning naming the other account |
| 8 | The verification officer approves, rejects or requests documents, and the decision, who made it and when are recorded | ✅ Pass | `accounts.test.ts`: allowed transitions, required reason, missing permission, «lets only one of two simultaneous decisions win», history and audit; e2e steps 4 and 6 plus the audit log in step 10 |
| 9 | A user without the permission cannot open another user's document, even by direct link | ✅ Pass | `files.test.ts`: another store, staff without permission, malformed id; e2e step 7 (store session gets 404 for a document link the owner opens with 200) |
| 10 | A new admin staff member has no permissions until the owner grants them | ✅ Pass | `access.test.ts`: «gives a new staff member no permission at all»; e2e step 8 (404 on every section by URL), then 8b (owner grants "review applications" only, staff sees the queue with a masked IBAN and no suspend power) |

## Additional checks

- **No hard-coded business numbers:** a grep of `src/` for `0.12 / 22 / 750 / 48`, excluding the settings catalog, found only `SA\d{22}`, the IBAN length (a fixed standard, not a setting).
- **Settings change with 2FA:** e2e step 9 changes the commission from 12% to 10% with an SMS code and the "new orders only" confirmation. The history shows old, new and who made the change. `settings-admin.test.ts` covers refusal without permission or with a wrong code.
- **The audit log cannot be edited:** `audit.test.ts` shows that UPDATE/DELETE on `audit_logs`, `settings_history` and `status_history` are rejected by the database itself.

## Not covered in Phase 1 (intentionally)

- A real SMS provider: the development environment shows the code on screen, and production refuses to send a code until a provider is configured.
- Orders, Mufassal requests, payments and notifications: Phases 2 to 4.
- The official terms: `/terms` is a clearly labelled operational draft and must be replaced with legal text before launch.

## Final review fixes (before merge)

An independent reviewer read the whole branch. These five findings were fixed, each with a test that failed first:

1. **Critical: one code worked across portals.** A customer sign-in code could complete the owner's sign-in, and the phone number was taken from client-sent state. Now each portal has its own code purpose, and step 2 reads the user from a server-signed challenge in an httpOnly cookie.
2. **Critical: staff could grant themselves permissions.** Staff with the "manage staff" permission could grant themselves every other permission. Staff management is now the owner's alone (§3, D11), and that permission has been removed.
3. **Important: approved accounts could change documents without review.** An approved account could replace its CR or freelance document and push the expiry date forward. Uploads are now accepted only while an account is waiting (pending, under review, or documents requested).
4. **Important: a missing APP_ENV meant development mode.** If APP_ENV was not set, the app fell back to development mode and showed codes on screen. Startup now fails without an explicit APP_ENV.
5. **Important: settings changes used up the sign-in code budget.** Each code type now has its own send limit, and one verified code covers settings changes in the same session for 10 minutes.
