ALTER TABLE "payments" ADD COLUMN "provider_token" text;--> statement-breakpoint
ALTER TABLE "payments" ADD COLUMN "provider_url" text;--> statement-breakpoint
CREATE UNIQUE INDEX "payments_provider_token_idx" ON "payments" USING btree ("provider","provider_token");