CREATE TABLE "shipments" (
	"id" serial PRIMARY KEY NOT NULL,
	"order_id" integer NOT NULL,
	"provider" text DEFAULT 'basitkargo' NOT NULL,
	"provider_order_id" text NOT NULL,
	"barcode" text,
	"handler_code" text,
	"handler_name" text,
	"tracking_code" text,
	"status" text DEFAULT 'NEW' NOT NULL,
	"last_state" text,
	"price_kurus" integer,
	"desi" integer,
	"traces" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_by" text,
	"cancelled_at" timestamp with time zone,
	"synced_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "shipments" ADD CONSTRAINT "shipments_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "shipments_order_idx" ON "shipments" USING btree ("order_id");--> statement-breakpoint
CREATE UNIQUE INDEX "shipments_provider_order_idx" ON "shipments" USING btree ("provider","provider_order_id");--> statement-breakpoint
CREATE INDEX "shipments_open_idx" ON "shipments" USING btree ("status","synced_at");