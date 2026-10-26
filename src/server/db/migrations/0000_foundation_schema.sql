CREATE TABLE "auth_account" (
	"id" uuid PRIMARY KEY NOT NULL,
	"account_id" text NOT NULL,
	"provider_id" text NOT NULL,
	"user_id" uuid NOT NULL,
	"access_token" text,
	"refresh_token" text,
	"id_token" text,
	"access_token_expires_at" timestamp with time zone,
	"refresh_token_expires_at" timestamp with time zone,
	"scope" text,
	"password" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "auth_account_user_provider_key" UNIQUE("user_id","provider_id"),
	CONSTRAINT "auth_account_provider_check" CHECK ("auth_account"."provider_id" = 'credential')
);
--> statement-breakpoint
CREATE TABLE "auth_email_verification_use" (
	"token_hash" text PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"used_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "auth_email_verification_use_hash_check" CHECK ("auth_email_verification_use"."token_hash" ~ '^[0-9a-f]{64}$')
);
--> statement-breakpoint
CREATE TABLE "auth_rate_limit" (
	"id" uuid PRIMARY KEY NOT NULL,
	"key" text NOT NULL,
	"count" integer NOT NULL,
	"last_request" bigint NOT NULL,
	CONSTRAINT "auth_rate_limit_key_key" UNIQUE("key")
);
--> statement-breakpoint
CREATE TABLE "auth_session" (
	"id" uuid PRIMARY KEY NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"token" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"ip_address" text,
	"user_agent" text,
	"user_id" uuid NOT NULL,
	CONSTRAINT "auth_session_token_key" UNIQUE("token")
);
--> statement-breakpoint
CREATE TABLE "auth_user" (
	"id" uuid PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"email" text NOT NULL,
	"email_verified" boolean DEFAULT false NOT NULL,
	"image" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"status_changed_at" timestamp with time zone,
	"registration_origin" text DEFAULT 'public_signup' NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "auth_user_email_key" UNIQUE("email"),
	CONSTRAINT "auth_user_email_lowercase" CHECK ("auth_user"."email" = lower("auth_user"."email")),
	CONSTRAINT "auth_user_email_length" CHECK (char_length("auth_user"."email") between 3 and 254),
	CONSTRAINT "auth_user_status_check" CHECK ("auth_user"."status" in ('active', 'suspended', 'deletion_requested')),
	CONSTRAINT "auth_user_registration_origin_check" CHECK ("auth_user"."registration_origin" in ('public_signup', 'invitation_signup', 'staff_provisioning')),
	CONSTRAINT "auth_user_version_positive" CHECK ("auth_user"."version" >= 1)
);
--> statement-breakpoint
CREATE TABLE "auth_verification" (
	"id" uuid PRIMARY KEY NOT NULL,
	"identifier" text NOT NULL,
	"value" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "household" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"display_name" text,
	"created_by_user_id" uuid NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"deletion_scheduled_at" timestamp with time zone,
	"deletion_effective_after" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "household_status_check" CHECK ("household"."status" in ('active', 'deletion_scheduled')),
	CONSTRAINT "household_deletion_consistency" CHECK (("household"."status" = 'deletion_scheduled') = ("household"."deletion_scheduled_at" is not null and "household"."deletion_effective_after" is not null)),
	CONSTRAINT "household_display_name_check" CHECK ("household"."display_name" is null or (char_length("household"."display_name") between 1 and 40 and "household"."display_name" = btrim("household"."display_name"))),
	CONSTRAINT "household_version_positive" CHECK ("household"."version" >= 1)
);
--> statement-breakpoint
CREATE TABLE "household_membership" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"household_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"role" text NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"ended_at" timestamp with time zone,
	CONSTRAINT "household_membership_id_household_key" UNIQUE("id","household_id"),
	CONSTRAINT "household_membership_role_check" CHECK ("household_membership"."role" in ('owner', 'caregiver')),
	CONSTRAINT "household_membership_status_check" CHECK ("household_membership"."status" in ('active', 'removed', 'left')),
	CONSTRAINT "household_membership_ended_consistency" CHECK (("household_membership"."status" = 'active') = ("household_membership"."ended_at" is null))
);
--> statement-breakpoint
CREATE TABLE "audit_event" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "audit_event_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"occurred_at" timestamp with time zone DEFAULT now() NOT NULL,
	"actor_type" text NOT NULL,
	"actor_user_id" uuid,
	"actor_label" text,
	"action" text NOT NULL,
	"target_type" text,
	"target_id" text,
	"outcome" text NOT NULL,
	"reason" text,
	"request_id" text,
	"metadata" jsonb,
	CONSTRAINT "audit_event_actor_type_check" CHECK ("audit_event"."actor_type" in ('adult', 'operator', 'system')),
	CONSTRAINT "audit_event_outcome_check" CHECK ("audit_event"."outcome" in ('success', 'denied', 'failure')),
	CONSTRAINT "audit_event_action_format" CHECK ("audit_event"."action" ~ '^[a-z][a-z_]*(\.[a-z][a-z_]*)+$'),
	CONSTRAINT "audit_event_reason_length" CHECK ("audit_event"."reason" is null or char_length("audit_event"."reason") <= 300),
	CONSTRAINT "audit_event_label_length" CHECK ("audit_event"."actor_label" is null or char_length("audit_event"."actor_label") <= 120),
	CONSTRAINT "audit_event_metadata_size" CHECK ("audit_event"."metadata" is null or pg_column_size("audit_event"."metadata") <= 2048)
);
--> statement-breakpoint
CREATE TABLE "idempotency_record" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "idempotency_record_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"actor_user_id" uuid NOT NULL,
	"household_id" uuid,
	"operation" text NOT NULL,
	"resource_key" text DEFAULT '' NOT NULL,
	"idempotency_key" uuid NOT NULL,
	"request_fingerprint" text NOT NULL,
	"response_status" integer NOT NULL,
	"response_body" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	CONSTRAINT "idempotency_record_scope_key" UNIQUE NULLS NOT DISTINCT("actor_user_id","household_id","operation","resource_key","idempotency_key"),
	CONSTRAINT "idempotency_record_fingerprint_check" CHECK ("idempotency_record"."request_fingerprint" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "idempotency_record_status_check" CHECK ("idempotency_record"."response_status" between 200 and 599),
	CONSTRAINT "idempotency_record_expiry_check" CHECK ("idempotency_record"."expires_at" > "idempotency_record"."created_at")
);
--> statement-breakpoint
CREATE TABLE "staff_guard" (
	"id" smallint PRIMARY KEY NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "staff_guard_singleton" CHECK ("staff_guard"."id" = 1)
);
--> statement-breakpoint
CREATE TABLE "staff_role_grant" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"role" text NOT NULL,
	"activation" text DEFAULT 'pending_mfa_enrollment' NOT NULL,
	"granted_at" timestamp with time zone DEFAULT now() NOT NULL,
	"granted_by_operator" text NOT NULL,
	"reason" text NOT NULL,
	"revoked_at" timestamp with time zone,
	"revoked_by_operator" text,
	"revoke_reason" text,
	CONSTRAINT "staff_role_grant_role_check" CHECK ("staff_role_grant"."role" in ('superadmin', 'pedagogical_admin', 'editorial_owner')),
	CONSTRAINT "staff_role_grant_activation_check" CHECK ("staff_role_grant"."activation" = 'pending_mfa_enrollment'),
	CONSTRAINT "staff_role_grant_operator_check" CHECK (char_length(btrim("staff_role_grant"."granted_by_operator")) between 1 and 120),
	CONSTRAINT "staff_role_grant_reason_check" CHECK (char_length(btrim("staff_role_grant"."reason")) between 1 and 300),
	CONSTRAINT "staff_role_grant_revocation_consistency" CHECK (("staff_role_grant"."revoked_at" is null) = ("staff_role_grant"."revoked_by_operator" is null) and ("staff_role_grant"."revoked_at" is null) = ("staff_role_grant"."revoke_reason" is null))
);
--> statement-breakpoint
ALTER TABLE "auth_account" ADD CONSTRAINT "auth_account_user_id_auth_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."auth_user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "auth_email_verification_use" ADD CONSTRAINT "auth_email_verification_use_user_id_auth_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."auth_user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "auth_session" ADD CONSTRAINT "auth_session_user_id_auth_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."auth_user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "household" ADD CONSTRAINT "household_created_by_user_id_auth_user_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."auth_user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "household_membership" ADD CONSTRAINT "household_membership_household_id_household_id_fk" FOREIGN KEY ("household_id") REFERENCES "public"."household"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "household_membership" ADD CONSTRAINT "household_membership_user_id_auth_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."auth_user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "idempotency_record" ADD CONSTRAINT "idempotency_record_actor_user_id_auth_user_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."auth_user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_role_grant" ADD CONSTRAINT "staff_role_grant_user_id_auth_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."auth_user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "auth_account_user_id_idx" ON "auth_account" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "auth_session_user_id_idx" ON "auth_session" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "auth_session_expires_at_idx" ON "auth_session" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "auth_user_created_at_idx" ON "auth_user" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "auth_verification_identifier_idx" ON "auth_verification" USING btree ("identifier");--> statement-breakpoint
CREATE INDEX "auth_verification_expires_at_idx" ON "auth_verification" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "household_created_by_idx" ON "household" USING btree ("created_by_user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "household_membership_active_member_uq" ON "household_membership" USING btree ("household_id","user_id") WHERE "household_membership"."status" = 'active';--> statement-breakpoint
CREATE UNIQUE INDEX "household_membership_one_active_owner_uq" ON "household_membership" USING btree ("household_id") WHERE "household_membership"."role" = 'owner' and "household_membership"."status" = 'active';--> statement-breakpoint
CREATE INDEX "household_membership_user_active_idx" ON "household_membership" USING btree ("user_id") WHERE "household_membership"."status" = 'active';--> statement-breakpoint
CREATE INDEX "audit_event_occurred_at_idx" ON "audit_event" USING btree ("occurred_at");--> statement-breakpoint
CREATE INDEX "audit_event_target_idx" ON "audit_event" USING btree ("target_type","target_id");--> statement-breakpoint
CREATE INDEX "idempotency_record_expires_at_idx" ON "idempotency_record" USING btree ("expires_at");--> statement-breakpoint
CREATE UNIQUE INDEX "staff_role_grant_active_uq" ON "staff_role_grant" USING btree ("user_id","role") WHERE "staff_role_grant"."revoked_at" is null;