'use client';

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import {
  DEFAULT_THEME,
  THEME_STORAGE_KEY,
  THEMES,
  getThemeDefinition,
  isValidThemeId,
  type ThemeDefinition,
  type ThemeId,
} from '@/lib/themes';
import { updateUserProfile } from '@/lib/services/profile';
import { toast } from 'sonner';

interface ThemeContextValue {
  theme: ThemeId;
  activeThemeDef: ThemeDefinition;
  themes: ThemeDefinition[];
  isSaving: boolean;
  setTheme: (nextTheme: ThemeId, options?: { persist?: boolean; silent?: boolean }) => Promise<void>;
  syncFromUser: (userTheme?: string | null) => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

function applyThemeToDom(themeId: ThemeId) {
  if (typeof document === 'undefined') return;
  const def = getThemeDefinition(themeId);
  const root = document.documentElement;
  root.setAttribute('data-theme', def.id);

  if (def.mode === 'dark') {
    root.classList.add('dark');
  } else {
    root.classList.remove('dark');
  }

  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) {
    metaTheme.setAttribute('content', def.themeColor);
  }
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [theme, setThemeState] = useState<ThemeId>(DEFAULT_THEME);
  const [isSaving, setIsSaving] = useState(false);
  const savingRef = useRef(false);
  const lastSyncedUserThemeRef = useRef<string | null>(null);

  // Hydrate initial theme from localStorage or DOM attribute set by blocking head script
  useEffect(() => {
    try {
      const domTheme = document.documentElement.getAttribute('data-theme');
      const storedTheme = window.localStorage.getItem(THEME_STORAGE_KEY);
      const initial = isValidThemeId(storedTheme)
        ? storedTheme
        : isValidThemeId(domTheme)
          ? domTheme
          : DEFAULT_THEME;

      setThemeState(initial);
      applyThemeToDom(initial);
    } catch {
      applyThemeToDom(DEFAULT_THEME);
    }
  }, []);

  const setTheme = useCallback(
    async (
      nextTheme: ThemeId,
      options: { persist?: boolean; silent?: boolean } = {},
    ) => {
      const { persist = true, silent = false } = options;
      if (!isValidThemeId(nextTheme)) return;

      setThemeState(nextTheme);
      applyThemeToDom(nextTheme);
      try {
        window.localStorage.setItem(THEME_STORAGE_KEY, nextTheme);
      } catch {
        // Ignore storage quota errors
      }

      const def = getThemeDefinition(nextTheme);

      if (!persist) {
        if (!silent) toast.success(`Theme switched to ${def.name}`);
        return;
      }

      savingRef.current = true;
      setIsSaving(true);
      try {
        const res = await updateUserProfile({ theme: nextTheme });
        if (!res.success) {
          // Guest or unauthenticated context still keeps local preference cleanly
          if (res.message !== 'Not authenticated' && !silent) {
            toast.error(res.message || 'Could not save theme preference');
          }
        } else {
          lastSyncedUserThemeRef.current = nextTheme;
          if (!silent) {
            toast.success(`Theme set to ${def.name}`);
          }
        }
      } catch {
        if (!silent) {
          toast.error('Applied locally, but failed to sync theme to profile');
        }
      } finally {
        savingRef.current = false;
        setIsSaving(false);
      }
    },
    [],
  );

  const syncFromUser = useCallback((userTheme?: string | null) => {
    if (savingRef.current) return;
    if (!isValidThemeId(userTheme)) return;
    if (lastSyncedUserThemeRef.current === userTheme) return;

    lastSyncedUserThemeRef.current = userTheme;
    setThemeState(userTheme);
    applyThemeToDom(userTheme);
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, userTheme);
    } catch {
      // Ignore storage errors
    }
  }, []);

  const activeThemeDef = getThemeDefinition(theme);

  return (
    <ThemeContext.Provider
      value={{
        theme,
        activeThemeDef,
        themes: THEMES,
        isSaving,
        setTheme,
        syncFromUser,
      }}
    >
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    throw new Error('useTheme must be used within a ThemeProvider');
  }
  return ctx;
}
