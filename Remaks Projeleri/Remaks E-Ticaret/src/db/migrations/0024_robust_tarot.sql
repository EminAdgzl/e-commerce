CREATE TABLE "product_daily_carts" (
	"product_id" integer NOT NULL,
	"day" text NOT NULL,
	"adds" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "product_daily_carts_product_id_day_pk" PRIMARY KEY("product_id","day")
);
--> statement-breakpoint
CREATE TABLE "search_terms" (
	"term" text PRIMARY KEY NOT NULL,
	"searches" integer DEFAULT 0 NOT NULL,
	"last_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "product_daily_carts" ADD CONSTRAINT "product_daily_carts_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE cascade ON UPDATE no action;