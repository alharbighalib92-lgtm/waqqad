-- FASILY platform: accounts (OTP login, sessions), verification, partner (store) and
-- Al-Mufassal onboarding, private documents, catalog, order workflow, home measurement
-- jobs, payouts, notifications, SUNMI devices, support, settings.
--
-- Sensitive identifiers (national ID, IBAN) are stored encrypted (AES-256-GCM, app key)
-- with an HMAC "blind index" so duplicates can be detected without decrypting.

-- ---------------------------------------------------------------- accounts
ALTER TABLE users
  ADD COLUMN email_verified_at timestamptz,
  ADD COLUMN suspended_reason  text,
  ADD COLUMN created_by        uuid REFERENCES users(id),
  ADD COLUMN updated_at        timestamptz NOT NULL DEFAULT now();
CREATE UNIQUE INDEX users_email_unique ON users (lower(email)) WHERE email IS NOT NULL AND email_verified_at IS NOT NULL;

-- One-time codes sent by SMS. Only a hash of the code is stored.
CREATE TABLE otp_codes (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  phone        text NOT NULL,
  code_hash    text NOT NULL,
  attempts     integer NOT NULL DEFAULT 0,
  expires_at   timestamptz NOT NULL,
  consumed_at  timestamptz,
  ip           text,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX otp_codes_phone_idx ON otp_codes (phone, created_at DESC);

-- Refresh-token sessions (rotation on every refresh; revocable per device).
CREATE TABLE sessions (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       uuid NOT NULL REFERENCES users(id),
  token_hash    text NOT NULL UNIQUE,
  device_label  text,
  ip            text,
  expires_at    timestamptz NOT NULL,
  last_used_at  timestamptz NOT NULL DEFAULT now(),
  revoked_at    timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX sessions_user_idx ON sessions (user_id) WHERE revoked_at IS NULL;

CREATE TABLE email_verifications (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL REFERENCES users(id),
  email       text NOT NULL,
  token_hash  text NOT NULL UNIQUE,
  expires_at  timestamptz NOT NULL,
  used_at     timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE addresses (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      uuid NOT NULL REFERENCES users(id),
  label        text,
  city         text NOT NULL,
  district     text NOT NULL,
  street       text NOT NULL,
  building_no  text,
  postal_code  text,
  additional_no text,
  short_address text,       -- Saudi National Address short code, e.g. RRRD2929
  details      text,
  lat          double precision,
  lng          double precision,
  is_default   boolean NOT NULL DEFAULT false,
  deleted_at   timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX addresses_user_idx ON addresses (user_id) WHERE deleted_at IS NULL;

-- ---------------------------------------------------------------- private documents
-- Files are encrypted on disk; there is no public URL. They are streamed only to their
-- owner and to staff with documents:read, and every staff view is audited.
CREATE TABLE documents (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_user_id uuid NOT NULL REFERENCES users(id),
  kind         text NOT NULL CHECK (kind IN
                 ('cr_certificate','iban_certificate','authorization_letter','ownership_proof',
                  'national_id','freelance_certificate','personal_photo','other')),
  mime         text NOT NULL CHECK (mime IN ('application/pdf','image/jpeg','image/png')),
  size_bytes   integer NOT NULL,
  sha256       text NOT NULL,
  storage_key  text NOT NULL UNIQUE,
  deleted_at   timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX documents_owner_idx ON documents (owner_user_id);

-- Public product images (served without login, never personal data).
CREATE TABLE media (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id     uuid NOT NULL REFERENCES stores(id),
  mime         text NOT NULL CHECK (mime IN ('image/jpeg','image/png','image/webp')),
  size_bytes   integer NOT NULL,
  storage_key  text NOT NULL UNIQUE,
  created_at   timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------- partners (stores)
ALTER TABLE stores
  ADD COLUMN trade_name         text,
  ADD COLUMN owner_name         text,
  ADD COLUMN contact_phone      text,
  ADD COLUMN contact_email      text,
  ADD COLUMN cr_number          text,
  ADD COLUMN cr_expiry          date,
  ADD COLUMN unified_number     text,
  ADD COLUMN vat_number         text,
  ADD COLUMN national_address   jsonb,
  ADD COLUMN iban_enc           text,
  ADD COLUMN iban_index         text,
  ADD COLUMN iban_last4         text,
  ADD COLUMN bank_name          text,
  ADD COLUMN description        text,
  ADD COLUMN city               text,
  ADD COLUMN logo_media_id      uuid REFERENCES media(id),
  ADD COLUMN featured_until     timestamptz,
  ADD COLUMN status_reason      text,
  ADD COLUMN submitted_at       timestamptz,
  ADD COLUMN reviewed_by        uuid REFERENCES users(id),
  ADD COLUMN reviewed_at        timestamptz,
  ADD COLUMN updated_at         timestamptz NOT NULL DEFAULT now();
CREATE UNIQUE INDEX stores_owner_unique ON stores (owner_user_id);
CREATE UNIQUE INDEX stores_cr_unique ON stores (cr_number) WHERE cr_number IS NOT NULL AND status <> 'rejected';
CREATE INDEX stores_status_idx ON stores (status);

ALTER TABLE products
  ADD COLUMN fabric_type     text,
  ADD COLUMN color           text,
  ADD COLUMN collar_type     text,
  ADD COLUMN cuff_type       text,
  ADD COLUMN description     text,
  ADD COLUMN tailoring_days  integer CHECK (tailoring_days BETWEEN 1 AND 90),
  ADD COLUMN image_ids       uuid[] NOT NULL DEFAULT '{}',
  ADD COLUMN updated_at      timestamptz NOT NULL DEFAULT now();

-- ---------------------------------------------------------------- Al-Mufassal
CREATE TABLE mufassal_profiles (
  user_id               uuid PRIMARY KEY REFERENCES users(id),
  status                text NOT NULL DEFAULT 'pending'
                        CHECK (status IN ('pending','under_review','approved','rejected','suspended','documents_required')),
  status_reason         text,
  national_id_enc       text NOT NULL,
  national_id_index     text NOT NULL,
  national_id_last4     text NOT NULL,
  freelance_doc_number  text NOT NULL,
  freelance_doc_expiry  date NOT NULL,
  region                text NOT NULL,
  city                  text NOT NULL,
  address               text NOT NULL,
  iban_enc              text NOT NULL,
  iban_index            text NOT NULL,
  iban_last4            text NOT NULL,
  bank_name             text NOT NULL,
  terms_accepted_at     timestamptz NOT NULL,
  online                boolean NOT NULL DEFAULT false,
  last_lat              double precision,
  last_lng              double precision,
  last_seen_at          timestamptz,
  submitted_at          timestamptz NOT NULL DEFAULT now(),
  reviewed_by           uuid REFERENCES users(id),
  reviewed_at           timestamptz,
  updated_at            timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX mufassal_national_id_unique ON mufassal_profiles (national_id_index) WHERE status <> 'rejected';
CREATE UNIQUE INDEX mufassal_freelance_unique ON mufassal_profiles (freelance_doc_number) WHERE status <> 'rejected';

-- Which documents belong to which application.
CREATE TABLE application_documents (
  subject_type  text NOT NULL CHECK (subject_type IN ('store','mufassal')),
  subject_id    uuid NOT NULL,
  document_id   uuid NOT NULL REFERENCES documents(id),
  PRIMARY KEY (subject_type, subject_id, document_id)
);

-- ---------------------------------------------------------------- verification
-- One row per check per applicant. A check passes only through an official provider
-- integration or an explicit staff review with a note; typing a number or uploading a
-- picture never passes a check on its own.
CREATE TABLE verification_checks (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  subject_type  text NOT NULL CHECK (subject_type IN ('store','mufassal')),
  subject_id    uuid NOT NULL,
  check_type    text NOT NULL CHECK (check_type IN
                  ('phone','email','identity','commercial_registration','freelance_document','iban','documents')),
  status        text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','passed','failed')),
  method        text,          -- otp, email_link, wathq, manual_review
  evidence      jsonb NOT NULL DEFAULT '{}'::jsonb,
  note          text,
  checked_by    uuid REFERENCES users(id),
  checked_at    timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (subject_type, subject_id, check_type)
);
CREATE INDEX verification_pending_idx ON verification_checks (status, created_at);

-- Signals for staff (e.g. the same IBAN on several accounts).
CREATE TABLE risk_flags (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  subject_type  text NOT NULL,
  subject_id    uuid NOT NULL,
  kind          text NOT NULL,
  details       jsonb NOT NULL DEFAULT '{}'::jsonb,
  resolved_by   uuid REFERENCES users(id),
  resolved_at   timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------- orders
ALTER TABLE orders DROP CONSTRAINT orders_status_check;
ALTER TABLE orders ADD CONSTRAINT orders_status_check CHECK (status IN
  ('pending_payment','new','confirmed','rejected','tailoring','quality_check','ready',
   'shipping','delivered','cancelled','refunded'));
ALTER TABLE orders
  ADD COLUMN commission_bps     integer,
  ADD COLUMN delivery_address   jsonb,
  ADD COLUMN customer_notes     text,
  ADD COLUMN rejection_reason   text,
  ADD COLUMN tracking_number    text,
  ADD COLUMN courier_name       text,
  ADD COLUMN delivered_at       timestamptz;

CREATE TABLE order_status_history (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  order_id    uuid NOT NULL REFERENCES orders(id),
  from_status text,
  to_status   text NOT NULL,
  actor_user_id uuid,
  actor_kind  text NOT NULL,        -- customer, partner, device, admin, system
  note        text,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX order_history_idx ON order_status_history (order_id, id);

CREATE TABLE reviews (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id    uuid NOT NULL UNIQUE REFERENCES orders(id),
  store_id    uuid NOT NULL REFERENCES stores(id),
  customer_id uuid NOT NULL REFERENCES users(id),
  rating      integer NOT NULL CHECK (rating BETWEEN 1 AND 5),
  comment     text,
  hidden      boolean NOT NULL DEFAULT false,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX reviews_store_idx ON reviews (store_id) WHERE NOT hidden;

-- ---------------------------------------------------------------- home measurement jobs
CREATE TABLE home_measurement_requests (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  number          bigint GENERATED ALWAYS AS IDENTITY (START WITH 500001) UNIQUE,
  customer_id     uuid NOT NULL REFERENCES users(id),
  address         jsonb NOT NULL,          -- snapshot of the customer's address
  city            text NOT NULL,
  lat             double precision NOT NULL,
  lng             double precision NOT NULL,
  preferred_time  timestamptz,
  notes           text,
  status          text NOT NULL DEFAULT 'new_request' CHECK (status IN
                    ('new_request','accepted','on_the_way','arrived','measurement_started',
                     'measurement_completed','submitted','cancelled')),
  mufassal_id     uuid REFERENCES users(id),
  accepted_at     timestamptz,
  submitted_at    timestamptz,
  measurement_profile_id uuid REFERENCES measurement_profiles(id),
  payout_halalas  integer NOT NULL,
  cancel_reason   text,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX home_requests_open_idx ON home_measurement_requests (city, status) WHERE status = 'new_request';
CREATE INDEX home_requests_mufassal_idx ON home_measurement_requests (mufassal_id);
CREATE INDEX home_requests_customer_idx ON home_measurement_requests (customer_id);

CREATE TABLE home_request_history (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  request_id  uuid NOT NULL REFERENCES home_measurement_requests(id),
  from_status text,
  to_status   text NOT NULL,
  actor_user_id uuid,
  created_at  timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------- payouts (money owed)
-- Payables are recorded as they are earned; transfers are recorded by finance with the
-- bank reference. Balance = earned - transferred.
CREATE TABLE payout_entries (
  id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  payee_type      text NOT NULL CHECK (payee_type IN ('store','mufassal')),
  payee_id        uuid NOT NULL,       -- stores.id or users.id (mufassal)
  entry_type      text NOT NULL CHECK (entry_type IN ('earning','transfer','adjustment')),
  amount_halalas  integer NOT NULL,    -- earning > 0, transfer < 0
  reference_type  text,                -- home_request, ledger, bank_transfer
  reference_id    text,
  bank_reference  text,
  note            text,
  created_by      uuid REFERENCES users(id),
  created_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (payee_type, reference_type, reference_id, entry_type)
);
CREATE INDEX payout_payee_idx ON payout_entries (payee_type, payee_id);

-- ---------------------------------------------------------------- notifications
CREATE TABLE notifications (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id     uuid NOT NULL REFERENCES users(id),
  type        text NOT NULL,
  title_ar    text NOT NULL,
  title_en    text NOT NULL,
  body_ar     text,
  body_en     text,
  data        jsonb NOT NULL DEFAULT '{}'::jsonb,
  read_at     timestamptz,
  pushed_at   timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX notifications_user_idx ON notifications (user_id, id DESC);

CREATE TABLE push_tokens (
  token       text PRIMARY KEY,
  user_id     uuid NOT NULL REFERENCES users(id),
  platform    text NOT NULL CHECK (platform IN ('ios','android','web')),
  created_at  timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------- SUNMI V2 devices
CREATE TABLE store_devices (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id      uuid NOT NULL REFERENCES stores(id),
  serial        text NOT NULL,
  model         text NOT NULL,
  label         text,
  token_hash    text NOT NULL UNIQUE,
  paired_by     uuid NOT NULL REFERENCES users(id),
  last_seen_at  timestamptz,
  revoked_at    timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX store_devices_store_idx ON store_devices (store_id) WHERE revoked_at IS NULL;

CREATE TABLE device_pairing_codes (
  code_hash   text PRIMARY KEY,
  store_id    uuid NOT NULL REFERENCES stores(id),
  created_by  uuid NOT NULL REFERENCES users(id),
  expires_at  timestamptz NOT NULL,
  used_at     timestamptz
);

-- ---------------------------------------------------------------- support
CREATE TABLE support_tickets (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  number      bigint GENERATED ALWAYS AS IDENTITY (START WITH 900001) UNIQUE,
  user_id     uuid NOT NULL REFERENCES users(id),
  category    text NOT NULL CHECK (category IN ('complaint','return','measurement','payment','delivery','account','other')),
  subject     text NOT NULL,
  order_id    uuid REFERENCES orders(id),
  status      text NOT NULL DEFAULT 'open' CHECK (status IN ('open','in_progress','waiting_customer','resolved','closed')),
  assigned_to uuid REFERENCES users(id),
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX support_tickets_status_idx ON support_tickets (status, created_at);

CREATE TABLE support_messages (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  ticket_id   uuid NOT NULL REFERENCES support_tickets(id),
  author_id   uuid NOT NULL REFERENCES users(id),
  from_staff  boolean NOT NULL,
  body        text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------- platform settings
-- Editable by the super admin only; every change is audited.
CREATE TABLE platform_settings (
  key         text PRIMARY KEY,
  value       jsonb NOT NULL,
  updated_by  uuid REFERENCES users(id),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE home_measurement_requests ADD COLUMN customer_rating integer CHECK (customer_rating BETWEEN 1 AND 5);
