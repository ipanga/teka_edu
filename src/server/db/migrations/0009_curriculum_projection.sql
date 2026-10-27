CREATE TABLE "calendar_day" (
	"curriculum_revision_id" text NOT NULL,
	"date" date NOT NULL,
	"source_row" integer NOT NULL,
	"weekday" text NOT NULL,
	"month" text NOT NULL,
	"iso_week" text NOT NULL,
	"eligible" boolean NOT NULL,
	"eligible_index" integer,
	"exclusion_reason" text,
	"legal_holiday_rule" text,
	"school_break" text,
	"teka_continues_during_break" text,
	"period" text NOT NULL,
	"timezone" text NOT NULL,
	CONSTRAINT "calendar_day_pkey" PRIMARY KEY("curriculum_revision_id","date"),
	CONSTRAINT "calendar_day_source_row_key" UNIQUE("curriculum_revision_id","source_row"),
	CONSTRAINT "calendar_day_eligible_index_key" UNIQUE("curriculum_revision_id","eligible_index"),
	CONSTRAINT "calendar_day_eligibility_key" UNIQUE("curriculum_revision_id","date","eligible"),
	CONSTRAINT "calendar_day_source_row_positive" CHECK ("calendar_day"."source_row" >= 1),
	CONSTRAINT "calendar_day_eligible_index" CHECK ("calendar_day"."eligible" = ("calendar_day"."eligible_index" is not null) and ("calendar_day"."eligible_index" is null or "calendar_day"."eligible_index" >= 1)),
	CONSTRAINT "calendar_day_weekday" CHECK ("weekday" = (array['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'])[date_part('isodow', "date")::int]),
	CONSTRAINT "calendar_day_month" CHECK ("month" = (date_part('year', "date")::int::text || '-' || lpad(date_part('month', "date")::int::text, 2, '0'))),
	CONSTRAINT "calendar_day_iso_week" CHECK ("iso_week" = date_part('isoyear', "date")::int::text || '-W' || lpad(date_part('week', "date")::int::text, 2, '0')),
	CONSTRAINT "calendar_day_eligibility_rule" CHECK ("eligible" = (date_part('isodow', "date") <= 5 and "legal_holiday_rule" is null)),
	CONSTRAINT "calendar_day_holiday_rule" CHECK ("legal_holiday_rule" is null or "legal_holiday_rule" = (lpad(date_part('month', "date")::int::text, 2, '0') || '-' || lpad(date_part('day', "date")::int::text, 2, '0'))),
	CONSTRAINT "calendar_day_exclusion_reason" CHECK (("calendar_day"."exclusion_reason" is null) = "calendar_day"."eligible"),
	CONSTRAINT "calendar_day_break_continuation" CHECK (("calendar_day"."school_break" is null and "calendar_day"."teka_continues_during_break" is null) or ("calendar_day"."school_break" is not null and "calendar_day"."teka_continues_during_break" = case when "calendar_day"."eligible" then 'yes' else 'n/a (not eligible)' end)),
	CONSTRAINT "calendar_day_period" CHECK ("calendar_day"."period" ~ '^P[1-5]$'),
	CONSTRAINT "calendar_day_timezone" CHECK ("calendar_day"."timezone" = 'Africa/Kinshasa'),
	CONSTRAINT "calendar_day_no_empty_text" CHECK (coalesce("calendar_day"."exclusion_reason" <> '', true) and coalesce("calendar_day"."legal_holiday_rule" <> '', true) and coalesce("calendar_day"."school_break" <> '', true) and coalesce("calendar_day"."teka_continues_during_break" <> '', true))
);
--> statement-breakpoint
CREATE TABLE "competency" (
	"curriculum_revision_id" text NOT NULL,
	"id" text NOT NULL,
	"source_position" integer NOT NULL,
	"record_type" text NOT NULL,
	"level" text NOT NULL,
	"domain" text NOT NULL,
	"domain_ref" text NOT NULL,
	"subdomain_code" text NOT NULL,
	"source_id" text NOT NULL,
	"age_band" text NOT NULL,
	"source_pdf_page" integer NOT NULL,
	"source_printed_page" integer,
	"source_pdf_page_end" integer NOT NULL,
	"source_printed_page_end" integer,
	"row_index" integer NOT NULL,
	"rows_in_band_table" integer NOT NULL,
	"objective_fr" text NOT NULL,
	"evar_objective_fr" text,
	"short_label_en" text NOT NULL,
	"introduction_stage" integer,
	"context_limited" boolean,
	"language_guard" boolean NOT NULL,
	"context_guard" boolean NOT NULL,
	"context_guard_basis" text[] NOT NULL,
	"record" jsonb NOT NULL,
	CONSTRAINT "competency_pkey" PRIMARY KEY("curriculum_revision_id","id"),
	CONSTRAINT "competency_source_position_key" UNIQUE("curriculum_revision_id","source_position"),
	CONSTRAINT "competency_level_key" UNIQUE("curriculum_revision_id","id","level"),
	CONSTRAINT "competency_level_type_key" UNIQUE("curriculum_revision_id","id","level","record_type"),
	CONSTRAINT "competency_guards_key" UNIQUE("curriculum_revision_id","id","level","language_guard","context_guard"),
	CONSTRAINT "competency_source_position" CHECK ("competency"."source_position" >= 0),
	CONSTRAINT "competency_printed_pages" CHECK (("competency"."source_printed_page" is null) = ("competency"."source_printed_page_end" is null)),
	CONSTRAINT "competency_record_type_check" CHECK ("competency"."record_type" in ('target', 'bridge')),
	CONSTRAINT "competency_level_check" CHECK ("competency"."level" in ('PS', 'GS') and ("competency"."record_type" = 'target' or "competency"."level" = 'GS')),
	CONSTRAINT "competency_record_object" CHECK (jsonb_typeof("competency"."record") = 'object'),
	CONSTRAINT "competency_record_variant" CHECK (case when "competency"."record_type" = 'target' then "competency"."introduction_stage" is not null and "competency"."record" ? 'schedule' and not ("competency"."record" ? 'readiness_check_dates')
               else "competency"."introduction_stage" is null and "competency"."record" ? 'readiness_check_dates' and not ("competency"."record" ? 'schedule') end),
	CONSTRAINT "competency_matches_record" CHECK ("record" -> 'id' is not distinct from (case when "id" is null and "record" ? 'id' then 'null'::jsonb else to_jsonb("id") end) and "record" -> 'record_type' is not distinct from (case when "record_type" is null and "record" ? 'record_type' then 'null'::jsonb else to_jsonb("record_type") end) and "record" -> 'level' is not distinct from (case when "level" is null and "record" ? 'level' then 'null'::jsonb else to_jsonb("level") end) and "record" -> 'domain' is not distinct from (case when "domain" is null and "record" ? 'domain' then 'null'::jsonb else to_jsonb("domain") end) and "record" -> 'domain_ref' is not distinct from (case when "domain_ref" is null and "record" ? 'domain_ref' then 'null'::jsonb else to_jsonb("domain_ref") end) and "record" -> 'subdomain_code' is not distinct from (case when "subdomain_code" is null and "record" ? 'subdomain_code' then 'null'::jsonb else to_jsonb("subdomain_code") end) and "record" -> 'source_id' is not distinct from (case when "source_id" is null and "record" ? 'source_id' then 'null'::jsonb else to_jsonb("source_id") end) and "record" -> 'age_band' is not distinct from (case when "age_band" is null and "record" ? 'age_band' then 'null'::jsonb else to_jsonb("age_band") end) and "record" -> 'source_pdf_page' is not distinct from (case when "source_pdf_page" is null and "record" ? 'source_pdf_page' then 'null'::jsonb else to_jsonb("source_pdf_page") end) and "record" -> 'source_printed_page' is not distinct from (case when "source_printed_page" is null and "record" ? 'source_printed_page' then 'null'::jsonb else to_jsonb("source_printed_page") end) and "record" -> 'source_pdf_page_end' is not distinct from (case when "source_pdf_page_end" is null and "record" ? 'source_pdf_page_end' then 'null'::jsonb else to_jsonb("source_pdf_page_end") end) and "record" -> 'source_printed_page_end' is not distinct from (case when "source_printed_page_end" is null and "record" ? 'source_printed_page_end' then 'null'::jsonb else to_jsonb("source_printed_page_end") end) and "record" -> 'row_index' is not distinct from (case when "row_index" is null and "record" ? 'row_index' then 'null'::jsonb else to_jsonb("row_index") end) and "record" -> 'rows_in_band_table' is not distinct from (case when "rows_in_band_table" is null and "record" ? 'rows_in_band_table' then 'null'::jsonb else to_jsonb("rows_in_band_table") end) and "record" -> 'objective_fr' is not distinct from (case when "objective_fr" is null and "record" ? 'objective_fr' then 'null'::jsonb else to_jsonb("objective_fr") end) and "record" -> 'evar_objective_fr' is not distinct from (case when "evar_objective_fr" is null and "record" ? 'evar_objective_fr' then 'null'::jsonb else to_jsonb("evar_objective_fr") end) and "record" -> 'short_label_en' is not distinct from (case when "short_label_en" is null and "record" ? 'short_label_en' then 'null'::jsonb else to_jsonb("short_label_en") end) and "record" -> 'introduction_stage' is not distinct from (case when "introduction_stage" is null and "record" ? 'introduction_stage' then 'null'::jsonb else to_jsonb("introduction_stage") end) and "record" -> 'context_limited' is not distinct from (case when "context_limited" is null and "record" ? 'context_limited' then 'null'::jsonb else to_jsonb("context_limited") end)),
	CONSTRAINT "competency_language_guard" CHECK ("competency"."language_guard" = ("competency"."domain" = 'LNG')),
	CONSTRAINT "competency_context_guard" CHECK ("competency"."context_guard_basis" = array_remove(array[case when coalesce("competency"."context_limited", false) then 'context_limited' end, case when "competency"."record" -> 'shared_rule_refs' ? 'SR-COLL' then 'SR-COLL' end], null)
          and "competency"."context_guard" = (cardinality("competency"."context_guard_basis") > 0))
);
--> statement-breakpoint
CREATE TABLE "competency_prerequisite" (
	"curriculum_revision_id" text NOT NULL,
	"competency_id" text NOT NULL,
	"position" integer NOT NULL,
	"prerequisite_id" text,
	"entry_text" text,
	CONSTRAINT "competency_prerequisite_pkey" PRIMARY KEY("curriculum_revision_id","competency_id","position"),
	CONSTRAINT "competency_prerequisite_position" CHECK ("competency_prerequisite"."position" >= 1),
	CONSTRAINT "competency_prerequisite_one_kind" CHECK (num_nonnulls("competency_prerequisite"."prerequisite_id", "competency_prerequisite"."entry_text") = 1),
	CONSTRAINT "competency_prerequisite_entry_text" CHECK ("competency_prerequisite"."entry_text" is null or ("competency_prerequisite"."entry_text" like 'ENTRY: %' and char_length("competency_prerequisite"."entry_text") > 7)),
	CONSTRAINT "competency_prerequisite_not_self" CHECK ("competency_prerequisite"."prerequisite_id" is distinct from "competency_prerequisite"."competency_id")
);
--> statement-breakpoint
CREATE TABLE "competency_shared_rule" (
	"curriculum_revision_id" text NOT NULL,
	"competency_id" text NOT NULL,
	"position" integer NOT NULL,
	"rule_code" text NOT NULL,
	CONSTRAINT "competency_shared_rule_pkey" PRIMARY KEY("curriculum_revision_id","competency_id","position"),
	CONSTRAINT "competency_shared_rule_once_key" UNIQUE("curriculum_revision_id","competency_id","rule_code"),
	CONSTRAINT "competency_shared_rule_position" CHECK ("competency_shared_rule"."position" >= 1)
);
--> statement-breakpoint
CREATE TABLE "curriculum_revision" (
	"id" text PRIMARY KEY NOT NULL,
	"academic_year_id" text NOT NULL,
	"source_manifest_sha256" text NOT NULL,
	"source_git_witness" text NOT NULL,
	"source_files" jsonb NOT NULL,
	"competencies_root" jsonb NOT NULL,
	"importer_version" text NOT NULL,
	"expected_counts" jsonb NOT NULL,
	"projection_sha256" text,
	"sealed" boolean DEFAULT false NOT NULL,
	"sealed_at" timestamp with time zone,
	"imported_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "curriculum_revision_manifest_key" UNIQUE("source_manifest_sha256"),
	CONSTRAINT "curriculum_revision_one_per_year_key" UNIQUE("academic_year_id"),
	CONSTRAINT "curriculum_revision_id_format" CHECK ("curriculum_revision"."id" = 'curriculum-' || "curriculum_revision"."academic_year_id" || '-' || left("curriculum_revision"."source_manifest_sha256", 12)),
	CONSTRAINT "curriculum_revision_manifest_format" CHECK ("curriculum_revision"."source_manifest_sha256" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "curriculum_revision_witness_format" CHECK ("curriculum_revision"."source_git_witness" ~ '^[0-9a-f]{40}$'),
	CONSTRAINT "curriculum_revision_projection_format" CHECK ("curriculum_revision"."projection_sha256" is null or "curriculum_revision"."projection_sha256" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "curriculum_revision_seal_consistency" CHECK ("curriculum_revision"."sealed" = ("curriculum_revision"."projection_sha256" is not null) and "curriculum_revision"."sealed" = ("curriculum_revision"."sealed_at" is not null)),
	CONSTRAINT "curriculum_revision_json_shapes" CHECK (jsonb_typeof("curriculum_revision"."source_files") = 'array' and jsonb_typeof("curriculum_revision"."competencies_root") = 'object' and jsonb_typeof("curriculum_revision"."expected_counts") = 'object' and not ("curriculum_revision"."competencies_root" ? 'records')),
	CONSTRAINT "curriculum_revision_importer_version" CHECK (char_length("curriculum_revision"."importer_version") between 1 and 80)
);
--> statement-breakpoint
CREATE TABLE "lesson_slot" (
	"curriculum_revision_id" text NOT NULL,
	"level" text NOT NULL,
	"date" date NOT NULL,
	"source_row" integer NOT NULL,
	"month" text NOT NULL,
	"annual_stage" text NOT NULL,
	"planning_note" text NOT NULL,
	"eligible" boolean DEFAULT true NOT NULL,
	CONSTRAINT "lesson_slot_pkey" PRIMARY KEY("curriculum_revision_id","level","date"),
	CONSTRAINT "lesson_slot_source_row_key" UNIQUE("curriculum_revision_id","source_row"),
	CONSTRAINT "lesson_slot_level_check" CHECK ("lesson_slot"."level" in ('PS', 'GS')),
	CONSTRAINT "lesson_slot_eligible" CHECK ("lesson_slot"."eligible"),
	CONSTRAINT "lesson_slot_source_row_positive" CHECK ("lesson_slot"."source_row" >= 1),
	CONSTRAINT "lesson_slot_month" CHECK ("month" = (date_part('year', "date")::int::text || '-' || lpad(date_part('month', "date")::int::text, 2, '0'))),
	CONSTRAINT "lesson_slot_texts" CHECK (char_length("lesson_slot"."annual_stage") > 0 and char_length("lesson_slot"."planning_note") > 0)
);
--> statement-breakpoint
CREATE TABLE "lesson_slot_tag" (
	"curriculum_revision_id" text NOT NULL,
	"level" text NOT NULL,
	"date" date NOT NULL,
	"kind" text NOT NULL,
	"position" integer NOT NULL,
	"competency_id" text NOT NULL,
	"competency_record_type" text NOT NULL,
	"readiness_check" boolean NOT NULL,
	CONSTRAINT "lesson_slot_tag_pkey" PRIMARY KEY("curriculum_revision_id","level","date","kind","position"),
	CONSTRAINT "lesson_slot_tag_once_key" UNIQUE("curriculum_revision_id","level","date","kind","competency_id"),
	CONSTRAINT "lesson_slot_tag_kind_check" CHECK ("lesson_slot_tag"."kind" in ('focus', 'review', 'observe')),
	CONSTRAINT "lesson_slot_tag_position" CHECK ("lesson_slot_tag"."position" >= 1),
	CONSTRAINT "lesson_slot_tag_readiness" CHECK ("lesson_slot_tag"."readiness_check" = ("lesson_slot_tag"."competency_record_type" = 'bridge')),
	CONSTRAINT "lesson_slot_tag_bridge_review_only" CHECK ("lesson_slot_tag"."competency_record_type" = 'target' or "lesson_slot_tag"."kind" = 'review')
);
--> statement-breakpoint
CREATE TABLE "shared_rule" (
	"curriculum_revision_id" text NOT NULL,
	"code" text NOT NULL,
	"position" integer NOT NULL,
	"text" text NOT NULL,
	CONSTRAINT "shared_rule_pkey" PRIMARY KEY("curriculum_revision_id","code"),
	CONSTRAINT "shared_rule_position_key" UNIQUE("curriculum_revision_id","position"),
	CONSTRAINT "shared_rule_code_format" CHECK ("shared_rule"."code" ~ '^SR-[A-Z]+$'),
	CONSTRAINT "shared_rule_position" CHECK ("shared_rule"."position" >= 1),
	CONSTRAINT "shared_rule_text" CHECK (char_length("shared_rule"."text") > 0)
);
--> statement-breakpoint
ALTER TABLE "calendar_day" ADD CONSTRAINT "calendar_day_curriculum_revision_id_curriculum_revision_id_fk" FOREIGN KEY ("curriculum_revision_id") REFERENCES "public"."curriculum_revision"("id") ON DELETE restrict ON UPDATE restrict;--> statement-breakpoint
ALTER TABLE "competency" ADD CONSTRAINT "competency_curriculum_revision_id_curriculum_revision_id_fk" FOREIGN KEY ("curriculum_revision_id") REFERENCES "public"."curriculum_revision"("id") ON DELETE restrict ON UPDATE restrict;--> statement-breakpoint
ALTER TABLE "competency_prerequisite" ADD CONSTRAINT "competency_prerequisite_competency_fk" FOREIGN KEY ("curriculum_revision_id","competency_id") REFERENCES "public"."competency"("curriculum_revision_id","id") ON DELETE restrict ON UPDATE restrict;--> statement-breakpoint
ALTER TABLE "competency_prerequisite" ADD CONSTRAINT "competency_prerequisite_target_fk" FOREIGN KEY ("curriculum_revision_id","prerequisite_id") REFERENCES "public"."competency"("curriculum_revision_id","id") ON DELETE restrict ON UPDATE restrict;--> statement-breakpoint
ALTER TABLE "competency_shared_rule" ADD CONSTRAINT "competency_shared_rule_competency_fk" FOREIGN KEY ("curriculum_revision_id","competency_id") REFERENCES "public"."competency"("curriculum_revision_id","id") ON DELETE restrict ON UPDATE restrict;--> statement-breakpoint
ALTER TABLE "competency_shared_rule" ADD CONSTRAINT "competency_shared_rule_rule_fk" FOREIGN KEY ("curriculum_revision_id","rule_code") REFERENCES "public"."shared_rule"("curriculum_revision_id","code") ON DELETE restrict ON UPDATE restrict;--> statement-breakpoint
ALTER TABLE "curriculum_revision" ADD CONSTRAINT "curriculum_revision_academic_year_id_academic_year_id_fk" FOREIGN KEY ("academic_year_id") REFERENCES "public"."academic_year"("id") ON DELETE restrict ON UPDATE restrict;--> statement-breakpoint
ALTER TABLE "lesson_slot" ADD CONSTRAINT "lesson_slot_eligible_day_fk" FOREIGN KEY ("curriculum_revision_id","date","eligible") REFERENCES "public"."calendar_day"("curriculum_revision_id","date","eligible") ON DELETE restrict ON UPDATE restrict;--> statement-breakpoint
ALTER TABLE "lesson_slot_tag" ADD CONSTRAINT "lesson_slot_tag_slot_fk" FOREIGN KEY ("curriculum_revision_id","level","date") REFERENCES "public"."lesson_slot"("curriculum_revision_id","level","date") ON DELETE restrict ON UPDATE restrict;--> statement-breakpoint
ALTER TABLE "lesson_slot_tag" ADD CONSTRAINT "lesson_slot_tag_competency_fk" FOREIGN KEY ("curriculum_revision_id","competency_id","level","competency_record_type") REFERENCES "public"."competency"("curriculum_revision_id","id","level","record_type") ON DELETE restrict ON UPDATE restrict;--> statement-breakpoint
ALTER TABLE "shared_rule" ADD CONSTRAINT "shared_rule_curriculum_revision_id_curriculum_revision_id_fk" FOREIGN KEY ("curriculum_revision_id") REFERENCES "public"."curriculum_revision"("id") ON DELETE restrict ON UPDATE restrict;