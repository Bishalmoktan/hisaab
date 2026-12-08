-- Add user theme preference column to public.users
ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS theme text NOT NULL DEFAULT 'warm-ledger';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'users_theme_check'
  ) THEN
    ALTER TABLE public.users
      ADD CONSTRAINT users_theme_check
      CHECK (
        theme IN (
          'warm-ledger',
          'forest-sage',
          'nordic-fjord',
          'midnight-slate',
          'obsidian-emerald'
        )
      );
  END IF;
END $$;
