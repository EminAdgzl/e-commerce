CREATE TABLE "wholesale_requests" (
	"id" serial PRIMARY KEY NOT NULL,
	"token" text NOT NULL,
	"company" text NOT NULL,
	"contact_name" text NOT NULL,
	"email" text NOT NULL,
	"phone" text NOT NULL,
	"city" text DEFAULT '' NOT NULL,
	"tax_info" text DEFAULT '' NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"items" jsonb NOT NULL,
	"customer_id" integer,
	"status" text DEFAULT 'new' NOT NULL,
	"quote" jsonb,
	"quoted_at" timestamp with time zone,
	"quoted_by" text,
	"responded_at" timestamp with time zone,
	"admin_note" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "wholesale_requests_token_unique" UNIQUE("token"),
	CONSTRAINT "wholesale_status_chk" CHECK ("wholesale_requests"."status" in ('new', 'quoted', 'accepted', 'won', 'lost'))
);
--> statement-breakpoint
ALTER TABLE "wholesale_requests" ADD CONSTRAINT "wholesale_requests_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "wholesale_status_idx" ON "wholesale_requests" USING btree ("status","created_at");