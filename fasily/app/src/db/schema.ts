import {
  pgTable,
  pgEnum,
  uuid,
  text,
  timestamp,
  boolean,
  integer,
  bigserial,
  jsonb,
  date,
  primaryKey,
  uniqueIndex,
  index,
  check,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

export const userKind = pgEnum("user_kind", ["customer", "partner", "mufassal", "staff", "owner"]);
export const accountStatus = pgEnum("account_status", [
  "pending",
  "under_review",
  "documents_required",
  "approved",
  "rejected",
  "suspended",
]);
export const accountKind = pgEnum("account_kind", ["partner", "mufassal"]);
export const portal = pgEnum("portal", ["customer", "partner", "mufassal", "owner"]);

const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();

export const users = pgTable(
  "users",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    kind: userKind("kind").notNull(),
    fullName: text("full_name").notNull(),
    phone: text("phone").notNull(),
    email: text("email"),
    emailVerifiedAt: timestamp("email_verified_at", { withTimezone: true }),
    passwordHash: text("password_hash"),
    disabledAt: timestamp("disabled_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("users_kind_phone_uq").on(t.kind, t.phone)],
);

export const customers = pgTable("customers", {
  userId: uuid("user_id").primaryKey().references(() => users.id),
  customerNo: text("customer_no").notNull().unique(),
});

export const partners = pgTable(
  "partners",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerUserId: uuid("owner_user_id").notNull().references(() => users.id),
    tradeName: text("trade_name").notNull(),
    ownerName: text("owner_name").notNull(),
    crNumber: text("cr_number").notNull(),
    crExpiry: date("cr_expiry").notNull(),
    unifiedNumber: text("unified_number"),
    nationalAddress: text("national_address").notNull(),
    city: text("city").notNull(),
    iban: text("iban").notNull(),
    bankName: text("bank_name").notNull(),
    storeDescription: text("store_description").notNull(),
    status: accountStatus("status").notNull().default("pending"),
    statusReason: text("status_reason"),
    ibanFlagged: boolean("iban_flagged").notNull().default(false),
    termsAcceptedAt: timestamp("terms_accepted_at", { withTimezone: true }).notNull(),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("partners_cr_uq").on(t.crNumber), index("partners_status_idx").on(t.status)],
);

export const mufassals = pgTable(
  "mufassals",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull().references(() => users.id),
    nationalId: text("national_id").notNull(),
    freelanceDocNumber: text("freelance_doc_number").notNull(),
    freelanceDocExpiry: date("freelance_doc_expiry").notNull(),
    region: text("region").notNull(),
    city: text("city").notNull(),
    address: text("address").notNull(),
    iban: text("iban").notNull(),
    bankName: text("bank_name").notNull(),
    status: accountStatus("status").notNull().default("pending"),
    statusReason: text("status_reason"),
    ibanFlagged: boolean("iban_flagged").notNull().default(false),
    termsAcceptedAt: timestamp("terms_accepted_at", { withTimezone: true }).notNull(),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("mufassals_nid_uq").on(t.nationalId), index("mufassals_status_idx").on(t.status)],
);

export const documents = pgTable(
  "documents",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerKind: accountKind("owner_kind").notNull(),
    ownerId: uuid("owner_id").notNull(),
    ownerUserId: uuid("owner_user_id").notNull().references(() => users.id),
    docType: text("doc_type").notNull(),
    storageKey: text("storage_key").notNull(),
    mime: text("mime").notNull(),
    size: integer("size").notNull(),
    originalName: text("original_name").notNull(),
    expiresOn: date("expires_on"),
    uploadedBy: uuid("uploaded_by").notNull().references(() => users.id),
    supersededAt: timestamp("superseded_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index("documents_owner_idx").on(t.ownerKind, t.ownerId)],
);

export const statusHistory = pgTable("status_history", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  accountKind: accountKind("account_kind").notNull(),
  accountId: uuid("account_id").notNull(),
  fromStatus: accountStatus("from_status"),
  toStatus: accountStatus("to_status").notNull(),
  reason: text("reason"),
  actorUserId: uuid("actor_user_id").references(() => users.id),
  at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
});

export const otpCodes = pgTable(
  "otp_codes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    phone: text("phone").notNull(),
    purpose: text("purpose").notNull(),
    codeHash: text("code_hash").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    attempts: integer("attempts").notNull().default(0),
    consumedAt: timestamp("consumed_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index("otp_phone_purpose_idx").on(t.phone, t.purpose)],
);

export const sessions = pgTable("sessions", {
  id: uuid("id").primaryKey().defaultRandom(),
  tokenHash: text("token_hash").notNull().unique(),
  userId: uuid("user_id").notNull().references(() => users.id),
  portal: portal("portal").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
  createdAt: createdAt(),
});

export const staffPermissions = pgTable(
  "staff_permissions",
  {
    userId: uuid("user_id").notNull().references(() => users.id),
    permission: text("permission").notNull(),
    grantedBy: uuid("granted_by").notNull().references(() => users.id),
    grantedAt: timestamp("granted_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.permission] })],
);

export const auditLogs = pgTable(
  "audit_logs",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    actorUserId: uuid("actor_user_id").references(() => users.id),
    action: text("action").notNull(),
    entity: text("entity").notNull(),
    entityId: text("entity_id"),
    meta: jsonb("meta"),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("audit_at_idx").on(t.at), index("audit_entity_idx").on(t.entity, t.entityId)],
);

export const settings = pgTable("settings", {
  key: text("key").primaryKey(),
  value: jsonb("value"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  updatedBy: uuid("updated_by").references(() => users.id),
});

export const settingsHistory = pgTable("settings_history", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  key: text("key").notNull(),
  oldValue: jsonb("old_value"),
  newValue: jsonb("new_value"),
  actorUserId: uuid("actor_user_id").notNull().references(() => users.id),
  at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
});

export const rateEvents = pgTable(
  "rate_events",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    key: text("key").notNull(),
    at: timestamp("at", { withTimezone: true }).notNull().default(sql`now()`),
  },
  (t) => [index("rate_events_key_at_idx").on(t.key, t.at)],
);


/** Non-production only: OTP messages the console SMS provider "sent", so testers can read them. */
export const devSmsOutbox = pgTable("dev_sms_outbox", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  phone: text("phone").notNull(),
  body: text("body").notNull(),
  code: text("code").notNull(),
  at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
});

// ---------- store catalogue (phase 2a) ----------

export const fabricSeason = pgEnum("fabric_season", ["summer", "winter", "all"]);

/** A store's fabric. `price_halalas` is the full thobe price including tailoring (D33). */
export const fabrics = pgTable(
  "fabrics",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    partnerId: uuid("partner_id").notNull().references(() => partners.id),
    name: text("name").notNull(),
    season: fabricSeason("season").notNull(),
    color: text("color").notNull(),
    material: text("material").notNull(),
    priceHalalas: integer("price_halalas").notNull(),
    active: boolean("active").notNull().default(false),
    createdAt: createdAt(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("fabrics_partner_idx").on(t.partnerId), check("fabrics_price_positive", sql`${t.priceHalalas} > 0`)],
);

export const fabricPhotos = pgTable(
  "fabric_photos",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    fabricId: uuid("fabric_id").notNull().references(() => fabrics.id, { onDelete: "cascade" }),
    storageKey: text("storage_key").notNull(),
    mime: text("mime").notNull(),
    size: integer("size").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("fabric_photos_fabric_idx").on(t.fabricId)],
);

/** Which platform tailoring options (design-options.ts) a store offers, and the extra it charges. */
export const storeOptions = pgTable(
  "store_options",
  {
    partnerId: uuid("partner_id").notNull().references(() => partners.id),
    optionCode: text("option_code").notNull(),
    extraHalalas: integer("extra_halalas").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.partnerId, t.optionCode] }), check("store_options_extra_nonneg", sql`${t.extraHalalas} >= 0`)],
);

/** Store front (Project A): public contact details the store types for display (never the account phone, D6). */
export const storeProfiles = pgTable("store_profiles", {
  partnerId: uuid("partner_id").primaryKey().references(() => partners.id),
  contactPhone: text("contact_phone"),
  whatsapp: text("whatsapp"),
  district: text("district"),
  hours: text("hours"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const storeMediaKind = pgEnum("store_media_kind", ["banner", "logo", "gallery"]);

/** Banner, logo and gallery photos; served by id only while the store is approved. */
export const storeMedia = pgTable(
  "store_media",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    partnerId: uuid("partner_id").notNull().references(() => partners.id),
    kind: storeMediaKind("kind").notNull(),
    storageKey: text("storage_key").notNull(),
    mime: text("mime").notNull(),
    size: integer("size").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("store_media_partner_idx").on(t.partnerId)],
);

export const offerScope = pgEnum("offer_scope", ["all", "summer", "winter"]);

/** One dated discount per store; public only between its dates (Riyadh time). */
export const storeOffers = pgTable(
  "store_offers",
  {
    partnerId: uuid("partner_id").primaryKey().references(() => partners.id),
    title: text("title").notNull(),
    percent: integer("percent").notNull(),
    scope: offerScope("scope").notNull(),
    startsOn: date("starts_on").notNull(),
    endsOn: date("ends_on").notNull(),
    createdAt: createdAt(),
  },
  (t) => [check("store_offers_percent_range", sql`${t.percent} between 1 and 70`), check("store_offers_dates", sql`${t.endsOn} >= ${t.startsOn}`)],
);
