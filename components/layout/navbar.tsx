'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import type { User } from '@/lib/types';
import { cn } from '@/lib/utils';
import {
  LayoutDashboard,
  Users,
  LogOut,
  Banknote,
  Menu,
  X,
  ChevronRight,
  BarChart3,
  UserCog,
  QrCode,
  Receipt,
} from 'lucide-react';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { ProfileModal } from '@/components/profile/profile-modal';
import { ThemeMenuButton } from '@/components/theme/theme-selector';
import { useTheme } from '@/components/theme/theme-provider';
import { HisaabAiWidget } from '@/components/ai/hisaab-ai-widget';
import { useEffect, useState } from 'react';

const navLinks = [
  { href: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { href: '/expenses', label: 'Your Expenses', icon: Receipt },
  { href: '/dashboard/expenses', label: 'Analytics', icon: BarChart3 },
  { href: '/groups', label: 'Groups', icon: Users },
];

interface NavbarProps {
  user: User;
}

export function Navbar({ user }: NavbarProps) {
  const pathname = usePathname();
  const router = useRouter();
  const { syncFromUser } = useTheme();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);

  useEffect(() => {
    syncFromUser(user.theme);
  }, [user.theme, syncFromUser]);

  const handleSignOut = async () => {
    const supabase = createClient();
    await supabase.auth.signOut();
    router.push('/login');
  };

  const initials = user.name
    .split(' ')
    .map((n) => n[0])
    .join('')
    .toUpperCase()
    .slice(0, 2);

  const hasBankQr = Boolean(user.bank_qr);

  return (
    <>
      {/* Desktop Persistent Sidebar (240px) */}
      <aside className="hidden lg:flex flex-col justify-between w-60 sticky top-0 h-screen bg-surface-container-lowest border-r border-outline-variant shrink-0">
        <div>
          {/* Brand Header */}
          <div className="px-5 py-5 flex items-center">
            <Link href="/dashboard" className="inline-flex items-center gap-2.5">
              <span className="inline-flex items-center justify-center w-9 h-9 rounded-sm bg-primary text-on-primary">
                <Banknote className="w-4 h-4" />
              </span>
              <span className="font-headline text-[20px] font-semibold tracking-[-0.2px] text-on-surface">
                Hisaab
              </span>
            </Link>
          </div>

          {/* Primary Navigation */}
          <nav aria-label="Primary navigation" className="flex flex-col gap-1 px-3 py-2">
            {navLinks.map(({ href, label, icon: Icon }) => {
              const active =
                href === '/dashboard'
                  ? pathname === '/dashboard'
                  : pathname === href || pathname.startsWith(href + '/');
              return (
                <Link
                  key={href}
                  href={href}
                  aria-current={active ? 'page' : undefined}
                  className={cn(
                    'flex items-center justify-between px-3 py-2.5 rounded-sm text-sm font-medium transition-colors duration-state-change ease-state-change',
                    active
                      ? 'bg-primary-container text-on-primary-container'
                      : 'text-on-surface-variant hover:bg-surface-container-low hover:text-on-surface'
                  )}
                >
                  <span className="inline-flex items-center gap-3">
                    <Icon className="w-4 h-4 shrink-0" />
                    <span>{label}</span>
                  </span>
                  {active && <ChevronRight className="w-3.5 h-3.5 shrink-0" />}
                </Link>
              );
            })}
          </nav>
        </div>

        {/* Bottom Theme, QR Status & User Profile Footer */}
        <div>
          <div className="px-3 pb-3 space-y-2">
            <ThemeMenuButton align="start" side="top" />
            <button
              type="button"
              onClick={() => setProfileOpen(true)}
              className={cn(
                'w-full flex items-center justify-between gap-2 px-3 py-2 rounded-sm border text-left transition-colors duration-state-change ease-state-change',
                hasBankQr
                  ? 'bg-secondary-container/70 border-outline-variant text-on-secondary-container hover:bg-secondary-container'
                  : 'bg-surface-container-low border-outline-variant text-on-surface-variant hover:bg-surface-container'
              )}
            >
              <span className="inline-flex items-center gap-2 min-w-0">
                <QrCode className="w-4 h-4 shrink-0" />
                <span className="text-xs font-medium truncate">
                  {hasBankQr ? 'Bank QR active' : 'Add Bank QR'}
                </span>
              </span>
              <span
                className={cn(
                  'w-2 h-2 rounded-full shrink-0',
                  hasBankQr ? 'bg-secondary' : 'bg-warning'
                )}
              />
            </button>
          </div>

          <div className="px-3 py-3 border-t border-outline-variant">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button className="flex items-center gap-3 w-full px-2 py-1.5 rounded-sm hover:bg-surface-container-low transition-colors duration-state-change ease-state-change">
                  <Avatar className="w-9 h-9 shrink-0">
                    <AvatarImage src={user.avatar_url ?? undefined} />
                    <AvatarFallback className="bg-inverse-surface text-inverse-on-surface text-xs font-medium">
                      {initials}
                    </AvatarFallback>
                  </Avatar>
                  <div className="flex-1 text-left min-w-0">
                    <div className="text-sm font-medium text-on-surface truncate">
                      {user.name}
                    </div>
                    <div className="text-xs text-on-surface-variant truncate">
                      {user.email}
                    </div>
                  </div>
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-52 bg-surface-container-lowest border-outline-variant">
                <DropdownMenuLabel className="font-normal">
                  <div className="text-sm font-semibold text-on-surface">{user.name}</div>
                  <div className="text-xs text-on-surface-variant truncate">{user.email}</div>
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={() => setProfileOpen(true)} className="cursor-pointer">
                  <UserCog className="w-4 h-4 mr-2" />
                  Profile &amp; Preferences
                </DropdownMenuItem>
                <DropdownMenuItem onClick={handleSignOut} className="text-error cursor-pointer">
                  <LogOut className="w-4 h-4 mr-2" />
                  Sign out
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
      </aside>

      {/* Mobile / Tablet Header */}
      <header className="lg:hidden sticky top-0 z-40 bg-surface-container-lowest/95 backdrop-blur-sm border-b border-outline-variant">
        <div className="flex items-center justify-between h-14 px-4 sm:px-5">
          <Link href="/dashboard" className="inline-flex items-center gap-2.5 min-w-0">
            <span className="inline-flex items-center justify-center w-8 h-8 rounded-sm bg-primary text-on-primary shrink-0">
              <Banknote className="w-4 h-4" />
            </span>
            <span className="font-headline text-[18px] font-semibold tracking-[-0.2px] text-on-surface truncate">
              Hisaab
            </span>
          </Link>

          <div className="flex items-center gap-2">
            <ThemeMenuButton compact align="end" side="bottom" />
            <button
              type="button"
              onClick={() => setProfileOpen(true)}
              className="relative rounded-full focus:outline-none focus:ring-2 focus:ring-primary"
              aria-label="Update profile"
              title="Update Profile & Bank QR"
            >
              <Avatar className="w-8 h-8 shrink-0">
                <AvatarImage src={user.avatar_url ?? undefined} />
                <AvatarFallback className="bg-inverse-surface text-inverse-on-surface text-xs font-medium">
                  {initials}
                </AvatarFallback>
              </Avatar>
              <span
                className={cn(
                  'absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full ring-2 ring-surface-container-lowest',
                  hasBankQr ? 'bg-secondary' : 'bg-warning'
                )}
              />
            </button>
            <Button
              variant="outline"
              size="icon"
              onClick={() => setMobileOpen(!mobileOpen)}
              className="h-9 w-9 shrink-0 rounded-sm border-outline-variant text-on-surface bg-surface-container-lowest hover:bg-surface-container-low"
              aria-label={mobileOpen ? 'Close navigation' : 'Toggle navigation'}
            >
              {mobileOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
            </Button>
          </div>
        </div>

        {/* Mobile Nav Drawer */}
        {mobileOpen && (
          <nav className="border-t border-outline-variant bg-surface-container-lowest px-3 sm:px-5 py-2.5 space-y-1 max-h-[calc(100vh-3.5rem)] overflow-y-auto">
            {navLinks.map(({ href, label, icon: Icon }) => {
              const active =
                href === '/dashboard'
                  ? pathname === '/dashboard'
                  : pathname === href || pathname.startsWith(href + '/');
              return (
                <Link
                  key={href}
                  href={href}
                  onClick={() => setMobileOpen(false)}
                  className={cn(
                    'flex items-center justify-between px-3 py-2.5 rounded-sm text-sm font-medium transition-colors duration-state-change ease-state-change',
                    active
                      ? 'bg-primary-container text-on-primary-container'
                      : 'text-on-surface-variant hover:bg-surface-container-low hover:text-on-surface'
                  )}
                >
                  <span className="inline-flex items-center gap-3">
                    <Icon className="w-4 h-4 shrink-0" />
                    <span>{label}</span>
                  </span>
                  {active && <ChevronRight className="w-3.5 h-3.5" />}
                </Link>
              );
            })}
            <div className="border-t border-outline-variant my-1.5" />
            <div className="px-1 py-1">
              <ThemeMenuButton align="start" side="bottom" />
            </div>
            <button
              type="button"
              onClick={() => {
                setMobileOpen(false);
                setProfileOpen(true);
              }}
              className="flex items-center justify-between gap-3 px-3 py-2.5 rounded-sm text-sm font-medium text-on-surface hover:bg-surface-container-low w-full transition-colors duration-state-change ease-state-change"
            >
              <span className="inline-flex items-center gap-3">
                <UserCog className="w-4 h-4 shrink-0 text-on-surface-variant" />
                <span>Profile &amp; Preferences</span>
              </span>
              <span
                className={cn(
                  'text-[11px] font-medium px-2 py-0.5 rounded-full',
                  hasBankQr
                    ? 'bg-secondary-container text-on-secondary-container'
                    : 'bg-warning-container text-on-warning-container'
                )}
              >
                {hasBankQr ? 'QR Ready' : 'No QR'}
              </span>
            </button>
            <button
              type="button"
              onClick={handleSignOut}
              className="flex items-center gap-3 px-3 py-2.5 rounded-sm text-sm font-medium text-error w-full hover:bg-error-container/50 transition-colors duration-state-change ease-state-change"
            >
              <LogOut className="w-4 h-4 shrink-0" />
              <span>Sign out</span>
            </button>
          </nav>
        )}
      </header>

      <ProfileModal user={user} open={profileOpen} onOpenChange={setProfileOpen} />
      <HisaabAiWidget userName={user.name} />
    </>
  );
}
