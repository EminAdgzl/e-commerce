ALTER TABLE "wheel_spins" DROP CONSTRAINT "wheel_spins_email_unique";--> statement-breakpoint
CREATE INDEX "wheel_spins_customer_idx" ON "wheel_spins" USING btree ("customer_id","created_at");