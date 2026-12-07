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
  Wallet,
  Menu,
  X,
  ChevronRight,
  BarChart3,
  UserCog,
  QrCode,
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
import { useState } from 'react';

const navLinks = [
  { href: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { href: '/dashboard/expenses', label: 'Analytics', icon: BarChart3 },
  { href: '/groups', label: 'Groups', icon: Users },
];

interface NavbarProps {
  user: User;
}

export function Navbar({ user }: NavbarProps) {
  const pathname = usePathname();
  const router = useRouter();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);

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
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex flex-col w-64 sticky top-0 h-screen bg-white border-r border-slate-200/80 shrink-0">
        {/* Brand */}
        <div className="h-16 flex items-center px-5 border-b border-slate-200/80">
          <Link href="/dashboard" className="flex items-center gap-2.5 group">
            <div className="w-8 h-8 bg-blue-600 rounded-xl flex items-center justify-center shadow-sm group-hover:bg-blue-700 transition-colors">
              <Wallet className="w-4 h-4 text-white" />
            </div>
            <div className="flex flex-col">
              <span className="font-bold text-slate-900 text-base leading-none tracking-tight">
                Hisaab
              </span>
              <span className="text-[11px] text-slate-400 font-medium mt-0.5">
                Expense Ledger
              </span>
            </div>
          </Link>
        </div>

        {/* Navigation */}
        <nav className="flex-1 p-3.5 space-y-1 overflow-y-auto">
          {navLinks.map(({ href, label, icon: Icon }) => {
            const active =
              href === '/dashboard'
                ? pathname === '/dashboard'
                : pathname === href || pathname.startsWith(href + '/');
            return (
              <Link
                key={href}
                href={href}
                className={cn(
                  'flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm transition-all',
                  active
                    ? 'bg-blue-50 text-blue-700 font-semibold shadow-[inset_0_0_0_1px_rgba(37,99,235,0.12)]'
                    : 'text-slate-600 font-medium hover:bg-slate-50 hover:text-slate-900'
                )}
              >
                <Icon
                  className={cn(
                    'w-4 h-4 shrink-0',
                    active ? 'text-blue-600' : 'text-slate-400'
                  )}
                />
                <span>{label}</span>
                {active && <ChevronRight className="w-3.5 h-3.5 ml-auto text-blue-500" />}
              </Link>
            );
          })}
        </nav>

        {/* Bank QR Quick Prompt / Status */}
        <div className="px-3.5 pb-2">
          <button
            type="button"
            onClick={() => setProfileOpen(true)}
            className={cn(
              'w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl border text-left transition-colors',
              hasBankQr
                ? 'bg-emerald-50/70 border-emerald-200/80 text-emerald-800 hover:bg-emerald-50'
                : 'bg-slate-50 border-slate-200/80 text-slate-700 hover:bg-slate-100/80'
            )}
          >
            <div className="flex items-center gap-2 min-w-0">
              <QrCode
                className={cn(
                  'w-4 h-4 shrink-0',
                  hasBankQr ? 'text-emerald-600' : 'text-slate-400'
                )}
              />
              <span className="text-xs font-medium truncate">
                {hasBankQr ? 'Bank QR active' : 'Add your Bank QR'}
              </span>
            </div>
            <span
              className={cn(
                'w-2 h-2 rounded-full shrink-0',
                hasBankQr ? 'bg-emerald-500' : 'bg-amber-400'
              )}
            />
          </button>
        </div>

        {/* User Account Footer */}
        <div className="p-3.5 border-t border-slate-200/80">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button className="flex items-center gap-3 w-full px-2.5 py-2 rounded-xl hover:bg-slate-50 transition-colors">
                <Avatar className="w-8 h-8 ring-1 ring-slate-200">
                  <AvatarImage src={user.avatar_url ?? undefined} />
                  <AvatarFallback className="bg-blue-100 text-blue-700 text-xs font-semibold">
                    {initials}
                  </AvatarFallback>
                </Avatar>
                <div className="flex-1 text-left min-w-0">
                  <div className="text-sm font-semibold text-slate-900 truncate">
                    {user.name}
                  </div>
                  <div className="text-xs text-slate-500 truncate">{user.email}</div>
                </div>
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-52">
              <DropdownMenuLabel className="font-normal">
                <div className="text-sm font-semibold text-slate-900">{user.name}</div>
                <div className="text-xs text-slate-500 truncate">{user.email}</div>
              </DropdownMenuLabel>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={() => setProfileOpen(true)} className="cursor-pointer">
                <UserCog className="w-4 h-4 mr-2" />
                Update Profile &amp; QR
              </DropdownMenuItem>
              <DropdownMenuItem onClick={handleSignOut} className="text-red-600 cursor-pointer">
                <LogOut className="w-4 h-4 mr-2" />
                Sign out
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </aside>

      {/* Mobile / Tablet Top Header */}
      <header className="lg:hidden sticky top-0 z-40 bg-white/90 backdrop-blur-md border-b border-slate-200/80">
        <div className="flex items-center justify-between h-14 px-3 sm:px-5">
          <Link href="/dashboard" className="flex items-center gap-2 min-w-0">
            <div className="w-8 h-8 bg-blue-600 rounded-xl flex items-center justify-center shrink-0 shadow-sm">
              <Wallet className="w-4 h-4 text-white" />
            </div>
            <span className="font-bold text-slate-900 text-base tracking-tight truncate">
              Hisaab
            </span>
          </Link>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setProfileOpen(true)}
              className="relative rounded-full focus:outline-none focus:ring-2 focus:ring-blue-500"
              aria-label="Update profile"
              title="Update Profile & Bank QR"
            >
              <Avatar className="w-8 h-8 ring-1 ring-slate-200 shrink-0">
                <AvatarImage src={user.avatar_url ?? undefined} />
                <AvatarFallback className="bg-blue-100 text-blue-700 text-xs font-semibold">
                  {initials}
                </AvatarFallback>
              </Avatar>
              <span
                className={cn(
                  'absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full ring-2 ring-white',
                  hasBankQr ? 'bg-emerald-500' : 'bg-amber-400'
                )}
              />
            </button>
            <Button
              variant="ghost"
              size="icon"
              onClick={() => setMobileOpen(!mobileOpen)}
              className="h-9 w-9 shrink-0 rounded-xl"
              aria-label={mobileOpen ? 'Close menu' : 'Open menu'}
            >
              {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </Button>
          </div>
        </div>

        {/* Mobile Nav Drawer */}
        {mobileOpen && (
          <nav className="border-t border-slate-200/80 bg-white px-3 sm:px-5 py-2.5 space-y-1 shadow-lg max-h-[calc(100vh-3.5rem)] overflow-y-auto">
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
                    'flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-colors',
                    active ? 'bg-blue-50 text-blue-700 font-semibold' : 'text-slate-600 hover:bg-slate-50'
                  )}
                >
                  <Icon className={cn('w-4 h-4 shrink-0', active ? 'text-blue-600' : 'text-slate-400')} />
                  <span>{label}</span>
                </Link>
              );
            })}
            <div className="border-t border-slate-100 my-1.5" />
            <button
              type="button"
              onClick={() => {
                setMobileOpen(false);
                setProfileOpen(true);
              }}
              className="flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl text-sm font-medium text-slate-700 w-full hover:bg-slate-50 transition-colors"
            >
              <span className="flex items-center gap-3">
                <UserCog className="w-4 h-4 shrink-0 text-slate-400" />
                <span>Update Profile &amp; QR</span>
              </span>
              <span
                className={cn(
                  'text-[11px] font-semibold px-2 py-0.5 rounded-full',
                  hasBankQr
                    ? 'bg-emerald-50 text-emerald-700'
                    : 'bg-amber-50 text-amber-700'
                )}
              >
                {hasBankQr ? 'QR Ready' : 'No QR'}
              </span>
            </button>
            <button
              type="button"
              onClick={handleSignOut}
              className="flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium text-red-600 w-full hover:bg-red-50 transition-colors"
            >
              <LogOut className="w-4 h-4 shrink-0" />
              <span>Sign out</span>
            </button>
          </nav>
        )}
      </header>

      <ProfileModal user={user} open={profileOpen} onOpenChange={setProfileOpen} />
    </>
  );
}
