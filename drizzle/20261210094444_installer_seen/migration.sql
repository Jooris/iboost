ALTER TABLE "day_plans" ADD COLUMN "installer_seen_at" timestamp with time zone;--> statement-breakpoint
CREATE INDEX "day_plan_changes_plan_idx" ON "day_plan_changes" ("day_plan_id","created_at");