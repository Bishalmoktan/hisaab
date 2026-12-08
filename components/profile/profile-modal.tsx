'use client';

import React, { useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import type { User } from '@/lib/types';
import { updateUserProfile, uploadBankQr } from '@/lib/services/profile';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { ThemePickerGrid } from '@/components/theme/theme-selector';
import { QrCode, Upload, Trash2, Loader2, Check, UserCog, Palette } from 'lucide-react';
import { toast } from 'sonner';

interface ProfileFormProps {
  user: User;
  onSuccess?: () => void;
  onCancel?: () => void;
}

/**
 * Compresses an image file into a compact data URL as a fallback
 * when Supabase Storage bucket is unavailable.
 */
async function compressImageToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const objectUrl = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      const maxDim = 512;
      let { width, height } = img;
      if (width > maxDim || height > maxDim) {
        const ratio = Math.min(maxDim / width, maxDim / height);
        width = Math.round(width * ratio);
        height = Math.round(height * ratio);
      }
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('Could not process image'));
        return;
      }
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, width, height);
      ctx.drawImage(img, 0, 0, width, height);
      resolve(canvas.toDataURL('image/jpeg', 0.85));
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Invalid image file'));
    };
    img.src = objectUrl;
  });
}

export function ProfileForm({ user, onSuccess, onCancel }: ProfileFormProps) {
  const router = useRouter();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [name, setName] = useState(user.name);
  const [qrPreview, setQrPreview] = useState<string | null>(user.bank_qr ?? null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [removeQr, setRemoveQr] = useState(false);
  const [saving, setSaving] = useState(false);

  const initials = user.name
    .split(' ')
    .map((n) => n[0])
    .join('')
    .toUpperCase()
    .slice(0, 2);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith('image/')) {
      toast.error('Please select an image file (PNG, JPG, WebP)');
      return;
    }

    if (file.size > 5 * 1024 * 1024) {
      toast.error('QR image must be smaller than 5 MB');
      return;
    }

    setSelectedFile(file);
    setRemoveQr(false);
    const previewUrl = URL.createObjectURL(file);
    setQrPreview(previewUrl);
  };

  const handleRemoveQr = () => {
    setSelectedFile(null);
    setQrPreview(null);
    setRemoveQr(true);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      toast.error('Name is required');
      return;
    }

    setSaving(true);
    try {
      let finalBankQr: string | null | undefined = undefined;

      if (selectedFile) {
        const formData = new FormData();
        formData.append('file', selectedFile);
        const uploadRes = await uploadBankQr(formData);

        if (uploadRes.success && uploadRes.url) {
          finalBankQr = uploadRes.url;
        } else if (uploadRes.storageUnavailable) {
          // Fallback to compressed inline data URL so it works even without bucket setup
          finalBankQr = await compressImageToDataUrl(selectedFile);
        } else {
          toast.error(uploadRes.message || 'Failed to upload QR image');
          setSaving(false);
          return;
        }
      } else if (removeQr) {
        finalBankQr = null;
      }

      const updateRes = await updateUserProfile({
        name: name.trim(),
        ...(finalBankQr !== undefined ? { bankQr: finalBankQr } : {}),
      });

      if (!updateRes.success) {
        toast.error(updateRes.message || 'Failed to update profile');
        setSaving(false);
        return;
      }

      toast.success('Profile updated successfully!');
      router.refresh();
      onSuccess?.();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Something went wrong');
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-5">
      {/* Avatar & Email Header */}
      <div className="flex items-center gap-3 p-3 rounded-sm bg-surface-container-low border border-outline-variant">
        <Avatar className="w-12 h-12 shrink-0">
          <AvatarImage src={user.avatar_url ?? undefined} />
          <AvatarFallback className="bg-inverse-surface text-inverse-on-surface font-medium">
            {initials}
          </AvatarFallback>
        </Avatar>
        <div className="min-w-0">
          <div className="text-sm font-semibold text-on-surface truncate">{user.name}</div>
          <div className="text-xs text-on-surface-variant truncate">{user.email}</div>
        </div>
      </div>

      {/* Display Name */}
      <div className="space-y-1.5">
        <Label htmlFor="profile-name">Display Name</Label>
        <Input
          id="profile-name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Your name"
          required
        />
      </div>

      {/* Appearance & Theme Preference */}
      <div className="space-y-2 pt-1 border-t border-outline-variant">
        <Label className="flex items-center gap-1.5 text-on-surface pt-3">
          <Palette className="w-4 h-4 text-primary" />
          Appearance Theme
        </Label>
        <p className="text-xs text-on-surface-variant">
          Applies immediately and syncs to your account across devices.
        </p>
        <ThemePickerGrid />
      </div>

      {/* Bank QR Upload */}
      <div className="space-y-2 pt-1 border-t border-outline-variant">
        <div className="flex items-center justify-between pt-3">
          <Label className="flex items-center gap-1.5 text-on-surface">
            <QrCode className="w-4 h-4 text-primary" />
            Bank / Payment QR Code
          </Label>
          {qrPreview && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={handleRemoveQr}
              className="h-7 px-2 text-xs text-error hover:text-error hover:bg-error-container/50"
            >
              <Trash2 className="w-3.5 h-3.5 mr-1" />
              Remove QR
            </Button>
          )}
        </div>
        <p className="text-xs text-on-surface-variant">
          Upload your bank or UPI/Fonepay QR code. When you pay for an expense, group members can scan this QR directly on the expense detail page.
        </p>

        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          onChange={handleFileChange}
          className="hidden"
        />

        {qrPreview ? (
          <div className="flex flex-col items-center gap-3 p-4 rounded-sm border border-outline-variant bg-surface-container-low">
            <div className="p-2 bg-surface-container-lowest rounded-sm border border-outline-variant">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={qrPreview}
                alt="Your Bank QR"
                className="w-44 h-44 object-contain rounded-sm"
              />
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => fileInputRef.current?.click()}
              className="text-xs rounded-sm border-outline-variant bg-surface-container-lowest"
            >
              <Upload className="w-3.5 h-3.5 mr-1.5" />
              Change QR Image
            </Button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="w-full py-8 px-4 rounded-sm border border-dashed border-outline hover:border-primary hover:bg-primary-container/30 transition-colors duration-state-change ease-state-change flex flex-col items-center justify-center gap-2 text-center bg-surface-container-low"
          >
            <div className="w-10 h-10 rounded-full bg-primary-container text-on-primary-container flex items-center justify-center">
              <Upload className="w-5 h-5" />
            </div>
            <div className="text-xs sm:text-sm font-medium text-on-surface">
              Click to upload Bank QR image
            </div>
            <div className="text-[11px] text-on-surface-variant">
              PNG, JPG, or WebP up to 5 MB
            </div>
          </button>
        )}
      </div>

      <div className="flex justify-end gap-2 pt-2">
        {onCancel && (
          <Button type="button" variant="ghost" onClick={onCancel} disabled={saving}>
            Cancel
          </Button>
        )}
        <Button type="submit" disabled={saving} className="bg-primary text-on-primary hover:opacity-90 rounded-sm">
          {saving ? (
            <Loader2 className="w-4 h-4 mr-2 animate-spin" />
          ) : (
            <Check className="w-4 h-4 mr-2" />
          )}
          Save Profile
        </Button>
      </div>
    </form>
  );
}

interface ProfileModalProps {
  user: User;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function ProfileModal({ user, open, onOpenChange }: ProfileModalProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md max-h-[90vh] overflow-y-auto bg-surface-container-lowest border-outline-variant rounded">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-on-surface">
            <UserCog className="w-5 h-5 text-primary" />
            Profile, Theme &amp; Bank QR
          </DialogTitle>
          <DialogDescription>
            Customize your appearance theme, display name, and payment QR code.
          </DialogDescription>
        </DialogHeader>
        <ProfileForm
          key={`${user.id}-${user.name}-${user.bank_qr ?? ''}-${open}`}
          user={user}
          onSuccess={() => onOpenChange(false)}
          onCancel={() => onOpenChange(false)}
        />
      </DialogContent>
    </Dialog>
  );
}
