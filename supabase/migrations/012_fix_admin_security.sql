-- Migration 012: Fix admin security gaps
-- 1. Protect is_super_admin, admin_notes, is_banned, banned_reason in profiles trigger
-- 2. Drop and recreate the trigger function with additional field protections

-- Drop the existing trigger
DROP TRIGGER IF EXISTS protect_profile_plan_fields ON public.profiles;

-- Drop and recreate the function with additional field protections
CREATE OR REPLACE FUNCTION public.protect_profile_plan_fields()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF current_setting('request.jwt.claim.role', true) = 'authenticated' THEN
    -- Plan-related fields (existing)
    NEW.plan := OLD.plan;
    NEW.plan_expires_at := OLD.plan_expires_at;
    NEW.trial_ends_at := OLD.trial_ends_at;
    NEW.email := OLD.email;
    -- Admin/security fields (new - prevent privilege escalation)
    NEW.is_super_admin := OLD.is_super_admin;
    NEW.admin_notes := OLD.admin_notes;
    NEW.is_banned := OLD.is_banned;
    NEW.banned_reason := OLD.banned_reason;
    NEW.telegram_user_id := OLD.telegram_user_id;
    NEW.created_at := OLD.created_at;
  END IF;
  RETURN NEW;
END; $$;

-- Recreate the trigger
CREATE TRIGGER protect_profile_plan_fields
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.protect_profile_plan_fields();
