CREATE TYPE "public"."fabric_season" AS ENUM('summer', 'winter', 'all');--> statement-breakpoint
CREATE TABLE "fabric_photos" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"fabric_id" uuid NOT NULL,
	"storage_key" text NOT NULL,
	"mime" text NOT NULL,
	"size" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "fabrics" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"partner_id" uuid NOT NULL,
	"name" text NOT NULL,
	"season" "fabric_season" NOT NULL,
	"color" text NOT NULL,
	"material" text NOT NULL,
	"price_halalas" integer NOT NULL,
	"active" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "fabrics_price_positive" CHECK ("fabrics"."price_halalas" > 0)
);
--> statement-breakpoint
CREATE TABLE "store_options" (
	"partner_id" uuid NOT NULL,
	"option_code" text NOT NULL,
	"extra_halalas" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "store_options_partner_id_option_code_pk" PRIMARY KEY("partner_id","option_code"),
	CONSTRAINT "store_options_extra_nonneg" CHECK ("store_options"."extra_halalas" >= 0)
);
--> statement-breakpoint
ALTER TABLE "fabric_photos" ADD CONSTRAINT "fabric_photos_fabric_id_fabrics_id_fk" FOREIGN KEY ("fabric_id") REFERENCES "public"."fabrics"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fabrics" ADD CONSTRAINT "fabrics_partner_id_partners_id_fk" FOREIGN KEY ("partner_id") REFERENCES "public"."partners"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "store_options" ADD CONSTRAINT "store_options_partner_id_partners_id_fk" FOREIGN KEY ("partner_id") REFERENCES "public"."partners"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "fabric_photos_fabric_idx" ON "fabric_photos" USING btree ("fabric_id");--> statement-breakpoint
CREATE INDEX "fabrics_partner_idx" ON "fabrics" USING btree ("partner_id");