import {
  createClient as createSupabaseAdminClient,
  type SupabaseClient,
  type User as AuthUser,
} from "@supabase/supabase-js";
import type { User } from "@/lib/types";

function getServiceRoleClient(): SupabaseClient | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey =
    process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY;

  if (!url || !serviceKey) {
    return null;
  }

  return createSupabaseAdminClient(url, serviceKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
}

/**
 * Ensures the authenticated user has a corresponding row in `public.users`.
 * Prevents foreign-key errors (such as `groups_created_by_fkey`) when the
 * `auth.users` -> `public.users` database trigger is missing.
 */
export async function ensureUserProfile(
  supabase: SupabaseClient,
  authUser: AuthUser,
): Promise<User | null> {
  const { data: existing, error: existingError } = await supabase
    .from("users")
    .select("*")
    .eq("id", authUser.id)
    .maybeSingle();

  if (existingError) {
    console.error("[ensureUserProfile] Failed to query public.users:", {
      code: existingError.code,
      message: existingError.message,
    });
  }

  if (existing) {
    return existing as User;
  }

  const email = authUser.email ?? "";
  const fallbackName =
    authUser.user_metadata?.full_name ||
    authUser.user_metadata?.name ||
    (email ? email.split("@")[0] : "User");
  const avatarUrl =
    authUser.user_metadata?.avatar_url ||
    authUser.user_metadata?.picture ||
    null;

  const profilePayload = {
    id: authUser.id,
    email,
    name: fallbackName,
    avatar_url: avatarUrl,
  };

  // 1. Try direct insert as the authenticated user (uses "Users can insert own profile" RLS)
  const { data: inserted, error: insertError } = await supabase
    .from("users")
    .insert(profilePayload)
    .select("*")
    .maybeSingle();

  if (!insertError && inserted) {
    return inserted as User;
  }

  if (insertError?.code === "23505") {
    // Check if created concurrently by another request
    const { data: byId } = await supabase
      .from("users")
      .select("*")
      .eq("id", authUser.id)
      .maybeSingle();
    if (byId) {
      return byId as User;
    }

    if (email) {
      const { data: byEmail } = await supabase
        .from("users")
        .select("id, email")
        .eq("email", email)
        .maybeSingle();
      if (byEmail && byEmail.id !== authUser.id) {
        console.error(
          "[ensureUserProfile] Email conflict: public.users already has a row for this email with a different UUID.",
          { existingPublicUserId: byEmail.id, authUserId: authUser.id, email },
        );
        return null;
      }
    }
  }

  if (insertError) {
    console.error("[ensureUserProfile] Direct insert into public.users failed:", {
      code: insertError.code,
      message: insertError.message,
      details: insertError.details,
      hint: insertError.hint,
    });
  }

  // 2. Server-only fallback when dev DB lacks an INSERT RLS policy on public.users
  //    Strictly scoped to the already-verified `authUser.id` from `supabase.auth.getUser()`.
  const adminClient = getServiceRoleClient();
  if (adminClient) {
    const { data: adminInserted, error: adminError } = await adminClient
      .from("users")
      .upsert(profilePayload, { onConflict: "id" })
      .select("*")
      .maybeSingle();

    if (!adminError && adminInserted) {
      return adminInserted as User;
    }

    if (adminError) {
      console.error("[ensureUserProfile] Service-role profile sync failed:", {
        code: adminError.code,
        message: adminError.message,
        details: adminError.details,
      });
    }
  }

  return null;
}

/**
 * Logs raw database/server error details on the server and returns a clean,
 * user-friendly message so SQL or constraint errors never leak to the client.
 */
export function getSafeActionError(
  error:
    | { message?: string; code?: string; details?: string; hint?: string }
    | null
    | undefined,
  fallbackMessage: string,
  context: string,
): string {
  if (error) {
    console.error(`[${context}]`, {
      code: error.code,
      message: error.message,
      details: error.details,
      hint: error.hint,
    });
  }
  return fallbackMessage;
}
