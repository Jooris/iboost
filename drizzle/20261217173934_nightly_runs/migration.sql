CREATE TYPE "nightly_job" AS ENUM('PUBLISH_PLANS', 'RETURN_OPEN_WORK', 'CHECK_PAYMENTS');--> statement-breakpoint
CREATE TYPE "nightly_run_status" AS ENUM('RUNNING', 'OK', 'FAILED');--> statement-breakpoint
CREATE TABLE "nightly_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"job" "nightly_job" NOT NULL,
	"day" date NOT NULL,
	"started_by_id" uuid,
	"status" "nightly_run_status" DEFAULT 'RUNNING'::"nightly_run_status" NOT NULL,
	"actions" jsonb DEFAULT '[]' NOT NULL,
	"error" text,
	"checked_until" timestamp with time zone,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone
);
--> statement-breakpoint
CREATE UNIQUE INDEX "nightly_runs_scheduled_uq" ON "nightly_runs" ("job","day") WHERE "started_by_id" is null;--> statement-breakpoint
CREATE INDEX "nightly_runs_started_idx" ON "nightly_runs" ("started_at");--> statement-breakpoint
ALTER TABLE "nightly_runs" ADD CONSTRAINT "nightly_runs_started_by_id_users_id_fkey" FOREIGN KEY ("started_by_id") REFERENCES "users"("id");