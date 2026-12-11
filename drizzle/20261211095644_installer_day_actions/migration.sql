CREATE TYPE "planning_change_kind" AS ENUM('NOT_COMPLETED', 'TAKEN_FROM_BACKLOG', 'REMOVED_BY_INSTALLER');--> statement-breakpoint
ALTER TYPE "route_stop_type" ADD VALUE 'BREAK';--> statement-breakpoint
CREATE TABLE "planning_changes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"kind" "planning_change_kind" NOT NULL,
	"installer_id" uuid NOT NULL,
	"date" date NOT NULL,
	"day_plan_id" uuid,
	"project_id" uuid,
	"job_ids" uuid[] NOT NULL,
	"note" text,
	"created_by_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"reviewed_at" timestamp with time zone,
	"reviewed_by_id" uuid
);
--> statement-breakpoint
ALTER TABLE "day_plans" ADD COLUMN "breaks" jsonb DEFAULT '[]' NOT NULL;--> statement-breakpoint
ALTER TABLE "day_plans" ADD COLUMN "closed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "day_plans" ADD COLUMN "closed_by_id" uuid;--> statement-breakpoint
ALTER TABLE "jobs" ADD COLUMN "returned_from_date" date;--> statement-breakpoint
ALTER TABLE "route_stops" ADD COLUMN "break_id" uuid;--> statement-breakpoint
CREATE INDEX "planning_changes_open_idx" ON "planning_changes" ("reviewed_at","created_at");--> statement-breakpoint
ALTER TABLE "day_plans" ADD CONSTRAINT "day_plans_closed_by_id_users_id_fkey" FOREIGN KEY ("closed_by_id") REFERENCES "users"("id");--> statement-breakpoint
ALTER TABLE "planning_changes" ADD CONSTRAINT "planning_changes_installer_id_users_id_fkey" FOREIGN KEY ("installer_id") REFERENCES "users"("id");--> statement-breakpoint
ALTER TABLE "planning_changes" ADD CONSTRAINT "planning_changes_day_plan_id_day_plans_id_fkey" FOREIGN KEY ("day_plan_id") REFERENCES "day_plans"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "planning_changes" ADD CONSTRAINT "planning_changes_project_id_projects_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id");--> statement-breakpoint
ALTER TABLE "planning_changes" ADD CONSTRAINT "planning_changes_created_by_id_users_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id");--> statement-breakpoint
ALTER TABLE "planning_changes" ADD CONSTRAINT "planning_changes_reviewed_by_id_users_id_fkey" FOREIGN KEY ("reviewed_by_id") REFERENCES "users"("id");