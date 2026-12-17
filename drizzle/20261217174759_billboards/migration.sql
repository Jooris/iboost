ALTER TABLE "items" ADD COLUMN "is_billboard" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "items" ADD COLUMN "real_estate_type_id" uuid;--> statement-breakpoint
ALTER TABLE "items" ADD COLUMN "picture_key" text;--> statement-breakpoint
ALTER TABLE "items" ADD COLUMN "picture_content_type" text;--> statement-breakpoint
ALTER TABLE "items" ADD CONSTRAINT "items_real_estate_type_id_real_estate_types_id_fkey" FOREIGN KEY ("real_estate_type_id") REFERENCES "real_estate_types"("id");--> statement-breakpoint
ALTER TABLE "items" ADD CONSTRAINT "items_billboard_company" CHECK (not "is_billboard" or ("immo_company_id" is not null and "kind" = 'MATERIAL'));