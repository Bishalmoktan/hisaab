-- Migration: Partial payments support with atomic FIFO split allocation
-- Run via Supabase SQL Editor or `supabase db push`

-- 1. Track settled/paid amount per split without mutating original amount_owed
ALTER TABLE public.expense_splits
  ADD COLUMN IF NOT EXISTS amount_paid numeric(10,2) NOT NULL DEFAULT 0;

-- Backfill already-approved splits so amount_paid matches amount_owed
UPDATE public.expense_splits
SET amount_paid = amount_owed
WHERE status = 'approved'
  AND amount_paid < amount_owed;

-- Add integrity check constraint for amount_paid
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'expense_splits_amount_paid_check'
  ) THEN
    ALTER TABLE public.expense_splits
      ADD CONSTRAINT expense_splits_amount_paid_check
      CHECK (amount_paid >= 0 AND amount_paid <= amount_owed);
  END IF;
END $$;

-- 2. Partial payments table (debtor -> creditor transfers within a group)
CREATE TABLE IF NOT EXISTS public.partial_payments (
  id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  group_id uuid NOT NULL REFERENCES public.groups(id) ON DELETE CASCADE,
  from_user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  to_user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  amount numeric(10,2) NOT NULL CHECK (amount > 0),
  note text,
  status text NOT NULL DEFAULT 'paid' CHECK (status IN ('paid', 'approved', 'rejected')),
  created_at timestamptz NOT NULL DEFAULT now(),
  approved_at timestamptz,
  CONSTRAINT partial_payments_distinct_users CHECK (from_user_id <> to_user_id)
);

-- Indexes for fast group & pairwise lookups
CREATE INDEX IF NOT EXISTS idx_partial_payments_group_status
  ON public.partial_payments (group_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_partial_payments_pair
  ON public.partial_payments (group_id, from_user_id, to_user_id, status);

-- 3. Row Level Security policies
ALTER TABLE public.partial_payments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Group members can read partial payments" ON public.partial_payments;
DROP POLICY IF EXISTS "Debtor can create partial payments" ON public.partial_payments;
DROP POLICY IF EXISTS "Creditor can review partial payments" ON public.partial_payments;
DROP POLICY IF EXISTS "Debtor can cancel pending partial payments" ON public.partial_payments;

CREATE POLICY "Group members can read partial payments"
  ON public.partial_payments FOR SELECT TO authenticated
  USING (public.is_group_member(group_id));

CREATE POLICY "Debtor can create partial payments"
  ON public.partial_payments FOR INSERT TO authenticated
  WITH CHECK (
    from_user_id = (SELECT auth.uid())
    AND from_user_id <> to_user_id
    AND status = 'paid'
    AND public.is_group_member(group_id)
    AND public.is_group_member(group_id, to_user_id)
  );

CREATE POLICY "Creditor can review partial payments"
  ON public.partial_payments FOR UPDATE TO authenticated
  USING (
    to_user_id = (SELECT auth.uid())
    AND status = 'paid'
    AND public.is_group_member(group_id)
  )
  WITH CHECK (
    to_user_id = (SELECT auth.uid())
    AND status IN ('approved', 'rejected')
  );

CREATE POLICY "Debtor can cancel pending partial payments"
  ON public.partial_payments FOR DELETE TO authenticated
  USING (
    from_user_id = (SELECT auth.uid())
    AND status = 'paid'
  );

-- 4. Atomic FIFO approval RPC: locks payment + unsettled splits so double-approval is impossible
CREATE OR REPLACE FUNCTION public.approve_partial_payment(p_payment_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_payment public.partial_payments%ROWTYPE;
  v_remaining numeric(10,2);
  v_total_available numeric(10,2);
  v_split RECORD;
  v_split_remaining numeric(10,2);
  v_apply numeric(10,2);
  v_new_paid numeric(10,2);
  v_splits_updated integer := 0;
  v_splits_settled integer := 0;
  v_now timestamptz := now();
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  -- Lock the payment row to prevent concurrent approvals
  SELECT *
  INTO v_payment
  FROM public.partial_payments
  WHERE id = p_payment_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Partial payment not found';
  END IF;

  IF v_payment.to_user_id <> v_uid THEN
    RAISE EXCEPTION 'Not authorized to approve this payment';
  END IF;

  IF v_payment.status <> 'paid' THEN
    RAISE EXCEPTION 'This partial payment has already been processed';
  END IF;

  -- Verify enough unsettled split balance exists from debtor to creditor in this group
  SELECT COALESCE(SUM(GREATEST(0, es.amount_owed - es.amount_paid)), 0)
  INTO v_total_available
  FROM public.expense_splits es
  JOIN public.expenses e ON e.id = es.expense_id
  WHERE e.group_id = v_payment.group_id
    AND e.paid_by = v_payment.to_user_id
    AND es.user_id = v_payment.from_user_id
    AND es.status <> 'approved';

  IF v_total_available + 0.01 < v_payment.amount THEN
    RAISE EXCEPTION 'Remaining unsettled balance (%) is less than the partial payment amount (%)',
      v_total_available, v_payment.amount;
  END IF;

  -- Allocate payment FIFO across unsettled splits (prefer pending splits first, then oldest date)
  v_remaining := v_payment.amount;

  FOR v_split IN
    SELECT es.id, es.amount_owed, es.amount_paid, es.status, es.paid_at
    FROM public.expense_splits es
    JOIN public.expenses e ON e.id = es.expense_id
    WHERE e.group_id = v_payment.group_id
      AND e.paid_by = v_payment.to_user_id
      AND es.user_id = v_payment.from_user_id
      AND es.status <> 'approved'
      AND (es.amount_owed - es.amount_paid) > 0
    ORDER BY
      CASE WHEN es.status = 'pending' THEN 0 ELSE 1 END ASC,
      e.date ASC,
      e.created_at ASC,
      es.id ASC
    FOR UPDATE OF es
  LOOP
    EXIT WHEN v_remaining <= 0.005;

    v_split_remaining := ROUND((v_split.amount_owed - v_split.amount_paid)::numeric, 2);
    IF v_split_remaining <= 0 THEN
      CONTINUE;
    END IF;

    v_apply := LEAST(v_remaining, v_split_remaining);
    v_new_paid := ROUND((v_split.amount_paid + v_apply)::numeric, 2);

    IF v_new_paid >= v_split.amount_owed - 0.005 THEN
      UPDATE public.expense_splits
      SET
        amount_paid = amount_owed,
        status = 'approved',
        paid_at = COALESCE(paid_at, v_now),
        approved_at = v_now,
        updated_at = v_now
      WHERE id = v_split.id;

      v_splits_settled := v_splits_settled + 1;
    ELSE
      UPDATE public.expense_splits
      SET
        amount_paid = v_new_paid,
        updated_at = v_now
      WHERE id = v_split.id;
    END IF;

    v_splits_updated := v_splits_updated + 1;
    v_remaining := ROUND((v_remaining - v_apply)::numeric, 2);
  END LOOP;

  -- Mark the partial payment approved
  UPDATE public.partial_payments
  SET
    status = 'approved',
    approved_at = v_now
  WHERE id = v_payment.id;

  RETURN jsonb_build_object(
    'payment_id', v_payment.id,
    'group_id', v_payment.group_id,
    'from_user_id', v_payment.from_user_id,
    'to_user_id', v_payment.to_user_id,
    'amount', v_payment.amount,
    'splits_updated', v_splits_updated,
    'splits_settled', v_splits_settled
  );
END;
$$;

-- Grants
GRANT ALL ON TABLE public.partial_payments TO anon;
GRANT ALL ON TABLE public.partial_payments TO authenticated;
GRANT ALL ON TABLE public.partial_payments TO service_role;

GRANT EXECUTE ON FUNCTION public.approve_partial_payment(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.approve_partial_payment(uuid) TO service_role;

-- Enable realtime updates on partial_payments
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'partial_payments'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE ONLY public.partial_payments;
  END IF;
END $$;
