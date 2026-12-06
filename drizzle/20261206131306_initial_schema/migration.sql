CREATE TYPE "advertisement_phase" AS ENUM('REQUESTED', 'ACTIVE', 'REMOVED', 'CANCELLED');--> statement-breakpoint
CREATE TYPE "day_plan_status" AS ENUM('DRAFT', 'PUBLISHED', 'IN_PROGRESS', 'DONE');--> statement-breakpoint
CREATE TYPE "invoice_status" AS ENUM('DRAFT', 'ISSUED', 'PAID', 'CANCELLED');--> statement-breakpoint
CREATE TYPE "item_kind" AS ENUM('MATERIAL', 'TOOL');--> statement-breakpoint
CREATE TYPE "job_effect" AS ENUM('INSTALL', 'SERVICE', 'STICKER', 'REMOVE');--> statement-breakpoint
CREATE TYPE "job_phase" AS ENUM('REQUESTED', 'PLANNED', 'IN_PROGRESS', 'WORK_DONE', 'ACCEPTED', 'INVOICED', 'CANCELLED');--> statement-breakpoint
CREATE TYPE "locale" AS ENUM('nl', 'fr', 'en');--> statement-breakpoint
CREATE TYPE "material_direction" AS ENUM('OUT', 'IN');--> statement-breakpoint
CREATE TYPE "project_phase" AS ENUM('OPEN', 'SIGNED', 'CLOSING', 'CLOSED');--> statement-breakpoint
CREATE TYPE "route_stop_type" AS ENUM('START', 'JOB', 'WAREHOUSE', 'END');--> statement-breakpoint
CREATE TYPE "stock_location_type" AS ENUM('WAREHOUSE', 'VAN', 'SITE');--> statement-breakpoint
CREATE TYPE "user_role" AS ENUM('IMMO_AGENT', 'IMMO_ADMIN', 'PLANNER', 'INSTALLER', 'ADMIN');--> statement-breakpoint
CREATE TABLE "absences" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"installer_id" uuid NOT NULL,
	"start_date" date NOT NULL,
	"end_date" date NOT NULL,
	"reason" text
);
--> statement-breakpoint
CREATE TABLE "advertisement_states" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"code" text NOT NULL UNIQUE,
	"label" jsonb NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"phase" "advertisement_phase" NOT NULL,
	"is_default_for_phase" boolean DEFAULT false NOT NULL,
	"color" text
);
--> statement-breakpoint
CREATE TABLE "advertisement_types" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"code" text NOT NULL UNIQUE,
	"label" jsonb NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"sticker_applicable" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE "advertisements" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"project_id" uuid NOT NULL,
	"type_id" uuid NOT NULL,
	"product_item_id" uuid,
	"method_id" uuid,
	"ground_type_id" uuid,
	"width_cm" integer,
	"height_cm" integer,
	"mounting_height_cm" integer,
	"purpose_id" uuid NOT NULL,
	"urgency_id" uuid NOT NULL,
	"state_id" uuid NOT NULL,
	"has_signed_sticker" boolean DEFAULT false NOT NULL,
	"placement_notes" text,
	"installed_at" timestamp with time zone,
	"removed_at" timestamp with time zone,
	"created_by_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "day_plans" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"installer_id" uuid NOT NULL,
	"van_id" uuid NOT NULL,
	"date" date NOT NULL,
	"status" "day_plan_status" DEFAULT 'DRAFT'::"day_plan_status" NOT NULL,
	"total_drive_seconds" integer,
	"total_distance_meters" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ground_types" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"code" text NOT NULL UNIQUE,
	"label" jsonb NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "immo_companies" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"name" text NOT NULL,
	"vat_number" text UNIQUE,
	"billing_email" text,
	"street" text NOT NULL,
	"house_number" text NOT NULL,
	"box" text,
	"postal_code" text NOT NULL,
	"city" text NOT NULL,
	"country" text DEFAULT 'BE' NOT NULL,
	"location" geometry(point,4326),
	"logo_url" text,
	"brand_color" text,
	"default_locale" "locale" DEFAULT 'nl'::"locale" NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "installation_methods" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"code" text NOT NULL UNIQUE,
	"label" jsonb NOT NULL,
	"description" text,
	"advertisement_type_id" uuid NOT NULL,
	"max_width_cm" integer,
	"max_height_cm" integer,
	"install_minutes" integer NOT NULL,
	"remove_minutes" integer NOT NULL,
	"service_minutes" integer NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "invoice_lines" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"invoice_id" uuid NOT NULL,
	"job_id" uuid,
	"item_id" uuid,
	"description" text NOT NULL,
	"quantity" double precision NOT NULL,
	"unit_price_cents" integer NOT NULL,
	"surcharge_percent" smallint DEFAULT 0 NOT NULL,
	"vat_percent" smallint NOT NULL,
	"line_total_cents" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "invoices" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"immo_company_id" uuid NOT NULL,
	"number" text UNIQUE,
	"period_start" date NOT NULL,
	"period_end" date NOT NULL,
	"status" "invoice_status" DEFAULT 'DRAFT'::"invoice_status" NOT NULL,
	"subtotal_cents" integer DEFAULT 0 NOT NULL,
	"vat_cents" integer DEFAULT 0 NOT NULL,
	"total_cents" integer DEFAULT 0 NOT NULL,
	"issued_at" timestamp with time zone,
	"due_date" date,
	"paid_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "item_categories" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"code" text NOT NULL UNIQUE,
	"label" jsonb NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"sku" text NOT NULL UNIQUE,
	"name" text NOT NULL,
	"kind" "item_kind" NOT NULL,
	"category_id" uuid,
	"immo_company_id" uuid,
	"purpose_id" uuid,
	"advertisement_type_id" uuid,
	"is_signed_sticker" boolean DEFAULT false NOT NULL,
	"locale" "locale",
	"width_cm" integer,
	"height_cm" integer,
	"unit" text DEFAULT 'pcs' NOT NULL,
	"volume_liters" double precision DEFAULT 0 NOT NULL,
	"weight_kg" double precision DEFAULT 0 NOT NULL,
	"unit_price_cents" integer,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "job_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"job_id" uuid NOT NULL,
	"item_id" uuid NOT NULL,
	"direction" "material_direction" NOT NULL,
	"quantity" double precision NOT NULL
);
--> statement-breakpoint
CREATE TABLE "job_photos" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"job_id" uuid NOT NULL,
	"storage_key" text NOT NULL,
	"content_type" text NOT NULL,
	"taken_at" timestamp with time zone,
	"location" geometry(point,4326),
	"uploaded_by_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "job_status_history" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"job_id" uuid NOT NULL,
	"from_status_id" uuid,
	"to_status_id" uuid NOT NULL,
	"changed_by_id" uuid,
	"comment" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "job_status_transitions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"from_status_id" uuid NOT NULL,
	"to_status_id" uuid NOT NULL,
	"allowed_roles" "user_role"[] NOT NULL,
	"requires_photo" boolean DEFAULT false NOT NULL,
	"requires_comment" boolean DEFAULT false NOT NULL,
	CONSTRAINT "job_status_transitions_uq" UNIQUE("from_status_id","to_status_id"),
	CONSTRAINT "job_status_transitions_differ" CHECK ("from_status_id" <> "to_status_id")
);
--> statement-breakpoint
CREATE TABLE "job_statuses" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"code" text NOT NULL UNIQUE,
	"label" jsonb NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"phase" "job_phase" NOT NULL,
	"is_default_for_phase" boolean DEFAULT false NOT NULL,
	"color" text
);
--> statement-breakpoint
CREATE TABLE "job_types" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"code" text NOT NULL UNIQUE,
	"label" jsonb NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"effect" "job_effect" NOT NULL,
	"is_default_for_effect" boolean DEFAULT false NOT NULL,
	"customer_requestable" boolean DEFAULT false NOT NULL,
	"default_minutes" integer
);
--> statement-breakpoint
CREATE TABLE "jobs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"advertisement_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"type_id" uuid NOT NULL,
	"status_id" uuid NOT NULL,
	"urgency_id" uuid NOT NULL,
	"deadline" date NOT NULL,
	"depends_on_job_id" uuid,
	"estimated_minutes" integer NOT NULL,
	"description" text,
	"requested_by_id" uuid NOT NULL,
	"assigned_installer_id" uuid,
	"planned_date" date,
	"invoice_line_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "method_ground_types" (
	"method_id" uuid NOT NULL,
	"ground_type_id" uuid NOT NULL
);
--> statement-breakpoint
CREATE TABLE "method_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"method_id" uuid NOT NULL,
	"item_id" uuid NOT NULL,
	"quantity" double precision NOT NULL,
	"returned_on_removal" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE "method_real_estate_types" (
	"method_id" uuid NOT NULL,
	"real_estate_type_id" uuid NOT NULL
);
--> statement-breakpoint
CREATE TABLE "price_list_entries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"immo_company_id" uuid,
	"job_type_id" uuid NOT NULL,
	"advertisement_type_id" uuid NOT NULL,
	"price_cents" integer NOT NULL,
	"valid_from" date NOT NULL,
	"valid_to" date
);
--> statement-breakpoint
CREATE TABLE "project_statuses" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"code" text NOT NULL UNIQUE,
	"label" jsonb NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"phase" "project_phase" NOT NULL,
	"is_default_for_phase" boolean DEFAULT false NOT NULL,
	"color" text
);
--> statement-breakpoint
CREATE TABLE "projects" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"immo_company_id" uuid NOT NULL,
	"responsible_agent_id" uuid NOT NULL,
	"reference" text,
	"street" text NOT NULL,
	"house_number" text NOT NULL,
	"box" text,
	"postal_code" text NOT NULL,
	"city" text NOT NULL,
	"country" text DEFAULT 'BE' NOT NULL,
	"location" geometry(point,4326),
	"purpose_id" uuid NOT NULL,
	"real_estate_type_id" uuid NOT NULL,
	"urgency_id" uuid NOT NULL,
	"status_id" uuid NOT NULL,
	"access_notes" text,
	"signed_at" timestamp with time zone,
	"close_requested_at" timestamp with time zone,
	"closed_at" timestamp with time zone,
	"created_by_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "public_holidays" (
	"date" date PRIMARY KEY,
	"label" jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "purposes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"code" text NOT NULL UNIQUE,
	"label" jsonb NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "real_estate_types" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"code" text NOT NULL UNIQUE,
	"label" jsonb NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "route_stop_jobs" (
	"route_stop_id" uuid NOT NULL,
	"job_id" uuid NOT NULL,
	"sequence" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "route_stop_loads" (
	"route_stop_id" uuid NOT NULL,
	"item_id" uuid NOT NULL,
	"quantity" double precision NOT NULL
);
--> statement-breakpoint
CREATE TABLE "route_stops" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"day_plan_id" uuid NOT NULL,
	"sequence" integer NOT NULL,
	"type" "route_stop_type" NOT NULL,
	"project_id" uuid,
	"warehouse_id" uuid,
	"planned_arrival" timestamp with time zone NOT NULL,
	"planned_departure" timestamp with time zone NOT NULL,
	"drive_seconds_from_previous" integer DEFAULT 0 NOT NULL,
	"distance_meters_from_previous" integer DEFAULT 0 NOT NULL,
	"arrived_at" timestamp with time zone,
	"departed_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "settings" (
	"key" text PRIMARY KEY,
	"value" jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "stock_levels" (
	"location_id" uuid NOT NULL,
	"item_id" uuid NOT NULL,
	"quantity" double precision DEFAULT 0 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "stock_locations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"type" "stock_location_type" NOT NULL,
	"warehouse_id" uuid,
	"van_id" uuid,
	"project_id" uuid,
	CONSTRAINT "stock_locations_one_owner" CHECK (("type" = 'WAREHOUSE' and "warehouse_id" is not null and "van_id" is null and "project_id" is null)
       or ("type" = 'VAN' and "van_id" is not null and "warehouse_id" is null and "project_id" is null)
       or ("type" = 'SITE' and "project_id" is not null and "warehouse_id" is null and "van_id" is null))
);
--> statement-breakpoint
CREATE TABLE "stock_movements" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"item_id" uuid NOT NULL,
	"quantity" double precision NOT NULL,
	"from_location_id" uuid,
	"to_location_id" uuid,
	"job_id" uuid,
	"reason" text NOT NULL,
	"performed_by_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "stock_movements_positive" CHECK ("quantity" > 0),
	CONSTRAINT "stock_movements_has_side" CHECK ("from_location_id" is not null or "to_location_id" is not null)
);
--> statement-breakpoint
CREATE TABLE "urgencies" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"code" text NOT NULL UNIQUE,
	"label" jsonb NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"rank" smallint NOT NULL,
	"deadline_working_days" smallint NOT NULL,
	"surcharge_percent" smallint DEFAULT 0 NOT NULL,
	"is_default" boolean DEFAULT false NOT NULL,
	CONSTRAINT "urgencies_deadline" CHECK ("deadline_working_days" >= 0)
);
--> statement-breakpoint
CREATE TABLE "urgency_overrides" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"immo_company_id" uuid NOT NULL,
	"urgency_id" uuid NOT NULL,
	"deadline_working_days" smallint NOT NULL,
	"surcharge_percent" smallint NOT NULL,
	CONSTRAINT "urgency_overrides_uq" UNIQUE("immo_company_id","urgency_id")
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"email" text NOT NULL UNIQUE,
	"first_name" text NOT NULL,
	"last_name" text NOT NULL,
	"phone" text,
	"role" "user_role" NOT NULL,
	"locale" "locale" DEFAULT 'nl'::"locale" NOT NULL,
	"immo_company_id" uuid,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "users_company_matches_role" CHECK (("role" in ('IMMO_AGENT', 'IMMO_ADMIN')) = ("immo_company_id" is not null))
);
--> statement-breakpoint
CREATE TABLE "vans" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"license_plate" text NOT NULL UNIQUE,
	"name" text,
	"installer_id" uuid UNIQUE,
	"street" text NOT NULL,
	"house_number" text NOT NULL,
	"box" text,
	"postal_code" text NOT NULL,
	"city" text NOT NULL,
	"country" text DEFAULT 'BE' NOT NULL,
	"location" geometry(point,4326),
	"capacity_liters" double precision NOT NULL,
	"max_payload_kg" double precision NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "warehouses" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"name" text NOT NULL,
	"street" text NOT NULL,
	"house_number" text NOT NULL,
	"box" text,
	"postal_code" text NOT NULL,
	"city" text NOT NULL,
	"country" text DEFAULT 'BE' NOT NULL,
	"location" geometry(point,4326),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "work_schedules" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"installer_id" uuid NOT NULL,
	"weekday" smallint NOT NULL,
	"start_time" time NOT NULL,
	"end_time" time NOT NULL,
	CONSTRAINT "work_schedules_weekday" CHECK ("weekday" between 1 and 7),
	CONSTRAINT "work_schedules_times" CHECK ("start_time" < "end_time")
);
--> statement-breakpoint
CREATE INDEX "absences_installer_idx" ON "absences" ("installer_id","start_date");--> statement-breakpoint
CREATE UNIQUE INDEX "advertisement_states_one_default_per_phase" ON "advertisement_states" ("phase") WHERE "is_default_for_phase";--> statement-breakpoint
CREATE INDEX "advertisements_project_idx" ON "advertisements" ("project_id");--> statement-breakpoint
CREATE UNIQUE INDEX "day_plans_installer_date_uq" ON "day_plans" ("installer_id","date");--> statement-breakpoint
CREATE INDEX "invoice_lines_invoice_idx" ON "invoice_lines" ("invoice_id");--> statement-breakpoint
CREATE INDEX "invoices_company_idx" ON "invoices" ("immo_company_id","period_start");--> statement-breakpoint
CREATE INDEX "items_immo_company_idx" ON "items" ("immo_company_id");--> statement-breakpoint
CREATE UNIQUE INDEX "job_items_uq" ON "job_items" ("job_id","item_id","direction");--> statement-breakpoint
CREATE INDEX "job_photos_job_idx" ON "job_photos" ("job_id");--> statement-breakpoint
CREATE INDEX "job_status_history_job_idx" ON "job_status_history" ("job_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "job_statuses_one_default_per_phase" ON "job_statuses" ("phase") WHERE "is_default_for_phase";--> statement-breakpoint
CREATE UNIQUE INDEX "job_types_one_default_per_effect" ON "job_types" ("effect") WHERE "is_default_for_effect";--> statement-breakpoint
CREATE INDEX "jobs_status_deadline_idx" ON "jobs" ("status_id","deadline");--> statement-breakpoint
CREATE INDEX "jobs_advertisement_idx" ON "jobs" ("advertisement_id");--> statement-breakpoint
CREATE INDEX "jobs_project_idx" ON "jobs" ("project_id");--> statement-breakpoint
CREATE INDEX "jobs_installer_date_idx" ON "jobs" ("assigned_installer_id","planned_date");--> statement-breakpoint
CREATE UNIQUE INDEX "method_ground_types_pk" ON "method_ground_types" ("method_id","ground_type_id");--> statement-breakpoint
CREATE UNIQUE INDEX "method_items_method_item_uq" ON "method_items" ("method_id","item_id");--> statement-breakpoint
CREATE UNIQUE INDEX "method_real_estate_types_pk" ON "method_real_estate_types" ("method_id","real_estate_type_id");--> statement-breakpoint
CREATE INDEX "price_list_lookup_idx" ON "price_list_entries" ("immo_company_id","job_type_id","advertisement_type_id","valid_from");--> statement-breakpoint
CREATE UNIQUE INDEX "project_statuses_one_default_per_phase" ON "project_statuses" ("phase") WHERE "is_default_for_phase";--> statement-breakpoint
CREATE INDEX "projects_company_status_idx" ON "projects" ("immo_company_id","status_id","created_at");--> statement-breakpoint
CREATE INDEX "projects_location_idx" ON "projects" USING gist ("location");--> statement-breakpoint
CREATE UNIQUE INDEX "route_stop_jobs_uq" ON "route_stop_jobs" ("route_stop_id","job_id");--> statement-breakpoint
CREATE UNIQUE INDEX "route_stop_loads_uq" ON "route_stop_loads" ("route_stop_id","item_id");--> statement-breakpoint
CREATE UNIQUE INDEX "route_stops_plan_seq_uq" ON "route_stops" ("day_plan_id","sequence");--> statement-breakpoint
CREATE UNIQUE INDEX "stock_levels_pk" ON "stock_levels" ("location_id","item_id");--> statement-breakpoint
CREATE UNIQUE INDEX "stock_locations_warehouse_uq" ON "stock_locations" ("warehouse_id");--> statement-breakpoint
CREATE UNIQUE INDEX "stock_locations_van_uq" ON "stock_locations" ("van_id");--> statement-breakpoint
CREATE UNIQUE INDEX "stock_locations_project_uq" ON "stock_locations" ("project_id");--> statement-breakpoint
CREATE INDEX "stock_movements_item_idx" ON "stock_movements" ("item_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "urgencies_one_default" ON "urgencies" ("is_default") WHERE "is_default";--> statement-breakpoint
CREATE INDEX "users_immo_company_idx" ON "users" ("immo_company_id");--> statement-breakpoint
CREATE INDEX "work_schedules_installer_idx" ON "work_schedules" ("installer_id");--> statement-breakpoint
ALTER TABLE "absences" ADD CONSTRAINT "absences_installer_id_users_id_fkey" FOREIGN KEY ("installer_id") REFERENCES "users"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "advertisements" ADD CONSTRAINT "advertisements_project_id_projects_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id");--> statement-breakpoint
ALTER TABLE "advertisements" ADD CONSTRAINT "advertisements_type_id_advertisement_types_id_fkey" FOREIGN KEY ("type_id") REFERENCES "advertisement_types"("id");--> statement-breakpoint
ALTER TABLE "advertisements" ADD CONSTRAINT "advertisements_product_item_id_items_id_fkey" FOREIGN KEY ("product_item_id") REFERENCES "items"("id");--> statement-breakpoint
ALTER TABLE "advertisements" ADD CONSTRAINT "advertisements_method_id_installation_methods_id_fkey" FOREIGN KEY ("method_id") REFERENCES "installation_methods"("id");--> statement-breakpoint
ALTER TABLE "advertisements" ADD CONSTRAINT "advertisements_ground_type_id_ground_types_id_fkey" FOREIGN KEY ("ground_type_id") REFERENCES "ground_types"("id");--> statement-breakpoint
ALTER TABLE "advertisements" ADD CONSTRAINT "advertisements_purpose_id_purposes_id_fkey" FOREIGN KEY ("purpose_id") REFERENCES "purposes"("id");--> statement-breakpoint
ALTER TABLE "advertisements" ADD CONSTRAINT "advertisements_urgency_id_urgencies_id_fkey" FOREIGN KEY ("urgency_id") REFERENCES "urgencies"("id");--> statement-breakpoint
ALTER TABLE "advertisements" ADD CONSTRAINT "advertisements_state_id_advertisement_states_id_fkey" FOREIGN KEY ("state_id") REFERENCES "advertisement_states"("id");--> statement-breakpoint
ALTER TABLE "advertisements" ADD CONSTRAINT "advertisements_created_by_id_users_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id");--> statement-breakpoint
ALTER TABLE "day_plans" ADD CONSTRAINT "day_plans_installer_id_users_id_fkey" FOREIGN KEY ("installer_id") REFERENCES "users"("id");--> statement-breakpoint
ALTER TABLE "day_plans" ADD CONSTRAINT "day_plans_van_id_vans_id_fkey" FOREIGN KEY ("van_id") REFERENCES "vans"("id");--> statement-breakpoint
ALTER TABLE "installation_methods" ADD CONSTRAINT "installation_methods_qk8ss5eGLOjS_fkey" FOREIGN KEY ("advertisement_type_id") REFERENCES "advertisement_types"("id");--> statement-breakpoint
ALTER TABLE "invoice_lines" ADD CONSTRAINT "invoice_lines_invoice_id_invoices_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "invoices"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "invoice_lines" ADD CONSTRAINT "invoice_lines_job_id_jobs_id_fkey" FOREIGN KEY ("job_id") REFERENCES "jobs"("id");--> statement-breakpoint
ALTER TABLE "invoice_lines" ADD CONSTRAINT "invoice_lines_item_id_items_id_fkey" FOREIGN KEY ("item_id") REFERENCES "items"("id");--> statement-breakpoint
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_immo_company_id_immo_companies_id_fkey" FOREIGN KEY ("immo_company_id") REFERENCES "immo_companies"("id");--> statement-breakpoint
ALTER TABLE "items" ADD CONSTRAINT "items_category_id_item_categories_id_fkey" FOREIGN KEY ("category_id") REFERENCES "item_categories"("id");--> statement-breakpoint
ALTER TABLE "items" ADD CONSTRAINT "items_immo_company_id_immo_companies_id_fkey" FOREIGN KEY ("immo_company_id") REFERENCES "immo_companies"("id");--> statement-breakpoint
ALTER TABLE "items" ADD CONSTRAINT "items_purpose_id_purposes_id_fkey" FOREIGN KEY ("purpose_id") REFERENCES "purposes"("id");--> statement-breakpoint
ALTER TABLE "items" ADD CONSTRAINT "items_advertisement_type_id_advertisement_types_id_fkey" FOREIGN KEY ("advertisement_type_id") REFERENCES "advertisement_types"("id");--> statement-breakpoint
ALTER TABLE "job_items" ADD CONSTRAINT "job_items_job_id_jobs_id_fkey" FOREIGN KEY ("job_id") REFERENCES "jobs"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "job_items" ADD CONSTRAINT "job_items_item_id_items_id_fkey" FOREIGN KEY ("item_id") REFERENCES "items"("id");--> statement-breakpoint
ALTER TABLE "job_photos" ADD CONSTRAINT "job_photos_job_id_jobs_id_fkey" FOREIGN KEY ("job_id") REFERENCES "jobs"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "job_photos" ADD CONSTRAINT "job_photos_uploaded_by_id_users_id_fkey" FOREIGN KEY ("uploaded_by_id") REFERENCES "users"("id");--> statement-breakpoint
ALTER TABLE "job_status_history" ADD CONSTRAINT "job_status_history_job_id_jobs_id_fkey" FOREIGN KEY ("job_id") REFERENCES "jobs"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "job_status_history" ADD CONSTRAINT "job_status_history_from_status_id_job_statuses_id_fkey" FOREIGN KEY ("from_status_id") REFERENCES "job_statuses"("id");--> statement-breakpoint
ALTER TABLE "job_status_history" ADD CONSTRAINT "job_status_history_to_status_id_job_statuses_id_fkey" FOREIGN KEY ("to_status_id") REFERENCES "job_statuses"("id");--> statement-breakpoint
ALTER TABLE "job_status_history" ADD CONSTRAINT "job_status_history_changed_by_id_users_id_fkey" FOREIGN KEY ("changed_by_id") REFERENCES "users"("id");--> statement-breakpoint
ALTER TABLE "job_status_transitions" ADD CONSTRAINT "job_status_transitions_from_status_id_job_statuses_id_fkey" FOREIGN KEY ("from_status_id") REFERENCES "job_statuses"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "job_status_transitions" ADD CONSTRAINT "job_status_transitions_to_status_id_job_statuses_id_fkey" FOREIGN KEY ("to_status_id") REFERENCES "job_statuses"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "jobs" ADD CONSTRAINT "jobs_advertisement_id_advertisements_id_fkey" FOREIGN KEY ("advertisement_id") REFERENCES "advertisements"("id");--> statement-breakpoint
ALTER TABLE "jobs" ADD CONSTRAINT "jobs_project_id_projects_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id");--> statement-breakpoint
ALTER TABLE "jobs" ADD CONSTRAINT "jobs_type_id_job_types_id_fkey" FOREIGN KEY ("type_id") REFERENCES "job_types"("id");--> statement-breakpoint
ALTER TABLE "jobs" ADD CONSTRAINT "jobs_status_id_job_statuses_id_fkey" FOREIGN KEY ("status_id") REFERENCES "job_statuses"("id");--> statement-breakpoint
ALTER TABLE "jobs" ADD CONSTRAINT "jobs_urgency_id_urgencies_id_fkey" FOREIGN KEY ("urgency_id") REFERENCES "urgencies"("id");--> statement-breakpoint
ALTER TABLE "jobs" ADD CONSTRAINT "jobs_depends_on_job_id_jobs_id_fkey" FOREIGN KEY ("depends_on_job_id") REFERENCES "jobs"("id");--> statement-breakpoint
ALTER TABLE "jobs" ADD CONSTRAINT "jobs_requested_by_id_users_id_fkey" FOREIGN KEY ("requested_by_id") REFERENCES "users"("id");--> statement-breakpoint
ALTER TABLE "jobs" ADD CONSTRAINT "jobs_assigned_installer_id_users_id_fkey" FOREIGN KEY ("assigned_installer_id") REFERENCES "users"("id");--> statement-breakpoint
ALTER TABLE "jobs" ADD CONSTRAINT "jobs_invoice_line_id_invoice_lines_id_fkey" FOREIGN KEY ("invoice_line_id") REFERENCES "invoice_lines"("id");--> statement-breakpoint
ALTER TABLE "method_ground_types" ADD CONSTRAINT "method_ground_types_method_id_installation_methods_id_fkey" FOREIGN KEY ("method_id") REFERENCES "installation_methods"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "method_ground_types" ADD CONSTRAINT "method_ground_types_ground_type_id_ground_types_id_fkey" FOREIGN KEY ("ground_type_id") REFERENCES "ground_types"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "method_items" ADD CONSTRAINT "method_items_method_id_installation_methods_id_fkey" FOREIGN KEY ("method_id") REFERENCES "installation_methods"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "method_items" ADD CONSTRAINT "method_items_item_id_items_id_fkey" FOREIGN KEY ("item_id") REFERENCES "items"("id");--> statement-breakpoint
ALTER TABLE "method_real_estate_types" ADD CONSTRAINT "method_real_estate_types_method_id_installation_methods_id_fkey" FOREIGN KEY ("method_id") REFERENCES "installation_methods"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "method_real_estate_types" ADD CONSTRAINT "method_real_estate_types_zQqU0xnwe1TK_fkey" FOREIGN KEY ("real_estate_type_id") REFERENCES "real_estate_types"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "price_list_entries" ADD CONSTRAINT "price_list_entries_immo_company_id_immo_companies_id_fkey" FOREIGN KEY ("immo_company_id") REFERENCES "immo_companies"("id");--> statement-breakpoint
ALTER TABLE "price_list_entries" ADD CONSTRAINT "price_list_entries_job_type_id_job_types_id_fkey" FOREIGN KEY ("job_type_id") REFERENCES "job_types"("id");--> statement-breakpoint
ALTER TABLE "price_list_entries" ADD CONSTRAINT "price_list_entries_FxuYTAYL0rQ2_fkey" FOREIGN KEY ("advertisement_type_id") REFERENCES "advertisement_types"("id");--> statement-breakpoint
ALTER TABLE "projects" ADD CONSTRAINT "projects_immo_company_id_immo_companies_id_fkey" FOREIGN KEY ("immo_company_id") REFERENCES "immo_companies"("id");--> statement-breakpoint
ALTER TABLE "projects" ADD CONSTRAINT "projects_responsible_agent_id_users_id_fkey" FOREIGN KEY ("responsible_agent_id") REFERENCES "users"("id");--> statement-breakpoint
ALTER TABLE "projects" ADD CONSTRAINT "projects_purpose_id_purposes_id_fkey" FOREIGN KEY ("purpose_id") REFERENCES "purposes"("id");--> statement-breakpoint
ALTER TABLE "projects" ADD CONSTRAINT "projects_real_estate_type_id_real_estate_types_id_fkey" FOREIGN KEY ("real_estate_type_id") REFERENCES "real_estate_types"("id");--> statement-breakpoint
ALTER TABLE "projects" ADD CONSTRAINT "projects_urgency_id_urgencies_id_fkey" FOREIGN KEY ("urgency_id") REFERENCES "urgencies"("id");--> statement-breakpoint
ALTER TABLE "projects" ADD CONSTRAINT "projects_status_id_project_statuses_id_fkey" FOREIGN KEY ("status_id") REFERENCES "project_statuses"("id");--> statement-breakpoint
ALTER TABLE "projects" ADD CONSTRAINT "projects_created_by_id_users_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id");--> statement-breakpoint
ALTER TABLE "route_stop_jobs" ADD CONSTRAINT "route_stop_jobs_route_stop_id_route_stops_id_fkey" FOREIGN KEY ("route_stop_id") REFERENCES "route_stops"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "route_stop_jobs" ADD CONSTRAINT "route_stop_jobs_job_id_jobs_id_fkey" FOREIGN KEY ("job_id") REFERENCES "jobs"("id");--> statement-breakpoint
ALTER TABLE "route_stop_loads" ADD CONSTRAINT "route_stop_loads_route_stop_id_route_stops_id_fkey" FOREIGN KEY ("route_stop_id") REFERENCES "route_stops"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "route_stop_loads" ADD CONSTRAINT "route_stop_loads_item_id_items_id_fkey" FOREIGN KEY ("item_id") REFERENCES "items"("id");--> statement-breakpoint
ALTER TABLE "route_stops" ADD CONSTRAINT "route_stops_day_plan_id_day_plans_id_fkey" FOREIGN KEY ("day_plan_id") REFERENCES "day_plans"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "route_stops" ADD CONSTRAINT "route_stops_project_id_projects_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id");--> statement-breakpoint
ALTER TABLE "route_stops" ADD CONSTRAINT "route_stops_warehouse_id_warehouses_id_fkey" FOREIGN KEY ("warehouse_id") REFERENCES "warehouses"("id");--> statement-breakpoint
ALTER TABLE "stock_levels" ADD CONSTRAINT "stock_levels_location_id_stock_locations_id_fkey" FOREIGN KEY ("location_id") REFERENCES "stock_locations"("id");--> statement-breakpoint
ALTER TABLE "stock_levels" ADD CONSTRAINT "stock_levels_item_id_items_id_fkey" FOREIGN KEY ("item_id") REFERENCES "items"("id");--> statement-breakpoint
ALTER TABLE "stock_locations" ADD CONSTRAINT "stock_locations_warehouse_id_warehouses_id_fkey" FOREIGN KEY ("warehouse_id") REFERENCES "warehouses"("id");--> statement-breakpoint
ALTER TABLE "stock_locations" ADD CONSTRAINT "stock_locations_van_id_vans_id_fkey" FOREIGN KEY ("van_id") REFERENCES "vans"("id");--> statement-breakpoint
ALTER TABLE "stock_locations" ADD CONSTRAINT "stock_locations_project_id_projects_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id");--> statement-breakpoint
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_item_id_items_id_fkey" FOREIGN KEY ("item_id") REFERENCES "items"("id");--> statement-breakpoint
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_from_location_id_stock_locations_id_fkey" FOREIGN KEY ("from_location_id") REFERENCES "stock_locations"("id");--> statement-breakpoint
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_to_location_id_stock_locations_id_fkey" FOREIGN KEY ("to_location_id") REFERENCES "stock_locations"("id");--> statement-breakpoint
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_job_id_jobs_id_fkey" FOREIGN KEY ("job_id") REFERENCES "jobs"("id");--> statement-breakpoint
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_performed_by_id_users_id_fkey" FOREIGN KEY ("performed_by_id") REFERENCES "users"("id");--> statement-breakpoint
ALTER TABLE "urgency_overrides" ADD CONSTRAINT "urgency_overrides_immo_company_id_immo_companies_id_fkey" FOREIGN KEY ("immo_company_id") REFERENCES "immo_companies"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "urgency_overrides" ADD CONSTRAINT "urgency_overrides_urgency_id_urgencies_id_fkey" FOREIGN KEY ("urgency_id") REFERENCES "urgencies"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_immo_company_id_immo_companies_id_fkey" FOREIGN KEY ("immo_company_id") REFERENCES "immo_companies"("id");--> statement-breakpoint
ALTER TABLE "vans" ADD CONSTRAINT "vans_installer_id_users_id_fkey" FOREIGN KEY ("installer_id") REFERENCES "users"("id");--> statement-breakpoint
ALTER TABLE "work_schedules" ADD CONSTRAINT "work_schedules_installer_id_users_id_fkey" FOREIGN KEY ("installer_id") REFERENCES "users"("id") ON DELETE CASCADE;