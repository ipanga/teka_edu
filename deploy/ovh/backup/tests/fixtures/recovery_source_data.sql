-- TEST-ONLY synthetic content for integration_recovery_docker.py (disposable offline source cluster only).
-- Applied AFTER the real migrator, curriculum importer and production seal (recovery_source_seed.ts), with EVERY
-- trigger, constraint and guard live: no trigger is disabled, no replication role, no catalog edit. Fictional
-- `.invalid` addresses; the RCANARY strings let the privacy test prove no row content reaches a receipt.
\set ON_ERROR_STOP on
BEGIN;
-- Adults: two parents (H1 owner, H2 owner), one caregiver (H1), one staff editorial owner, one pending invitee.
INSERT INTO public.auth_user (id, name, email, email_verified, display_name) VALUES
  ('a0000000-0000-4000-8000-000000000001', 'RCANARY parent one', 'rcanary.parent1@recovery-lab.invalid', true, 'RCANARY P1'),
  ('a0000000-0000-4000-8000-000000000002', 'RCANARY parent two', 'rcanary.parent2@recovery-lab.invalid', true, 'RCANARY P2'),
  ('a0000000-0000-4000-8000-000000000003', 'RCANARY caregiver', 'rcanary.carer@recovery-lab.invalid', true, 'RCANARY C1'),
  ('a0000000-0000-4000-8000-000000000004', 'RCANARY staff owner', 'rcanary.staff@recovery-lab.invalid', true, 'RCANARY S1'),
  ('a0000000-0000-4000-8000-000000000005', 'RCANARY staff pedagogy', 'rcanary.ped@recovery-lab.invalid', true, 'RCANARY S2');
INSERT INTO public.auth_account (account_id, provider_id, user_id, password) VALUES
  ('a0000000-0000-4000-8000-000000000001', 'credential', 'a0000000-0000-4000-8000-000000000001', 'scrypt:RCANARY-not-a-real-hash-1'),
  ('a0000000-0000-4000-8000-000000000002', 'credential', 'a0000000-0000-4000-8000-000000000002', 'scrypt:RCANARY-not-a-real-hash-2'),
  ('a0000000-0000-4000-8000-000000000003', 'credential', 'a0000000-0000-4000-8000-000000000003', 'scrypt:RCANARY-not-a-real-hash-3'),
  ('a0000000-0000-4000-8000-000000000004', 'credential', 'a0000000-0000-4000-8000-000000000004', 'scrypt:RCANARY-not-a-real-hash-4'),
  ('a0000000-0000-4000-8000-000000000005', 'credential', 'a0000000-0000-4000-8000-000000000005', 'scrypt:RCANARY-not-a-real-hash-5');
-- Staff: the operator grant first (pending_mfa_enrollment), then the person's own TOTP enrolment (synthetic
-- ciphertext; the enrolled factor and the A2 bank state must survive the recovery unchanged).
INSERT INTO public.staff_role_grant (id, user_id, role, granted_by_operator, reason) VALUES
  ('c0000000-0000-4000-8000-000000000004', 'a0000000-0000-4000-8000-000000000004', 'editorial_owner', 'recovery-lab', 'synthetic recovery lab grant'),
  ('c0000000-0000-4000-8000-000000000005', 'a0000000-0000-4000-8000-000000000005', 'pedagogical_admin', 'recovery-lab', 'synthetic recovery lab grant');
INSERT INTO public.auth_two_factor (id, secret, backup_codes, user_id, verified) VALUES
  ('b0000000-0000-4000-8000-000000000004', 'RCANARY-synthetic-ciphertext-4', 'RCANARY-synthetic-a2-bank-4', 'a0000000-0000-4000-8000-000000000004', true),
  ('b0000000-0000-4000-8000-000000000005', 'RCANARY-synthetic-ciphertext-5', 'RCANARY-synthetic-a2-bank-5', 'a0000000-0000-4000-8000-000000000005', true);
UPDATE public.auth_user SET two_factor_enabled = true WHERE id IN ('a0000000-0000-4000-8000-000000000004', 'a0000000-0000-4000-8000-000000000005');
INSERT INTO public.auth_mfa_state (user_id, last_totp_counter) VALUES
  ('a0000000-0000-4000-8000-000000000004', 59000000), ('a0000000-0000-4000-8000-000000000005', 59000001);
-- Households (owner membership in the same transaction: the owner invariant is a deferred check).
INSERT INTO public.household (id, display_name, created_by_user_id) VALUES
  ('d0000000-0000-4000-8000-000000000001', 'RCANARY home one', 'a0000000-0000-4000-8000-000000000001'),
  ('d0000000-0000-4000-8000-000000000002', 'RCANARY home two', 'a0000000-0000-4000-8000-000000000002');
INSERT INTO public.household_membership (id, household_id, user_id, role) VALUES
  ('e0000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000001', 'owner'),
  ('e0000000-0000-4000-8000-000000000002', 'd0000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000002', 'owner');
COMMIT;

BEGIN;
INSERT INTO public.child_profile (id, household_id, preferred_name, created_by_user_id) VALUES
  ('f0000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000001', 'RCANARY enfant un', 'a0000000-0000-4000-8000-000000000001'),
  ('f0000000-0000-4000-8000-000000000002', 'd0000000-0000-4000-8000-000000000001', 'RCANARY enfant deux', 'a0000000-0000-4000-8000-000000000001'),
  ('f0000000-0000-4000-8000-000000000003', 'd0000000-0000-4000-8000-000000000002', 'RCANARY enfant trois', 'a0000000-0000-4000-8000-000000000002');
INSERT INTO public.child_enrollment (id, household_id, child_id, academic_year_id, year_start, year_end, level, start_date, created_by_user_id)
SELECT ('10000000-0000-4000-8000-00000000000' || x.n)::uuid, x.h::uuid, x.c::uuid, y.id, y.start_date, y.end_date, x.lvl, y.start_date, x.u::uuid
  FROM public.academic_year y,
       (VALUES ('1', 'd0000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-000000000001', 'PS', 'a0000000-0000-4000-8000-000000000001'),
               ('2', 'd0000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-000000000002', 'GS', 'a0000000-0000-4000-8000-000000000001'),
               ('3', 'd0000000-0000-4000-8000-000000000002', 'f0000000-0000-4000-8000-000000000003', 'PS', 'a0000000-0000-4000-8000-000000000002')) AS x(n, h, c, lvl, u)
 WHERE y.id = (SELECT r.academic_year_id FROM public.curriculum_revision r WHERE r.sealed ORDER BY r.imported_at DESC LIMIT 1);
-- An ACCEPTED invitation (caregiver joined H1 with a read grant on child one) and a PENDING one (must expire).
INSERT INTO public.household_invitation (id, household_id, invited_email, token_hash, inviter_membership_id, created_by_user_id) VALUES
  ('20000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000001', 'rcanary.carer@recovery-lab.invalid', repeat('a1', 32),
   'e0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000001'),
  ('20000000-0000-4000-8000-000000000002', 'd0000000-0000-4000-8000-000000000002', 'rcanary.invitee@recovery-lab.invalid', repeat('b2', 32),
   'e0000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000002');
INSERT INTO public.invitation_child_grant (invitation_id, household_id, child_id, permission) VALUES
  ('20000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-000000000001', 'read');
COMMIT;

BEGIN;
-- The caregiver accepts invitation 1 (exact acceptance trigger) and receives the read grant on child one.
INSERT INTO public.household_membership (id, household_id, user_id, role, invitation_id) VALUES
  ('e0000000-0000-4000-8000-000000000003', 'd0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000003', 'caregiver',
   '20000000-0000-4000-8000-000000000001');
INSERT INTO public.child_grant (id, household_id, membership_id, child_id, permission, granted_by_user_id) VALUES
  ('30000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000001', 'e0000000-0000-4000-8000-000000000003',
   'f0000000-0000-4000-8000-000000000001', 'read', 'a0000000-0000-4000-8000-000000000001');
UPDATE public.household_invitation SET status = 'accepted', accepted_by_user_id = 'a0000000-0000-4000-8000-000000000003',
       accepted_membership_id = 'e0000000-0000-4000-8000-000000000003' WHERE id = '20000000-0000-4000-8000-000000000001';
COMMIT;

BEGIN;
-- Live bearer state that the recovery MUST invalidate: a parent session, a staff password_totp session with an
-- unused step-up, and a password-reset verification value.
INSERT INTO public.auth_session (id, expires_at, token, user_id, teka_assurance, teka_lifetime, teka_authenticated_at,
                                 teka_last_activity_at, teka_credential_version, teka_proof_security_epoch)
SELECT x.sid::uuid, pg_catalog.now() + interval '14 days', x.tok, st.user_id, x.ass, x.life, pg_catalog.now(), pg_catalog.now(),
       st.credential_version, st.security_epoch
  FROM public.auth_security_state st
  JOIN (VALUES ('40000000-0000-4000-8000-000000000001', 'RCANARY-session-token-parent', 'a0000000-0000-4000-8000-000000000001', 'password', 'parent_sliding'),
               ('40000000-0000-4000-8000-000000000002', 'RCANARY-session-token-parent2', 'a0000000-0000-4000-8000-000000000002', 'password', 'parent_sliding'),
               ('40000000-0000-4000-8000-000000000004', 'RCANARY-session-token-staff', 'a0000000-0000-4000-8000-000000000004', 'password_totp', 'staff_absolute'),
               ('40000000-0000-4000-8000-000000000005', 'RCANARY-session-token-ped', 'a0000000-0000-4000-8000-000000000005', 'password_totp', 'staff_absolute'))
       AS x(sid, tok, uid, ass, life) ON st.user_id = x.uid::uuid;
INSERT INTO public.auth_step_up (id, session_id, user_id, method, security_epoch)
SELECT '50000000-0000-4000-8000-000000000004', '40000000-0000-4000-8000-000000000004', st.user_id, 'password_totp', st.security_epoch
  FROM public.auth_security_state st WHERE st.user_id = 'a0000000-0000-4000-8000-000000000004';
INSERT INTO public.auth_verification (identifier, value, expires_at) VALUES
  ('reset-password:RCANARY-reset-token', 'a0000000-0000-4000-8000-000000000002', pg_catalog.now() + interval '30 minutes');
INSERT INTO public.audit_event (actor_type, action, outcome, target_type, target_id, metadata) VALUES
  ('system', 'recovery_lab.synthetic', 'success', 'household', 'd0000000-0000-4000-8000-000000000001', '{"lab": "RCANARY"}');
INSERT INTO public.mail_outbox (id, record_kind, message_kind, notice_kind, template_version, user_id, recipient_digest, payload_digest) VALUES
  ('61000000-0000-4000-8000-000000000001', 'outbox', 'password_changed', NULL, 'teka-mail-v1', 'a0000000-0000-4000-8000-000000000002', repeat('c3', 32), repeat('d4', 32)),
  ('61000000-0000-4000-8000-000000000002', 'outbox', 'security_notice', 'sessions_revoked', 'teka-mail-v1', 'a0000000-0000-4000-8000-000000000004', repeat('c5', 32), repeat('d6', 32));
COMMIT;
-- A job claimed by a worker at the fence (it may have been handed to the provider): through the live claim guard.
BEGIN;
UPDATE public.mail_outbox SET status = 'claimed', attempts = 1, provider = 'mailpit', claim_token = gen_random_uuid(),
       lease_until = clock_timestamp() + interval '60 seconds'
 WHERE id = '61000000-0000-4000-8000-000000000002';
COMMIT;
