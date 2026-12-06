ALTER TABLE "job_status_history" ADD COLUMN "automatic" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "job_status_transitions" ADD COLUMN "auto_after_working_days" smallint;--> statement-breakpoint
ALTER TABLE "jobs" ADD COLUMN "status_changed_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
CREATE INDEX "job_status_transitions_auto_idx" ON "job_status_transitions" ("from_status_id") WHERE "auto_after_working_days" is not null;--> statement-breakpoint
ALTER TABLE "job_status_transitions" ADD CONSTRAINT "job_status_transitions_auto" CHECK ("auto_after_working_days" is null or "auto_after_working_days" >= 0);