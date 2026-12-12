CREATE TABLE "wallet_gifts" (
	"id" serial PRIMARY KEY NOT NULL,
	"customer_id" integer NOT NULL,
	"amount_kurus" integer NOT NULL,
	"message" text DEFAULT '' NOT NULL,
	"source" text DEFAULT 'admin' NOT NULL,
	"created_by" text,
	"seen_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "wallet_gifts_amount_chk" CHECK ("wallet_gifts"."amount_kurus" > 0)
);
--> statement-breakpoint
ALTER TABLE "wallet_gifts" ADD CONSTRAINT "wallet_gifts_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "wallet_gifts_unseen_idx" ON "wallet_gifts" USING btree ("customer_id","seen_at");