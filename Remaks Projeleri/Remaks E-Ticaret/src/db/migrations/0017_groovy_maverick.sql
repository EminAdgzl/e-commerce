CREATE TABLE "wallet_gift_uses" (
	"id" serial PRIMARY KEY NOT NULL,
	"gift_id" integer NOT NULL,
	"order_id" integer NOT NULL,
	"amount_kurus" integer NOT NULL,
	"restored_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "wallet_gift_uses_amount_chk" CHECK ("wallet_gift_uses"."amount_kurus" > 0)
);
--> statement-breakpoint
ALTER TABLE "wallet_gifts" ADD COLUMN "remaining_kurus" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "wallet_gifts" ADD COLUMN "expires_at" timestamp with time zone DEFAULT now() + interval '7 days' NOT NULL;--> statement-breakpoint
ALTER TABLE "wallet_gifts" ADD COLUMN "expired_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "wallet_gift_uses" ADD CONSTRAINT "wallet_gift_uses_gift_id_wallet_gifts_id_fk" FOREIGN KEY ("gift_id") REFERENCES "public"."wallet_gifts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wallet_gift_uses" ADD CONSTRAINT "wallet_gift_uses_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "wallet_gift_uses_order_idx" ON "wallet_gift_uses" USING btree ("order_id");--> statement-breakpoint
CREATE INDEX "wallet_gifts_active_idx" ON "wallet_gifts" USING btree ("customer_id","expires_at");--> statement-breakpoint
ALTER TABLE "wallet_gifts" ADD CONSTRAINT "wallet_gifts_remaining_chk" CHECK ("wallet_gifts"."remaining_kurus" >= 0 and "wallet_gifts"."remaining_kurus" <= "wallet_gifts"."amount_kurus");