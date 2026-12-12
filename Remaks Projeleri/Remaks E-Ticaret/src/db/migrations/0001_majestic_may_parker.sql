ALTER TABLE "products" ADD COLUMN "door_count" integer;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "shelf_count" integer;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "usage_areas" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "is_flat_pack" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "variants" ADD COLUMN "barcode" text;--> statement-breakpoint
ALTER TABLE "variants" ADD CONSTRAINT "variants_barcode_unique" UNIQUE("barcode");