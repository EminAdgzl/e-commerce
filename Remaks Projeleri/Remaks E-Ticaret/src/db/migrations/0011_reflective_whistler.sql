ALTER TABLE "product_reviews" ALTER COLUMN "customer_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "product_reviews" ADD COLUMN "source" text DEFAULT 'site' NOT NULL;--> statement-breakpoint
ALTER TABLE "product_reviews" ADD COLUMN "external_id" text;--> statement-breakpoint
CREATE UNIQUE INDEX "reviews_external_idx" ON "product_reviews" USING btree ("source","external_id");--> statement-breakpoint
ALTER TABLE "product_reviews" ADD CONSTRAINT "reviews_source_chk" CHECK (("product_reviews"."source" = 'site' and "product_reviews"."customer_id" is not null) or ("product_reviews"."source" <> 'site' and "product_reviews"."external_id" is not null));