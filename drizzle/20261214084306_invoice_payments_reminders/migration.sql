CREATE TYPE "payment_match" AS ENUM('MATCHED', 'DEVIATING', 'UNMATCHED', 'IGNORED');--> statement-breakpoint
CREATE TYPE "payment_source" AS ENUM('MANUAL', 'CODA', 'BANK_API');--> statement-breakpoint
CREATE TABLE "invoice_reminders" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"invoice_id" uuid NOT NULL,
	"level" smallint NOT NULL,
	"sent_to" text NOT NULL,
	"open_cents" integer NOT NULL,
	"note" text,
	"sent_by_id" uuid,
	"sent_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "payments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"invoice_id" uuid,
	"amount_cents" integer NOT NULL,
	"value_date" date NOT NULL,
	"structured_reference" text,
	"communication" text,
	"counterparty_name" text,
	"counterparty_account" text,
	"bank_reference" text UNIQUE,
	"source" "payment_source" NOT NULL,
	"match" "payment_match" NOT NULL,
	"note" text,
	"created_by_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "invoices" ADD COLUMN "structured_reference" text;--> statement-breakpoint
ALTER TABLE "invoices" ADD COLUMN "paid_cents" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_structured_reference_key" UNIQUE("structured_reference");--> statement-breakpoint
CREATE INDEX "invoice_reminders_invoice_idx" ON "invoice_reminders" ("invoice_id");--> statement-breakpoint
CREATE INDEX "invoices_status_due_idx" ON "invoices" ("status","due_date");--> statement-breakpoint
CREATE INDEX "payments_invoice_idx" ON "payments" ("invoice_id");--> statement-breakpoint
CREATE INDEX "payments_match_idx" ON "payments" ("match");--> statement-breakpoint
ALTER TABLE "invoice_reminders" ADD CONSTRAINT "invoice_reminders_invoice_id_invoices_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "invoices"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "invoice_reminders" ADD CONSTRAINT "invoice_reminders_sent_by_id_users_id_fkey" FOREIGN KEY ("sent_by_id") REFERENCES "users"("id");--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_invoice_id_invoices_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "invoices"("id");--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_created_by_id_users_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id");--> statement-breakpoint
-- Invoices paid before payments were tracked count as paid in full.
UPDATE "invoices" SET "paid_cents" = "total_cents" WHERE "status" = 'PAID';--> statement-breakpoint
-- Issued invoices get the structured communication new ones get when issued: YYYY + 6-digit sequence + mod 97.
UPDATE "invoices" SET "structured_reference" = b.base || lpad(coalesce(nullif((b.base::bigint % 97)::int, 0), 97)::text, 2, '0')
FROM (SELECT "id", substr("number", 1, 4) || lpad(substr("number", 6), 6, '0') AS base FROM "invoices" WHERE "number" ~ '^\d{4}-\d{1,6}$') b
WHERE "invoices"."id" = b."id";
