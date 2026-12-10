CREATE TYPE "day_plan_change_kind" AS ENUM('STOP_ADDED', 'STOP_REMOVED', 'STOP_RESCHEDULED');--> statement-breakpoint
CREATE TABLE "day_plan_changes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"day_plan_id" uuid,
	"installer_id" uuid NOT NULL,
	"date" date NOT NULL,
	"kind" "day_plan_change_kind" NOT NULL,
	"route_stop_id" uuid,
	"project_id" uuid,
	"job_ids" uuid[] NOT NULL,
	"previous_arrival" timestamp with time zone,
	"planned_arrival" timestamp with time zone,
	"previous_position" integer,
	"position" integer,
	"changed_by_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "day_plans" ADD COLUMN "warnings" jsonb DEFAULT '[]' NOT NULL;--> statement-breakpoint
ALTER TABLE "day_plans" ADD COLUMN "changed_at" timestamp with time zone;--> statement-breakpoint
CREATE INDEX "day_plan_changes_installer_idx" ON "day_plan_changes" ("installer_id","date");--> statement-breakpoint
ALTER TABLE "day_plan_changes" ADD CONSTRAINT "day_plan_changes_day_plan_id_day_plans_id_fkey" FOREIGN KEY ("day_plan_id") REFERENCES "day_plans"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "day_plan_changes" ADD CONSTRAINT "day_plan_changes_installer_id_users_id_fkey" FOREIGN KEY ("installer_id") REFERENCES "users"("id");--> statement-breakpoint
ALTER TABLE "day_plan_changes" ADD CONSTRAINT "day_plan_changes_project_id_projects_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id");--> statement-breakpoint
ALTER TABLE "day_plan_changes" ADD CONSTRAINT "day_plan_changes_changed_by_id_users_id_fkey" FOREIGN KEY ("changed_by_id") REFERENCES "users"("id");