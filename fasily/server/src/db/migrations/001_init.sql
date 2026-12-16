-- FASILY core schema: accounts (minimal), stores, catalog, orders, payments, ledger,
-- audit log and Bodygram measurements. Money is always integer halalas (1 SAR = 100).

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- Accounts are created and verified (phone OTP, documents) by the auth/verification
-- service. This API reads them to enforce roles and status on the server side.
CREATE TABLE users (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  role              text NOT NULL CHECK (role IN ('customer','partner','mufassal','admin','super_admin')),
  status            text NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended')),
  full_name         text,
  phone             text UNIQUE,      -- Saudi mobile, 05xxxxxxxx
  email             text,
  phone_verified_at timestamptz,
  -- Fine-grained permissions for admin staff, e.g. {"payments:refund"}. super_admin has all.
  permissions       text[] NOT NULL DEFAULT '{}',
  created_at        timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE stores (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_user_id uuid NOT NULL REFERENCES users(id),
  name          text NOT NULL,
  status        text NOT NULL DEFAULT 'pending'
                CHECK (status IN ('pending','under_review','approved','rejected','suspended','documents_required')),
  approved_by   uuid REFERENCES users(id),
  approved_at   timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE products (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id       uuid NOT NULL REFERENCES stores(id),
  name           text NOT NULL,
  price_halalas  integer NOT NULL CHECK (price_halalas > 0),
  active         boolean NOT NULL DEFAULT true,
  created_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX products_store_idx ON products(store_id);

CREATE TABLE measurement_profiles (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id           uuid NOT NULL REFERENCES users(id),
  source            text NOT NULL CHECK (source IN
                      ('bodygram_photo','bodygram_stats','bodygram_scanner','manual','mufassal','existing_thobe')),
  label             text,
  bodygram_scan_id  text UNIQUE,
  status            text NOT NULL CHECK (status IN ('success','failure')),
  error_code        text,
  input             jsonb NOT NULL DEFAULT '{}'::jsonb,  -- age, gender, height_mm, weight_g (never photos)
  measurements      jsonb,                               -- raw Bodygram list [{name, unit, value}]
  thobe             jsonb,                               -- derived thobe sizes in cm
  body_composition  jsonb,
  posture           jsonb,
  created_at        timestamptz NOT NULL DEFAULT now(),
  deleted_at        timestamptz
);
CREATE INDEX measurement_profiles_user_idx ON measurement_profiles(user_id) WHERE deleted_at IS NULL;

-- One row per scan token handed to a phone. Its id is sent to Bodygram as customScanId,
-- so a finished scan can only be claimed by the user the token was issued to.
CREATE TABLE bodygram_scan_sessions (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id           uuid NOT NULL REFERENCES users(id),
  token_expires_at  timestamptz NOT NULL,
  status            text NOT NULL DEFAULT 'open' CHECK (status IN ('open','completed')),
  bodygram_scan_id  text UNIQUE,
  profile_id        uuid REFERENCES measurement_profiles(id),
  created_at        timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE orders (
  id                      uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  number                  bigint GENERATED ALWAYS AS IDENTITY (START WITH 100001) UNIQUE,
  customer_id             uuid NOT NULL REFERENCES users(id),
  store_id                uuid NOT NULL REFERENCES stores(id),
  measurement_profile_id  uuid REFERENCES measurement_profiles(id),
  status                  text NOT NULL DEFAULT 'pending_payment' CHECK (status IN
                            ('pending_payment','new','confirmed','tailoring','quality_check','ready',
                             'shipping','delivered','cancelled','refunded')),
  subtotal_halalas        integer NOT NULL CHECK (subtotal_halalas > 0),
  vat_halalas             integer NOT NULL CHECK (vat_halalas >= 0),
  total_halalas           integer NOT NULL CHECK (total_halalas = subtotal_halalas + vat_halalas),
  currency                text NOT NULL DEFAULT 'SAR',
  paid_at                 timestamptz,
  created_at              timestamptz NOT NULL DEFAULT now(),
  updated_at              timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX orders_customer_idx ON orders(customer_id);
CREATE INDEX orders_store_idx ON orders(store_id);

CREATE TABLE order_items (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id            uuid NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  product_id          uuid NOT NULL REFERENCES products(id),
  name                text NOT NULL,
  unit_price_halalas  integer NOT NULL,
  quantity            integer NOT NULL CHECK (quantity BETWEEN 1 AND 20)
);

CREATE TABLE payments (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id            uuid NOT NULL REFERENCES orders(id),
  customer_id         uuid NOT NULL REFERENCES users(id),
  provider            text NOT NULL CHECK (provider IN ('tap','moyasar')),
  checkout_ref        text UNIQUE,  -- Tap charge id / Moyasar payment intent id
  checkout_expires_at timestamptz,
  provider_payment_id text UNIQUE,  -- Tap chg_... / Moyasar payment id
  status              text NOT NULL DEFAULT 'created' CHECK (status IN
                        ('created','initiated','paid','failed','authorized','captured',
                         'refunded','voided','canceled','flagged')),
  amount_halalas      integer NOT NULL CHECK (amount_halalas > 0),
  refunded_halalas    integer NOT NULL DEFAULT 0,
  -- What the provider actually charged, when it differs from amount_halalas (flagged).
  charged_halalas     integer CHECK (charged_halalas >= 0),
  currency            text NOT NULL DEFAULT 'SAR',
  method              text,       -- e.g. mada, visa, mastercard, apple_pay, stc_pay, creditcard
  card_company        text,
  last4               text,
  failure_message     text,
  flag_reason         text,       -- why a payment needs a human: amount mismatch, duplicate, ...
  live                boolean,
  paid_at             timestamptz,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX payments_order_idx ON payments(order_id);
CREATE INDEX payments_status_idx ON payments(status);

-- Refunds requested from the provider (admin refunds and automatic duplicate refunds).
CREATE TABLE payment_refunds (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_id          uuid NOT NULL REFERENCES payments(id),
  provider_refund_id  text UNIQUE,
  amount_halalas      integer NOT NULL CHECK (amount_halalas > 0),
  status              text NOT NULL DEFAULT 'requested' CHECK (status IN ('requested','pending','succeeded','failed')),
  reason              text NOT NULL,
  requested_by        uuid REFERENCES users(id),
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX payment_refunds_payment_idx ON payment_refunds(payment_id);

-- Provider webhook deliveries, deduplicated (providers retry failed deliveries).
CREATE TABLE payment_events (
  id            text PRIMARY KEY,   -- provider:event-id
  provider      text NOT NULL,
  type          text NOT NULL,
  live          boolean,
  provider_payment_id text,
  payload       jsonb NOT NULL,
  received_at   timestamptz NOT NULL DEFAULT now(),
  processed_at  timestamptz,
  error         text
);

-- Double-entry style money trail for every paid/refunded order (auditable finance).
CREATE TABLE ledger_entries (
  id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  order_id        uuid NOT NULL REFERENCES orders(id),
  payment_id      uuid NOT NULL REFERENCES payments(id),
  store_id        uuid REFERENCES stores(id),
  account         text NOT NULL CHECK (account IN ('platform_commission','store_payable','vat_payable')),
  entry_type      text NOT NULL CHECK (entry_type IN ('sale','refund')),
  amount_halalas  integer NOT NULL,   -- positive for sale, negative for refund
  created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ledger_order_idx ON ledger_entries(order_id);

CREATE TABLE audit_logs (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  actor_user_id uuid,
  actor_role    text,
  action        text NOT NULL,
  entity_type   text NOT NULL,
  entity_id     text,
  details       jsonb NOT NULL DEFAULT '{}'::jsonb,
  ip            text,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_entity_idx ON audit_logs(entity_type, entity_id);
