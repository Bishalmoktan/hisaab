-- Migration: Add bank_qr column to users table and configure bank-qrs storage bucket

-- 1. Add bank_qr column to public.users
ALTER TABLE public.users
ADD COLUMN IF NOT EXISTS bank_qr text;