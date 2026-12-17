CREATE TYPE "public"."offer_scope" AS ENUM('all', 'summer', 'winter');--> statement-breakpoint
CREATE TYPE "public"."store_media_kind" AS ENUM('banner', 'logo', 'gallery');--> statement-breakpoint
CREATE TABLE "store_media" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"partner_id" uuid NOT NULL,
	"kind" "store_media_kind" NOT NULL,
	"storage_key" text NOT NULL,
	"mime" text NOT NULL,
	"size" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "store_offers" (
	"partner_id" uuid PRIMARY KEY NOT NULL,
	"title" text NOT NULL,
	"percent" integer NOT NULL,
	"scope" "offer_scope" NOT NULL,
	"starts_on" date NOT NULL,
	"ends_on" date NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "store_offers_percent_range" CHECK ("store_offers"."percent" between 1 and 70),
	CONSTRAINT "store_offers_dates" CHECK ("store_offers"."ends_on" >= "store_offers"."starts_on")
);
--> statement-breakpoint
CREATE TABLE "store_profiles" (
	"partner_id" uuid PRIMARY KEY NOT NULL,
	"contact_phone" text,
	"whatsapp" text,
	"district" text,
	"hours" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "store_media" ADD CONSTRAINT "store_media_partner_id_partners_id_fk" FOREIGN KEY ("partner_id") REFERENCES "public"."partners"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "store_offers" ADD CONSTRAINT "store_offers_partner_id_partners_id_fk" FOREIGN KEY ("partner_id") REFERENCES "public"."partners"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "store_profiles" ADD CONSTRAINT "store_profiles_partner_id_partners_id_fk" FOREIGN KEY ("partner_id") REFERENCES "public"."partners"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "store_media_partner_idx" ON "store_media" USING btree ("partner_id");