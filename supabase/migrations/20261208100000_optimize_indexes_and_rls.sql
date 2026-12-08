-- Migration: Database indexing, trigram search, and RLS optimization
-- Run this in Supabase SQL Editor or via `supabase db push`

-- 1. Enable pg_trgm for fast case-insensitive title search (ILIKE '%query%')
CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA extensions;

-- 2. Composite & Partial Indexes for hot query paths
-- Group expenses list sorted by date DESC, created_at DESC (eliminates filesort for paginated 20-row queries)
CREATE INDEX IF NOT EXISTS idx_expenses_group_date_created
  ON public.expenses (group_id, date DESC, created_at DESC);

-- Cross-group recent & monthly expenses queries
CREATE INDEX IF NOT EXISTS idx_expenses_date_created
  ON public.expenses (date DESC, created_at DESC);

-- Fast title search inside groups
CREATE INDEX IF NOT EXISTS idx_expenses_title_trgm
  ON public.expenses USING gin (title extensions.gin_trgm_ops);

-- Partial composite index for unsettled splits (used by balances, pairwise debts, dashboard net position)
CREATE INDEX IF NOT EXISTS idx_expense_splits_unsettled_expense
  ON public.expense_splits (expense_id, user_id, status)
  WHERE status <> 'approved';

-- User split lookups by status (Your Expenses, markDebtAsPaidForUser, my_pending filter)
CREATE INDEX IF NOT EXISTS idx_expense_splits_user_status
  ON public.expense_splits (user_id, status, expense_id);

-- Push notification lookup by user_id (previously missing!)
CREATE INDEX IF NOT EXISTS idx_push_subscriptions_user_id
  ON public.push_subscriptions (user_id);

-- Group invites email lookup
CREATE INDEX IF NOT EXISTS idx_group_invites_email
  ON public.group_invites (email);

-- Gaming hot indexes (latest round per table & latest action sequence per round)
CREATE INDEX IF NOT EXISTS idx_game_rounds_table_round
  ON public.game_rounds (table_id, round_number DESC);

CREATE INDEX IF NOT EXISTS idx_game_actions_round_seq
  ON public.game_actions (round_id, sequence DESC);

-- 3. Make helper functions SECURITY DEFINER so RLS checks on group_members do not recurse
CREATE OR REPLACE FUNCTION public.is_group_admin(gid uuid) RETURNS boolean
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path TO 'public'
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.group_members gm
    WHERE gm.group_id = gid
      AND gm.user_id = (SELECT auth.uid())
      AND gm.role = 'admin'
  );
$$;

CREATE OR REPLACE FUNCTION public.is_group_member(gid uuid) RETURNS boolean
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path TO 'public'
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.group_members gm
    WHERE gm.group_id = gid
      AND gm.user_id = (SELECT auth.uid())
  );
$$;

-- 4. Deduplicate overlapping permissive RLS policies & cache auth.uid() per statement
-- USERS
DROP POLICY IF EXISTS "read own profile" ON public.users;
DROP POLICY IF EXISTS "insert own profile" ON public.users;
DROP POLICY IF EXISTS "update own profile" ON public.users;
DROP POLICY IF EXISTS "Users can read all profiles" ON public.users;
DROP POLICY IF EXISTS "Users can insert own profile" ON public.users;
DROP POLICY IF EXISTS "Users can update own profile" ON public.users;

CREATE POLICY "Users can read all profiles"
  ON public.users FOR SELECT TO authenticated
  USING (true);

CREATE POLICY "Users can insert own profile"
  ON public.users FOR INSERT TO authenticated
  WITH CHECK ((SELECT auth.uid()) = id);

CREATE POLICY "Users can update own profile"
  ON public.users FOR UPDATE TO authenticated
  USING ((SELECT auth.uid()) = id)
  WITH CHECK ((SELECT auth.uid()) = id);

-- GROUPS
DROP POLICY IF EXISTS "Members can read their groups" ON public.groups;
DROP POLICY IF EXISTS "members can read groups" ON public.groups;
DROP POLICY IF EXISTS "Authenticated users can create groups" ON public.groups;
DROP POLICY IF EXISTS "create group" ON public.groups;
DROP POLICY IF EXISTS "Admins can update groups" ON public.groups;
DROP POLICY IF EXISTS "admin can update group" ON public.groups;
DROP POLICY IF EXISTS "Admins can delete groups" ON public.groups;
DROP POLICY IF EXISTS "admin can delete group" ON public.groups;

CREATE POLICY "Members can read their groups"
  ON public.groups FOR SELECT TO authenticated
  USING (public.is_group_member(id));

CREATE POLICY "Authenticated users can create groups"
  ON public.groups FOR INSERT TO authenticated
  WITH CHECK ((SELECT auth.uid()) = created_by);

CREATE POLICY "Admins can update groups"
  ON public.groups FOR UPDATE TO authenticated
  USING (public.is_group_admin(id))
  WITH CHECK (public.is_group_admin(id));

CREATE POLICY "Admins can delete groups"
  ON public.groups FOR DELETE TO authenticated
  USING (public.is_group_admin(id));

-- GROUP MEMBERS
DROP POLICY IF EXISTS "Members can read group membership" ON public.group_members;
DROP POLICY IF EXISTS "view membership if member" ON public.group_members;
DROP POLICY IF EXISTS "Admins or self can add members" ON public.group_members;
DROP POLICY IF EXISTS "join group (self only)" ON public.group_members;
DROP POLICY IF EXISTS "Admins or self can remove members" ON public.group_members;
DROP POLICY IF EXISTS "Admins can update member roles" ON public.group_members;
DROP POLICY IF EXISTS "admin manages members" ON public.group_members;

CREATE POLICY "Members can read group membership"
  ON public.group_members FOR SELECT TO authenticated
  USING ((user_id = (SELECT auth.uid())) OR public.is_group_member(group_id));

CREATE POLICY "Admins or self can add members"
  ON public.group_members FOR INSERT TO authenticated
  WITH CHECK ((user_id = (SELECT auth.uid())) OR public.is_group_admin(group_id));

CREATE POLICY "Admins can update member roles"
  ON public.group_members FOR UPDATE TO authenticated
  USING (public.is_group_admin(group_id))
  WITH CHECK (public.is_group_admin(group_id));

CREATE POLICY "Admins or self can remove members"
  ON public.group_members FOR DELETE TO authenticated
  USING ((user_id = (SELECT auth.uid())) OR public.is_group_admin(group_id));

-- GROUP INVITES
DROP POLICY IF EXISTS "Admins can read invites" ON public.group_invites;
DROP POLICY IF EXISTS "Members can read group invites" ON public.group_invites;
DROP POLICY IF EXISTS "view invites" ON public.group_invites;
DROP POLICY IF EXISTS "Admins can create invites" ON public.group_invites;
DROP POLICY IF EXISTS "create invites" ON public.group_invites;
DROP POLICY IF EXISTS "Admins can delete invites" ON public.group_invites;
DROP POLICY IF EXISTS "delete invites" ON public.group_invites;

CREATE POLICY "Members can read group invites"
  ON public.group_invites FOR SELECT TO authenticated
  USING ((invited_by = (SELECT auth.uid())) OR public.is_group_member(group_id));

CREATE POLICY "Admins can create invites"
  ON public.group_invites FOR INSERT TO authenticated
  WITH CHECK ((invited_by = (SELECT auth.uid())) AND public.is_group_admin(group_id));

CREATE POLICY "Admins can delete invites"
  ON public.group_invites FOR DELETE TO authenticated
  USING (public.is_group_admin(group_id));

-- EXPENSES
DROP POLICY IF EXISTS "Group members can read expenses" ON public.expenses;
DROP POLICY IF EXISTS "view expenses" ON public.expenses;
DROP POLICY IF EXISTS "Group members can create expenses" ON public.expenses;
DROP POLICY IF EXISTS "create expenses" ON public.expenses;
DROP POLICY IF EXISTS "Payer or admin can update expenses" ON public.expenses;
DROP POLICY IF EXISTS "update expenses" ON public.expenses;
DROP POLICY IF EXISTS "Payer or admin can delete expenses" ON public.expenses;
DROP POLICY IF EXISTS "delete expenses" ON public.expenses;

CREATE POLICY "Group members can read expenses"
  ON public.expenses FOR SELECT TO authenticated
  USING (public.is_group_member(group_id));

CREATE POLICY "Group members can create expenses"
  ON public.expenses FOR INSERT TO authenticated
  WITH CHECK ((paid_by = (SELECT auth.uid())) AND public.is_group_member(group_id));

CREATE POLICY "Payer or admin can update expenses"
  ON public.expenses FOR UPDATE TO authenticated
  USING ((paid_by = (SELECT auth.uid())) OR public.is_group_admin(group_id))
  WITH CHECK ((paid_by = (SELECT auth.uid())) OR public.is_group_admin(group_id));

CREATE POLICY "Payer or admin can delete expenses"
  ON public.expenses FOR DELETE TO authenticated
  USING ((paid_by = (SELECT auth.uid())) OR public.is_group_admin(group_id));

-- EXPENSE SPLITS
DROP POLICY IF EXISTS "Group members can read splits" ON public.expense_splits;
DROP POLICY IF EXISTS "view splits" ON public.expense_splits;
DROP POLICY IF EXISTS "Payer can create splits" ON public.expense_splits;
DROP POLICY IF EXISTS "create splits" ON public.expense_splits;
DROP POLICY IF EXISTS "User or payer can update splits" ON public.expense_splits;
DROP POLICY IF EXISTS "update splits" ON public.expense_splits;
DROP POLICY IF EXISTS "Payer can delete splits" ON public.expense_splits;
DROP POLICY IF EXISTS "delete splits" ON public.expense_splits;

CREATE POLICY "Group members can read splits"
  ON public.expense_splits FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.expenses e
    WHERE e.id = expense_splits.expense_id
      AND public.is_group_member(e.group_id)
  ));

CREATE POLICY "Payer can create splits"
  ON public.expense_splits FOR INSERT TO authenticated
  WITH CHECK (EXISTS (
    SELECT 1 FROM public.expenses e
    WHERE e.id = expense_splits.expense_id
      AND e.paid_by = (SELECT auth.uid())
  ));

CREATE POLICY "User or payer can update splits"
  ON public.expense_splits FOR UPDATE TO authenticated
  USING ((user_id = (SELECT auth.uid())) OR EXISTS (
    SELECT 1 FROM public.expenses e
    WHERE e.id = expense_splits.expense_id
      AND e.paid_by = (SELECT auth.uid())
  ))
  WITH CHECK ((user_id = (SELECT auth.uid())) OR EXISTS (
    SELECT 1 FROM public.expenses e
    WHERE e.id = expense_splits.expense_id
      AND e.paid_by = (SELECT auth.uid())
  ));

CREATE POLICY "Payer can delete splits"
  ON public.expense_splits FOR DELETE TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.expenses e
    WHERE e.id = expense_splits.expense_id
      AND e.paid_by = (SELECT auth.uid())
  ));
