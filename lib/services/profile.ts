"use server";

import { createClient } from "@/lib/supabase/server";
import {
  ensureUserProfile,
  getSafeActionError,
} from "@/lib/supabase/user-profile";
import { revalidatePath } from "next/cache";
import { isValidThemeId, type ThemeId } from "@/lib/themes";

const MAX_QR_FILE_SIZE = 5 * 1024 * 1024; // 5 MB

/**
 * Update the current user's profile (display name, bank_qr, and/or theme).
 */
export async function updateUserProfile(input: {
  name?: string;
  bankQr?: string | null;
  theme?: ThemeId;
}): Promise<{
  success: boolean;
  message?: string;
  bankQr?: string | null;
  theme?: ThemeId;
  themePersistedToDb?: boolean;
}> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { success: false, message: "Not authenticated" };
  }

  await ensureUserProfile(supabase, user);

  const updates: { name?: string; bank_qr?: string | null; theme?: ThemeId } = {};
  if (typeof input.name === "string") {
    const trimmed = input.name.trim();
    if (!trimmed) {
      return { success: false, message: "Name cannot be empty" };
    }
    updates.name = trimmed;
  }

  if (input.bankQr !== undefined) {
    updates.bank_qr = input.bankQr;
  }

  if (input.theme !== undefined) {
    if (!isValidThemeId(input.theme)) {
      return { success: false, message: "Invalid theme selection" };
    }
    updates.theme = input.theme;
  }

  if (Object.keys(updates).length === 0) {
    return { success: true };
  }

  let themePersistedToDb = updates.theme !== undefined;
  let { error } = await supabase
    .from("users")
    .update(updates)
    .eq("id", user.id);

  // If the `theme` migration hasn't been applied yet, retry non-theme fields cleanly
  if (
    error &&
    updates.theme !== undefined &&
    error.message.toLowerCase().includes("theme")
  ) {
    themePersistedToDb = false;
    const { theme: _omitted, ...fallbackUpdates } = updates;
    if (Object.keys(fallbackUpdates).length > 0) {
      const retry = await supabase
        .from("users")
        .update(fallbackUpdates)
        .eq("id", user.id);
      error = retry.error;
    } else {
      return {
        success: true,
        theme: updates.theme,
        themePersistedToDb: false,
      };
    }
  }

  if (error) {
    return {
      success: false,
      message: getSafeActionError(
        error,
        "Could not update your profile. Please try again.",
        "updateUserProfile",
      ),
    };
  }

  revalidatePath("/dashboard");
  revalidatePath("/groups");
  revalidatePath("/expenses");
  revalidatePath("/gaming");
  revalidatePath("/profile");

  return {
    success: true,
    bankQr: updates.bank_qr,
    theme: updates.theme,
    themePersistedToDb,
  };
}

/**
 * Upload a bank QR image to the Supabase `bank-qrs` storage bucket
 * and persist its public URL in `users.bank_qr`.
 */
export async function uploadBankQr(formData: FormData): Promise<{
  success: boolean;
  message?: string;
  url?: string;
  storageUnavailable?: boolean;
}> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { success: false, message: "Not authenticated" };
  }

  await ensureUserProfile(supabase, user);

  const file = formData.get("file") as File | null;
  if (!file || file.size === 0) {
    return { success: false, message: "No image file provided" };
  }

  if (!file.type.startsWith("image/")) {
    return { success: false, message: "Please upload an image file (PNG, JPG, WebP)" };
  }

  if (file.size > MAX_QR_FILE_SIZE) {
    return { success: false, message: "Image size must be under 5 MB" };
  }

  const ext = file.name.split(".").pop()?.toLowerCase() || "png";
  const filePath = `${user.id}/bank-qr-${Date.now()}.${ext}`;
  const arrayBuffer = await file.arrayBuffer();

  const { error: uploadError } = await supabase.storage
    .from("bank-qrs")
    .upload(filePath, arrayBuffer, {
      contentType: file.type,
      upsert: true,
    });

  if (uploadError) {
    return {
      success: false,
      storageUnavailable: true,
      message: getSafeActionError(
        uploadError,
        "Could not upload QR image. Please try again.",
        "uploadBankQr:storage",
      ),
    };
  }

  const { data: publicUrlData } = supabase.storage
    .from("bank-qrs")
    .getPublicUrl(filePath);

  const publicUrl = publicUrlData.publicUrl;

  const { error: updateError } = await supabase
    .from("users")
    .update({ bank_qr: publicUrl })
    .eq("id", user.id);

  if (updateError) {
    return {
      success: false,
      message: getSafeActionError(
        updateError,
        "Could not save your QR code. Please try again.",
        "uploadBankQr:update",
      ),
    };
  }

  revalidatePath("/dashboard");
  revalidatePath("/groups");
  revalidatePath("/expenses");
  revalidatePath("/gaming");
  revalidatePath("/profile");

  return { success: true, url: publicUrl };
}
