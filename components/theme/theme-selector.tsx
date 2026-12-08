'use client';

import React from 'react';
import { Check, Moon, Palette, Sun } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useTheme } from '@/components/theme/theme-provider';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import type { ThemeId } from '@/lib/themes';

interface ThemePickerGridProps {
  persist?: boolean;
  onSelect?: (themeId: ThemeId) => void;
}

/**
 * Rich visual swatch grid used inside Profile & Preferences modal.
 */
export function ThemePickerGrid({ persist = true, onSelect }: ThemePickerGridProps) {
  const { theme, themes, setTheme } = useTheme();

  const handleChoose = (themeId: ThemeId) => {
    void setTheme(themeId, { persist });
    onSelect?.(themeId);
  };

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5" role="radiogroup" aria-label="Color theme">
      {themes.map((t) => {
        const selected = theme === t.id;
        return (
          <button
            key={t.id}
            type="button"
            role="radio"
            aria-checked={selected}
            onClick={() => handleChoose(t.id)}
            className={cn(
              'group text-left rounded-sm border p-3 transition-all duration-state-change ease-state-change focus:outline-none focus:ring-2 focus:ring-primary/40',
              selected
                ? 'border-primary bg-primary-container/35'
                : 'border-outline-variant bg-surface-container-lowest hover:border-outline hover:bg-surface-container-low'
            )}
          >
            {/* Mini Ledger Preview Strip */}
            <div
              className="w-full h-9 rounded-sm border p-1.5 flex items-center justify-between mb-2.5"
              style={{
                backgroundColor: t.swatches.surface,
                borderColor: t.mode === 'dark' ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.08)',
              }}
            >
              <div
                className="flex items-center gap-1.5 px-2 py-1 rounded-[4px] border shadow-none"
                style={{
                  backgroundColor: t.swatches.card,
                  borderColor: t.mode === 'dark' ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.06)',
                }}
              >
                <span
                  className="w-2.5 h-2.5 rounded-full shrink-0"
                  style={{ backgroundColor: t.swatches.primary }}
                />
                <span
                  className="w-6 h-1.5 rounded-full opacity-75"
                  style={{ backgroundColor: t.swatches.text }}
                />
              </div>
              <div className="flex items-center gap-1 pr-0.5">
                <span
                  className="w-2.5 h-2.5 rounded-full"
                  style={{ backgroundColor: t.swatches.secondary }}
                />
                <span
                  className="w-2.5 h-2.5 rounded-full"
                  style={{ backgroundColor: t.swatches.primary }}
                />
              </div>
            </div>

            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-semibold text-on-surface truncate">
                    {t.name}
                  </span>
                  <span className="inline-flex items-center text-[10px] font-medium text-on-surface-variant">
                    {t.mode === 'dark' ? (
                      <Moon className="w-2.5 h-2.5" aria-label="Dark theme" />
                    ) : (
                      <Sun className="w-2.5 h-2.5" aria-label="Light theme" />
                    )}
                  </span>
                </div>
                <p className="text-[11px] text-on-surface-variant line-clamp-1 mt-0.5">
                  {t.description}
                </p>
              </div>

              <span
                className={cn(
                  'w-4 h-4 rounded-full flex items-center justify-center shrink-0 mt-0.5 border transition-colors',
                  selected
                    ? 'bg-primary border-primary text-on-primary'
                    : 'border-outline-variant bg-surface-container-low text-transparent'
                )}
              >
                <Check className="w-2.5 h-2.5" />
              </span>
            </div>
          </button>
        );
      })}
    </div>
  );
}

interface ThemeMenuButtonProps {
  persist?: boolean;
  align?: 'start' | 'end' | 'center';
  side?: 'top' | 'bottom' | 'left' | 'right';
  compact?: boolean;
}

/**
 * Compact 1-click theme switcher popover for sidebar, mobile header, or login screen.
 */
export function ThemeMenuButton({
  persist = true,
  align = 'end',
  side = 'top',
  compact = false,
}: ThemeMenuButtonProps) {
  const { theme, activeThemeDef, themes, setTheme } = useTheme();

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        {compact ? (
          <button
            type="button"
            aria-label={`Change theme (current: ${activeThemeDef.name})`}
            title={`Theme: ${activeThemeDef.name}`}
            className="inline-flex items-center gap-1.5 h-9 px-2.5 rounded-sm border border-outline-variant bg-surface-container-lowest hover:bg-surface-container-low text-on-surface text-xs font-medium transition-colors duration-state-change ease-state-change"
          >
            <Palette className="w-3.5 h-3.5 text-primary shrink-0" />
            <span className="hidden sm:inline truncate max-w-[110px]">
              {activeThemeDef.name}
            </span>
          </button>
        ) : (
          <button
            type="button"
            className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-sm border border-outline-variant bg-surface-container-low hover:bg-surface-container text-left transition-colors duration-state-change ease-state-change"
          >
            <span className="inline-flex items-center gap-2 min-w-0">
              <Palette className="w-4 h-4 text-primary shrink-0" />
              <span className="text-xs font-medium text-on-surface truncate">
                {activeThemeDef.name}
              </span>
            </span>
            <span className="inline-flex items-center gap-1 shrink-0" aria-hidden="true">
              <span
                className="w-3 h-3 rounded-full border border-outline-variant"
                style={{ backgroundColor: activeThemeDef.swatches.surface }}
              />
              <span
                className="w-3 h-3 rounded-full"
                style={{ backgroundColor: activeThemeDef.swatches.primary }}
              />
            </span>
          </button>
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align={align}
        side={side}
        className="w-60 bg-surface-container-lowest border-outline-variant"
      >
        <DropdownMenuLabel className="text-xs font-semibold uppercase tracking-[0.06em] text-on-surface-variant">
          Appearance Theme
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        {themes.map((t) => {
          const selected = theme === t.id;
          return (
            <DropdownMenuItem
              key={t.id}
              onClick={() => void setTheme(t.id, { persist })}
              className={cn(
                'cursor-pointer flex items-center justify-between gap-2 py-2',
                selected && 'bg-primary-container/50 text-on-primary-container font-medium'
              )}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <span
                  className="w-5 h-5 rounded-sm border shrink-0 flex items-center justify-center"
                  style={{
                    backgroundColor: t.swatches.surface,
                    borderColor: t.mode === 'dark' ? 'rgba(255,255,255,0.2)' : 'rgba(0,0,0,0.12)',
                  }}
                >
                  <span
                    className="w-2.5 h-2.5 rounded-full"
                    style={{ backgroundColor: t.swatches.primary }}
                  />
                </span>
                <div className="min-w-0">
                  <div className="text-xs font-medium truncate flex items-center gap-1.5">
                    <span>{t.name}</span>
                    {t.mode === 'dark' ? (
                      <Moon className="w-3 h-3 opacity-65 shrink-0" />
                    ) : (
                      <Sun className="w-3 h-3 opacity-65 shrink-0" />
                    )}
                  </div>
                </div>
              </div>
              {selected && <Check className="w-3.5 h-3.5 text-primary shrink-0" />}
            </DropdownMenuItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
