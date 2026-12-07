-- Migration: Add bank_qr column to users table and configure bank-qrs storage bucket

-- 1. Add bank_qr column to public.users
ALTER TABLE public.users
ADD COLUMN IF NOT EXISTS bank_qr text;

-- 2. Ensure users can update their own profile row
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'users'
      AND policyname = 'Users can update own profile'
  ) THEN
    CREATE POLICY "Users can update own profile"
      ON public.users
      FOR UPDATE
      TO authenticated
      USING (auth.uid() = id)
      WITH CHECK (auth.uid() = id);
  END IF;
END $$;

-- 3. Create public storage bucket for user Bank QR images
INSERT INTO storage.buckets (id, name, public)
VALUES ('bank-qrs', 'bank-qrs', true)
ON CONFLICT (id) DO NOTHING;

-- 4. Storage RLS policies for bank-qrs bucket
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'storage'
      AND tablename = 'objects'
      AND policyname = 'Public read access for bank QRs'
  ) THEN
    CREATE POLICY "Public read access for bank QRs"
      ON storage.objects
      FOR SELECT
      USING (bucket_id = 'bank-qrs');
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'storage'
      AND tablename = 'objects'
      AND policyname = 'Authenticated users can upload their own bank QR'
  ) THEN
    CREATE POLICY "Authenticated users can upload their own bank QR"
      ON storage.objects
      FOR INSERT
      TO authenticated
      WITH CHECK (
        bucket_id = 'bank-qrs'
        AND (storage.foldername(name))[1] = auth.uid()::text
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'storage'
      AND tablename = 'objects'
      AND policyname = 'Authenticated users can update their own bank QR'
  ) THEN
    CREATE POLICY "Authenticated users can update their own bank QR"
      ON storage.objects
      FOR UPDATE
      TO authenticated
      USING (
        bucket_id = 'bank-qrs'
        AND (storage.foldername(name))[1] = auth.uid()::text
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'storage'
      AND tablename = 'objects'
      AND policyname = 'Authenticated users can delete their own bank QR'
  ) THEN
    CREATE POLICY "Authenticated users can delete their own bank QR"
      ON storage.objects
      FOR DELETE
      TO authenticated
      USING (
        bucket_id = 'bank-qrs'
        AND (storage.foldername(name))[1] = auth.uid()::text
      );
  END IF;
END $$;
