'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { format, isToday, isYesterday, parseISO } from 'date-fns';
import type { UserMonthlyExpense } from '@/lib/types';
import { formatCurrency, getSplitRemainingAmount } from '@/lib/services/balances';
import { getUserMonthlyExpenses, markSplitAsPaid } from '@/lib/services/expenses';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent } from '@/components/ui/card';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Calendar,
  ChevronLeft,
  ChevronRight,
  Download,
  Loader2,
  QrCode,
  Receipt,
  Search,
  TrendingDown,
  TrendingUp,
  Wallet,
  CreditCard,
  X,
  AlertCircle,
  Check,
  FolderKanban,
} from 'lucide-react';
import { toast } from 'sonner';

interface Props {
  initialExpenses: UserMonthlyExpense[];
  initialYear: number;
  initialMonth: number;
  availableYearMonths: string[];
  currentUserId: string;
}

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

function formatDayHeading(dateStr: string): string {
  const parsed = parseISO(dateStr);
  if (isToday(parsed)) return `Today · ${format(parsed, 'MMM d, yyyy')}`;
  if (isYesterday(parsed)) return `Yesterday · ${format(parsed, 'MMM d, yyyy')}`;
  return format(parsed, 'EEE · MMM d, yyyy');
}

export function UserExpensesClient({
  initialExpenses,
  initialYear,
  initialMonth,
  availableYearMonths,
  currentUserId,
}: Props) {
  const router = useRouter();
  const today = new Date();
  const nowYear = today.getFullYear();
  const nowMonth = today.getMonth() + 1;

  const [selectedYear, setSelectedYear] = useState(initialYear);
  const [selectedMonth, setSelectedMonth] = useState(initialMonth);
  const [expenses, setExpenses] = useState<UserMonthlyExpense[]>(initialExpenses);
  const [loadingMonth, setLoadingMonth] = useState(false);

  // Client-side filters for the loaded month
  const [searchQuery, setSearchQuery] = useState('');
  const [groupFilter, setGroupFilter] = useState<string>('all');
  const [roleFilter, setRoleFilter] = useState<'all' | 'paid_by_me' | 'my_share'>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'paid' | 'approved'>('all');
  const [sortBy, setSortBy] = useState<'newest' | 'oldest' | 'highest_share' | 'highest_total'>('newest');
  const [visibleLimit, setVisibleLimit] = useState(25);

  // Action states
  const [payingSplitId, setPayingSplitId] = useState<string | null>(null);
  const [qrDialogData, setQrDialogData] = useState<{
    payerName: string;
    bankQr: string | null | undefined;
    expenseTitle: string;
    amount?: number;
  } | null>(null);

  // Available years derived from history + current year
  const availableYears = useMemo(() => {
    const years = new Set<number>([nowYear, selectedYear]);
    availableYearMonths.forEach((ym) => {
      const y = Number(ym.slice(0, 4));
      if (!Number.isNaN(y)) years.add(y);
    });
    return Array.from(years).sort((a, b) => b - a);
  }, [availableYearMonths, nowYear, selectedYear]);

  const activeMonthsSet = useMemo(() => new Set(availableYearMonths), [availableYearMonths]);

  const loadMonth = async (year: number, month: number) => {
    setSelectedYear(year);
    setSelectedMonth(month);
    setVisibleLimit(25);
    setLoadingMonth(true);
    try {
      const data = await getUserMonthlyExpenses(year, month, currentUserId);
      setExpenses(data);
    } catch {
      toast.error('Failed to load expenses for selected month');
    } finally {
      setLoadingMonth(false);
    }
  };

  const handlePrevMonth = () => {
    if (selectedMonth === 1) {
      loadMonth(selectedYear - 1, 12);
    } else {
      loadMonth(selectedYear, selectedMonth - 1);
    }
  };

  const handleNextMonth = () => {
    if (selectedMonth === 12) {
      loadMonth(selectedYear + 1, 1);
    } else {
      loadMonth(selectedYear, selectedMonth + 1);
    }
  };

  // Distinct groups in this month's expenses
  const monthGroups = useMemo(() => {
    const map = new Map<string, string>();
    expenses.forEach((e) => {
      if (e.group) map.set(e.group.id, e.group.name);
    });
    return Array.from(map.entries()).map(([id, name]) => ({ id, name }));
  }, [expenses]);

  // Summary metrics for the whole selected month
  const summary = useMemo(() => {
    let myTotalShare = 0;
    let totalPaidUpfront = 0;
    let pendingToPay = 0;
    let owedToMe = 0;

    for (const exp of expenses) {
      const iAmPayer = exp.paid_by === currentUserId;
      const mySplit = exp.splits.find((s) => s.user_id === currentUserId);

      if (mySplit) {
        myTotalShare += Number(mySplit.amount_owed);
      }

      if (iAmPayer) {
        totalPaidUpfront += Number(exp.total_amount);
        for (const s of exp.splits) {
          if (s.user_id !== currentUserId && s.status !== 'approved') {
            owedToMe += getSplitRemainingAmount(s);
          }
        }
      } else if (mySplit && mySplit.status === 'pending') {
        pendingToPay += getSplitRemainingAmount(mySplit);
      }
    }

    return { myTotalShare, totalPaidUpfront, pendingToPay, owedToMe };
  }, [expenses, currentUserId]);

  // Group-wise personal share breakdown for the month
  const groupShareBreakdown = useMemo(() => {
    const map = new Map<string, { id: string; name: string; share: number; count: number }>();
    for (const exp of expenses) {
      const mySplit = exp.splits.find((s) => s.user_id === currentUserId);
      const share = mySplit ? Number(mySplit.amount_owed) : 0;
      const gId = exp.group?.id ?? exp.group_id;
      const gName = exp.group?.name ?? 'Group';
      const existing = map.get(gId) ?? { id: gId, name: gName, share: 0, count: 0 };
      existing.share += share;
      existing.count += 1;
      map.set(gId, existing);
    }
    return Array.from(map.values()).sort((a, b) => b.share - a.share);
  }, [expenses, currentUserId]);

  // Filtered & sorted expenses
  const filteredExpenses = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();

    const filtered = expenses.filter((exp) => {
      if (groupFilter !== 'all' && exp.group_id !== groupFilter) return false;

      const iAmPayer = exp.paid_by === currentUserId;
      const mySplit = exp.splits.find((s) => s.user_id === currentUserId);

      if (roleFilter === 'paid_by_me' && !iAmPayer) return false;
      if (roleFilter === 'my_share' && iAmPayer) return false;

      if (statusFilter !== 'all') {
        if (iAmPayer) {
          const othersUnsettled = exp.splits.some(
            (s) => s.user_id !== currentUserId && s.status !== 'approved'
          );
          if (statusFilter === 'approved' && othersUnsettled) return false;
          if (statusFilter === 'pending' && !exp.splits.some((s) => s.user_id !== currentUserId && s.status === 'pending')) return false;
          if (statusFilter === 'paid' && !exp.splits.some((s) => s.user_id !== currentUserId && s.status === 'paid')) return false;
        } else {
          if (!mySplit || mySplit.status !== statusFilter) return false;
        }
      }

      if (q) {
        const titleMatch = exp.title.toLowerCase().includes(q);
        const groupMatch = exp.group?.name?.toLowerCase().includes(q);
        const payerMatch = exp.payer?.name?.toLowerCase().includes(q);
        if (!titleMatch && !groupMatch && !payerMatch) return false;
      }

      return true;
    });

    return [...filtered].sort((a, b) => {
      if (sortBy === 'oldest') {
        return a.date.localeCompare(b.date) || a.created_at.localeCompare(b.created_at);
      }
      if (sortBy === 'highest_share') {
        const aShare = Number(a.splits.find((s) => s.user_id === currentUserId)?.amount_owed ?? 0);
        const bShare = Number(b.splits.find((s) => s.user_id === currentUserId)?.amount_owed ?? 0);
        return bShare - aShare;
      }
      if (sortBy === 'highest_total') {
        return Number(b.total_amount) - Number(a.total_amount);
      }
      return b.date.localeCompare(a.date) || b.created_at.localeCompare(a.created_at);
    });
  }, [expenses, searchQuery, groupFilter, roleFilter, statusFilter, sortBy, currentUserId]);

  const visibleExpenses = filteredExpenses.slice(0, visibleLimit);

  // Group visible expenses by date when sorted chronologically
  const groupedByDate = useMemo(() => {
    const groups: { date: string; items: UserMonthlyExpense[]; dailyMyShare: number }[] = [];
    const map = new Map<string, { date: string; items: UserMonthlyExpense[]; dailyMyShare: number }>();

    for (const exp of visibleExpenses) {
      const key = sortBy === 'newest' || sortBy === 'oldest' ? exp.date : 'all';
      let bucket = map.get(key);
      if (!bucket) {
        bucket = { date: key, items: [], dailyMyShare: 0 };
        map.set(key, bucket);
        groups.push(bucket);
      }
      bucket.items.push(exp);
      const myShare = Number(
        exp.splits.find((s) => s.user_id === currentUserId)?.amount_owed ?? 0
      );
      bucket.dailyMyShare += myShare;
    }

    return groups;
  }, [visibleExpenses, sortBy, currentUserId]);

  const hasActiveFilters =
    searchQuery.trim() !== '' ||
    groupFilter !== 'all' ||
    roleFilter !== 'all' ||
    statusFilter !== 'all';

  const isCurrentMonth = selectedYear === nowYear && selectedMonth === nowMonth;

  const handleMarkPaid = async (splitId: string, expenseId: string) => {
    setPayingSplitId(splitId);
    const res = await markSplitAsPaid(splitId, expenseId);
    if (!res.success) {
      toast.error(res.message || 'Failed to mark as paid');
      setPayingSplitId(null);
      return;
    }
    toast.success('Marked as paid! Waiting for payer approval.');
    // Update local state immediately so UI reflects the change smoothly
    setExpenses((prev) =>
      prev.map((exp) =>
        exp.id === expenseId
          ? {
              ...exp,
              splits: exp.splits.map((s) =>
                s.id === splitId
                  ? { ...s, status: 'paid', paid_at: new Date().toISOString() }
                  : s
              ),
            }
          : exp
      )
    );
    router.refresh();
    setPayingSplitId(null);
  };

  const handleExportCsv = () => {
    if (filteredExpenses.length === 0) {
      toast.error('No expenses to export for this filter');
      return;
    }
    const headers = [
      'Date',
      'Title',
      'Group',
      'Paid By',
      'Total Amount (INR)',
      'Your Share (INR)',
      'Status',
    ];
    const rows = filteredExpenses.map((exp) => {
      const mySplit = exp.splits.find((s) => s.user_id === currentUserId);
      const iAmPayer = exp.paid_by === currentUserId;
      const myShare = mySplit ? Number(mySplit.amount_owed).toFixed(2) : '0.00';
      const statusLabel = iAmPayer
        ? 'Paid by you'
        : mySplit?.status === 'approved'
          ? 'Settled'
          : mySplit?.status === 'paid'
            ? 'Awaiting approval'
            : 'Pending';
      return [
        exp.date,
        `"${exp.title.replace(/"/g, '""')}"`,
        `"${(exp.group?.name ?? '').replace(/"/g, '""')}"`,
        `"${(iAmPayer ? 'You' : exp.payer.name).replace(/"/g, '""')}"`,
        Number(exp.total_amount).toFixed(2),
        myShare,
        statusLabel,
      ].join(',');
    });
    const csvContent = [headers.join(','), ...rows].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `hisaab-expenses-${selectedYear}-${String(selectedMonth).padStart(2, '0')}.csv`;
    link.click();
    URL.revokeObjectURL(url);
    toast.success('Exported monthly expenses CSV');
  };

  return (
    <div className="max-w-5xl mx-auto px-5 py-6 lg:px-8 lg:py-8 space-y-6 w-full">
      {/* Page Header & Month Selector */}
      <header className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <h1 className="font-headline text-[26px] font-semibold leading-[32px] tracking-[-0.4px] text-on-surface">
            Your Expenses
          </h1>
          <p className="text-sm text-on-surface-variant mt-0.5">
            Track your monthly personal spending, repayments, and settlements
          </p>
        </div>

        {/* Month Switcher + Export */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center bg-surface-container-lowest border border-outline-variant rounded-sm p-0.5">
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={handlePrevMonth}
              disabled={loadingMonth}
              className="h-8 w-8 rounded-sm text-on-surface-variant hover:text-on-surface hover:bg-surface-container-low"
              aria-label="Previous month"
            >
              <ChevronLeft className="w-4 h-4" />
            </Button>

            <Select
              value={String(selectedMonth)}
              onValueChange={(val) => loadMonth(selectedYear, Number(val))}
              disabled={loadingMonth}
            >
              <SelectTrigger className="h-8 border-0 bg-transparent shadow-none text-sm font-medium text-on-surface w-[132px] focus:ring-0">
                <SelectValue />
              </SelectTrigger>
              <SelectContent className="bg-surface-container-lowest border-outline-variant">
                {MONTH_NAMES.map((name, idx) => {
                  const m = idx + 1;
                  const ym = `${selectedYear}-${String(m).padStart(2, '0')}`;
                  const hasData = activeMonthsSet.has(ym);
                  return (
                    <SelectItem key={m} value={String(m)}>
                      <span className="flex items-center gap-2">
                        <span>{name}</span>
                        {hasData && (
                          <span className="w-1.5 h-1.5 rounded-full bg-primary inline-block" />
                        )}
                      </span>
                    </SelectItem>
                  );
                })}
              </SelectContent>
            </Select>

            <Select
              value={String(selectedYear)}
              onValueChange={(val) => loadMonth(Number(val), selectedMonth)}
              disabled={loadingMonth}
            >
              <SelectTrigger className="h-8 border-0 bg-transparent shadow-none font-mono text-sm font-medium text-on-surface w-[84px] focus:ring-0">
                <SelectValue />
              </SelectTrigger>
              <SelectContent className="bg-surface-container-lowest border-outline-variant">
                {availableYears.map((y) => (
                  <SelectItem key={y} value={String(y)} className="font-mono">
                    {y}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={handleNextMonth}
              disabled={loadingMonth}
              className="h-8 w-8 rounded-sm text-on-surface-variant hover:text-on-surface hover:bg-surface-container-low"
              aria-label="Next month"
            >
              <ChevronRight className="w-4 h-4" />
            </Button>
          </div>

          {!isCurrentMonth && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => loadMonth(nowYear, nowMonth)}
              disabled={loadingMonth}
              className="h-9 rounded-sm border-outline-variant bg-surface-container-lowest text-xs text-on-surface hover:bg-surface-container-low"
            >
              This Month
            </Button>
          )}

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleExportCsv}
            disabled={loadingMonth || filteredExpenses.length === 0}
            className="h-9 rounded-sm border-outline-variant bg-surface-container-lowest text-xs text-on-surface hover:bg-surface-container-low gap-1.5"
          >
            <Download className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Export CSV</span>
          </Button>
        </div>
      </header>

      {/* Quick Jump Pills for Active Months */}
      {availableYearMonths.length > 1 && (
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          <span className="text-xs text-on-surface-variant shrink-0 mr-1">Active months:</span>
          {availableYearMonths.slice(0, 8).map((ym) => {
            const [yStr, mStr] = ym.split('-');
            const y = Number(yStr);
            const m = Number(mStr);
            const active = y === selectedYear && m === selectedMonth;
            return (
              <button
                key={ym}
                type="button"
                onClick={() => loadMonth(y, m)}
                disabled={loadingMonth}
                className={cn(
                  'px-2.5 py-1 rounded-full text-xs font-medium shrink-0 transition-colors duration-state-change ease-state-change border',
                  active
                    ? 'bg-primary text-on-primary border-primary'
                    : 'bg-surface-container-lowest text-on-surface-variant border-outline-variant hover:bg-surface-container-low hover:text-on-surface'
                )}
              >
                {format(new Date(y, m - 1, 1), 'MMM yyyy')}
              </button>
            );
          })}
        </div>
      )}

      {/* 4-Column Monthly Personal Summary */}
      <section aria-label="Monthly expense summary" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <article className="bg-surface-container-lowest border border-outline-variant rounded p-4 flex flex-col justify-between gap-2">
          <div className="flex items-center justify-between">
            <span className="text-[13px] text-on-surface-variant">Your Share</span>
            <span className="w-7 h-7 rounded-sm bg-primary-container text-on-primary-container flex items-center justify-center">
              <Wallet className="w-3.5 h-3.5" />
            </span>
          </div>
          <div>
            <p className="font-mono text-2xl font-semibold text-on-surface tabular-nums">
              {formatCurrency(summary.myTotalShare)}
            </p>
            <p className="text-xs text-on-surface-variant mt-0.5 font-mono">
              {expenses.length} expense{expenses.length !== 1 ? 's' : ''}
            </p>
          </div>
        </article>

        <article className="bg-surface-container-lowest border border-outline-variant rounded p-4 flex flex-col justify-between gap-2">
          <div className="flex items-center justify-between">
            <span className="text-[13px] text-on-surface-variant">You Paid Upfront</span>
            <span className="w-7 h-7 rounded-sm bg-tertiary-container text-on-tertiary-container flex items-center justify-center">
              <CreditCard className="w-3.5 h-3.5" />
            </span>
          </div>
          <div>
            <p className="font-mono text-2xl font-semibold text-on-surface tabular-nums">
              {formatCurrency(summary.totalPaidUpfront)}
            </p>
            <p className="text-xs text-on-surface-variant mt-0.5">
              total bills you covered
            </p>
          </div>
        </article>

        <article className="bg-surface-container-lowest border border-outline-variant rounded p-4 flex flex-col justify-between gap-2">
          <div className="flex items-center justify-between">
            <span className="text-[13px] text-on-surface-variant">Pending to Pay</span>
            <span className="w-7 h-7 rounded-sm bg-error-container text-on-error-container flex items-center justify-center">
              <TrendingDown className="w-3.5 h-3.5" />
            </span>
          </div>
          <div>
            <p className="font-mono text-2xl font-semibold text-error tabular-nums">
              {formatCurrency(summary.pendingToPay)}
            </p>
            <p className="text-xs text-on-surface-variant mt-0.5">
              unpaid splits this month
            </p>
          </div>
        </article>

        <article className="bg-surface-container-lowest border border-outline-variant rounded p-4 flex flex-col justify-between gap-2">
          <div className="flex items-center justify-between">
            <span className="text-[13px] text-on-surface-variant">Owed to You</span>
            <span className="w-7 h-7 rounded-sm bg-secondary-container text-on-secondary-container flex items-center justify-center">
              <TrendingUp className="w-3.5 h-3.5" />
            </span>
          </div>
          <div>
            <p className="font-mono text-2xl font-semibold text-secondary tabular-nums">
              {formatCurrency(summary.owedToMe)}
            </p>
            <p className="text-xs text-on-surface-variant mt-0.5">
              to collect this month
            </p>
          </div>
        </article>
      </section>

      {/* Group Share Breakdown Strip */}
      {groupShareBreakdown.length > 0 && summary.myTotalShare > 0 && (
        <section className="bg-surface-container-lowest border border-outline-variant rounded p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-on-surface flex items-center gap-2">
              <FolderKanban className="w-4 h-4 text-primary" />
              Spend by Group ({MONTH_NAMES[selectedMonth - 1]} {selectedYear})
            </h2>
            {groupFilter !== 'all' && (
              <button
                type="button"
                onClick={() => setGroupFilter('all')}
                className="text-xs font-medium text-primary hover:underline"
              >
                Show all groups
              </button>
            )}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {groupShareBreakdown.map((g) => {
              const pct = summary.myTotalShare > 0
                ? Math.round((g.share / summary.myTotalShare) * 100)
                : 0;
              const isSelected = groupFilter === g.id;
              return (
                <button
                  key={g.id}
                  type="button"
                  onClick={() => setGroupFilter(isSelected ? 'all' : g.id)}
                  className={cn(
                    'text-left p-3 rounded-sm border transition-colors duration-state-change ease-state-change',
                    isSelected
                      ? 'bg-primary-container border-primary'
                      : 'bg-surface-container-low border-outline-variant hover:border-outline'
                  )}
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-on-surface truncate">{g.name}</span>
                    <span className="font-mono font-semibold text-on-surface tabular-nums shrink-0">
                      {formatCurrency(g.share)}
                    </span>
                  </div>
                  <div className="mt-2 h-1.5 w-full rounded-full bg-surface-container-highest overflow-hidden">
                    <div
                      className="h-full bg-primary rounded-full transition-all"
                      style={{ width: `${Math.min(100, Math.max(4, pct))}%` }}
                    />
                  </div>
                  <div className="mt-1.5 flex items-center justify-between text-[11px] text-on-surface-variant font-mono">
                    <span>{g.count} item{g.count !== 1 ? 's' : ''}</span>
                    <span>{pct}% of share</span>
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* Search, Filter & Sort Toolbar */}
      <div className="bg-surface-container-lowest border border-outline-variant rounded p-3 flex flex-col lg:flex-row gap-2.5 lg:items-center">
        <div className="relative flex-1 min-w-0">
          <Search className="w-4 h-4 text-on-surface-variant absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <Input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search by title, group, or payer..."
            className="pl-9 h-9 text-sm rounded-sm bg-surface-container-low border-outline-variant text-on-surface placeholder:text-on-surface-variant"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Select value={groupFilter} onValueChange={setGroupFilter}>
            <SelectTrigger className="h-9 text-xs sm:text-sm rounded-sm bg-surface-container-low border-outline-variant w-[145px]">
              <SelectValue placeholder="All groups" />
            </SelectTrigger>
            <SelectContent className="bg-surface-container-lowest border-outline-variant">
              <SelectItem value="all">All groups</SelectItem>
              {monthGroups.map((g) => (
                <SelectItem key={g.id} value={g.id}>
                  {g.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select value={roleFilter} onValueChange={(v) => setRoleFilter(v as any)}>
            <SelectTrigger className="h-9 text-xs sm:text-sm rounded-sm bg-surface-container-low border-outline-variant w-[145px]">
              <SelectValue placeholder="Role" />
            </SelectTrigger>
            <SelectContent className="bg-surface-container-lowest border-outline-variant">
              <SelectItem value="all">All expenses</SelectItem>
              <SelectItem value="paid_by_me">Paid by me</SelectItem>
              <SelectItem value="my_share">Paid by others</SelectItem>
            </SelectContent>
          </Select>

          <Select value={statusFilter} onValueChange={(v) => setStatusFilter(v as any)}>
            <SelectTrigger className="h-9 text-xs sm:text-sm rounded-sm bg-surface-container-low border-outline-variant w-[145px]">
              <SelectValue placeholder="Status" />
            </SelectTrigger>
            <SelectContent className="bg-surface-container-lowest border-outline-variant">
              <SelectItem value="all">All statuses</SelectItem>
              <SelectItem value="pending">Pending</SelectItem>
              <SelectItem value="paid">Awaiting approval</SelectItem>
              <SelectItem value="approved">Settled</SelectItem>
            </SelectContent>
          </Select>

          <Select value={sortBy} onValueChange={(v) => setSortBy(v as any)}>
            <SelectTrigger className="h-9 text-xs sm:text-sm rounded-sm bg-surface-container-low border-outline-variant w-[145px]">
              <SelectValue placeholder="Sort by" />
            </SelectTrigger>
            <SelectContent className="bg-surface-container-lowest border-outline-variant">
              <SelectItem value="newest">Newest first</SelectItem>
              <SelectItem value="oldest">Oldest first</SelectItem>
              <SelectItem value="highest_share">Highest my share</SelectItem>
              <SelectItem value="highest_total">Highest total bill</SelectItem>
            </SelectContent>
          </Select>

          {hasActiveFilters && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                setSearchQuery('');
                setGroupFilter('all');
                setRoleFilter('all');
                setStatusFilter('all');
              }}
              className="h-9 px-2.5 text-xs text-on-surface-variant hover:text-on-surface"
            >
              <X className="w-3.5 h-3.5 mr-1" />
              Reset
            </Button>
          )}
        </div>
      </div>

      {/* Monthly Expenses Ledger */}
      {loadingMonth ? (
        <div className="flex items-center justify-center py-16 text-on-surface-variant gap-2 text-sm">
          <Loader2 className="w-4 h-4 animate-spin text-primary" />
          Loading {MONTH_NAMES[selectedMonth - 1]} {selectedYear} expenses...
        </div>
      ) : filteredExpenses.length === 0 ? (
        <Card className="border border-dashed border-outline-variant bg-surface-container-lowest shadow-none rounded">
          <CardContent className="p-10 text-center">
            <Calendar className="w-9 h-9 text-on-surface-variant/50 mx-auto mb-3" />
            <p className="text-on-surface font-semibold text-base mb-1">
              {hasActiveFilters
                ? 'No expenses match your filters'
                : `No expenses in ${MONTH_NAMES[selectedMonth - 1]} ${selectedYear}`}
            </p>
            <p className="text-on-surface-variant text-xs sm:text-sm max-w-md mx-auto mb-4">
              {hasActiveFilters
                ? 'Try clearing your search or switching filters to see more expenses.'
                : 'Switch to another month above or add an expense inside one of your groups.'}
            </p>
            {hasActiveFilters && (
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setSearchQuery('');
                  setGroupFilter('all');
                  setRoleFilter('all');
                  setStatusFilter('all');
                }}
                className="rounded-sm border-outline-variant text-sm"
              >
                Clear Filters
              </Button>
            )}
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-5">
          {groupedByDate.map((bucket) => (
            <section key={bucket.date} className="space-y-2">
              {bucket.date !== 'all' && (
                <div className="flex items-center justify-between px-1 text-xs">
                  <span className="font-semibold text-on-surface-variant">
                    {formatDayHeading(bucket.date)}
                  </span>
                  <span className="font-mono text-on-surface-variant tabular-nums">
                    Your share: <strong className="text-on-surface">{formatCurrency(bucket.dailyMyShare)}</strong>
                  </span>
                </div>
              )}

              <div className="bg-surface-container-lowest border border-outline-variant rounded divide-y divide-outline-variant">
                {bucket.items.map((exp) => {
                  const iAmPayer = exp.paid_by === currentUserId;
                  const mySplit = exp.splits.find((s) => s.user_id === currentUserId);
                  const myShare = mySplit ? Number(mySplit.amount_owed) : 0;

                  return (
                    <div
                      key={exp.id}
                      className="p-4 hover:bg-surface-container-low transition-colors duration-state-change ease-state-change flex flex-col gap-3"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <Link
                          href={`/expenses/${exp.id}`}
                          prefetch={false}
                          className="flex items-start gap-3.5 min-w-0 flex-1 group"
                        >
                          <span className="w-9 h-9 rounded-sm bg-surface-container text-on-surface-variant flex items-center justify-center shrink-0 mt-0.5">
                            <Receipt className="w-4 h-4" />
                          </span>
                          <div className="min-w-0 flex-1">
                            <p className="text-[15px] font-semibold text-on-surface group-hover:text-primary transition-colors truncate">
                              {exp.title}
                            </p>
                            <div className="text-[13px] text-on-surface-variant mt-0.5 flex items-center gap-1.5 flex-wrap">
                              <span className="font-medium text-on-surface/80">{exp.group?.name}</span>
                              <span aria-hidden="true">·</span>
                              <span>
                                {iAmPayer
                                  ? 'Paid by you'
                                  : `Paid by ${exp.payer.name.split(' ')[0]}`}
                              </span>
                              {bucket.date === 'all' && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="font-mono text-xs">
                                    {format(parseISO(exp.date), 'MMM d')}
                                  </span>
                                </>
                              )}
                            </div>
                          </div>
                        </Link>

                        <div className="flex flex-col items-end gap-1 shrink-0 text-right">
                          <div className="font-mono text-[15px] font-semibold text-on-surface tabular-nums">
                            {mySplit ? formatCurrency(myShare) : formatCurrency(exp.total_amount)}
                          </div>
                          <div className="font-mono text-[11px] text-on-surface-variant tabular-nums">
                            {mySplit ? `of ${formatCurrency(exp.total_amount)} total` : 'Total bill'}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-2 pl-12 flex-wrap">
                        <div className="flex items-center gap-2">
                          {iAmPayer ? (
                            <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-secondary-container text-on-secondary-container">
                              You paid
                            </span>
                          ) : mySplit ? (
                            <span
                              className={cn(
                                'inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium',
                                mySplit.status === 'approved'
                                  ? 'bg-secondary-container text-on-secondary-container'
                                  : mySplit.status === 'paid'
                                    ? 'bg-warning-container text-on-warning-container'
                                    : 'bg-error-container text-on-error-container'
                              )}
                            >
                              {mySplit.status === 'approved'
                                ? 'Settled'
                                : mySplit.status === 'paid'
                                  ? 'Awaiting approval'
                                  : 'Pending'}
                            </span>
                          ) : null}

                          <Link
                            href={`/groups/${exp.group_id}`}
                            prefetch={false}
                            className="text-xs text-on-surface-variant hover:text-primary transition-colors"
                          >
                            Open group →
                          </Link>
                        </div>

                        {!iAmPayer && (
                          <div className="flex items-center gap-2">
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() =>
                                setQrDialogData({
                                  payerName: exp.payer.name,
                                  bankQr: exp.payer.bank_qr,
                                  expenseTitle: exp.title,
                                  amount: mySplit && mySplit.status === 'pending' ? myShare : undefined,
                                })
                              }
                              className="h-7 px-2.5 text-xs gap-1.5 rounded-sm bg-surface-container-lowest border-outline-variant text-on-surface hover:bg-surface-container"
                            >
                              <QrCode
                                className={cn(
                                  'w-3.5 h-3.5',
                                  exp.payer.bank_qr ? 'text-secondary' : 'text-on-surface-variant'
                                )}
                              />
                              Show QR
                            </Button>

                            {mySplit && mySplit.status === 'pending' && (
                              <Button
                                type="button"
                                size="sm"
                                disabled={payingSplitId === mySplit.id}
                                onClick={() => handleMarkPaid(mySplit.id, exp.id)}
                                className="h-7 px-2.5 text-xs gap-1 rounded-sm bg-primary text-on-primary hover:opacity-90"
                              >
                                {payingSplitId === mySplit.id ? (
                                  <Loader2 className="w-3 h-3 animate-spin" />
                                ) : (
                                  <Check className="w-3 h-3" />
                                )}
                                Mark Paid
                              </Button>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          ))}

          {filteredExpenses.length > visibleLimit && (
            <div className="flex justify-center pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setVisibleLimit((v) => v + 25)}
                className="rounded-sm border-outline-variant bg-surface-container-lowest hover:bg-surface-container-low text-sm"
              >
                Load more ({filteredExpenses.length - visibleLimit} remaining)
              </Button>
            </div>
          )}
        </div>
      )}

      {/* Payer Bank QR Dialog */}
      <Dialog open={Boolean(qrDialogData)} onOpenChange={(open) => !open && setQrDialogData(null)}>
        <DialogContent className="sm:max-w-sm bg-surface-container-lowest border-outline-variant rounded">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base text-on-surface">
              <QrCode className="w-4 h-4 text-primary" />
              {qrDialogData?.payerName}&apos;s Bank QR
            </DialogTitle>
            {qrDialogData?.expenseTitle && (
              <DialogDescription className="truncate text-on-surface-variant">
                {qrDialogData.expenseTitle}
              </DialogDescription>
            )}
          </DialogHeader>

          {qrDialogData?.bankQr ? (
            <div className="flex flex-col items-center gap-3 py-2">
              <div className="p-3 bg-surface-container-lowest rounded border border-outline-variant">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={qrDialogData.bankQr}
                  alt={`${qrDialogData.payerName} Bank QR`}
                  className="w-60 h-60 object-contain"
                />
              </div>

              {qrDialogData.amount !== undefined && (
                <div className="text-sm font-mono font-semibold text-on-primary-container bg-primary-container border border-outline-variant rounded-sm px-3 py-1.5 tabular-nums">
                  Amount to pay: {formatCurrency(qrDialogData.amount)}
                </div>
              )}

              <a
                href={qrDialogData.bankQr}
                download={`${qrDialogData.payerName.replace(/\s+/g, '_').toLowerCase()}_qr.png`}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full"
              >
                <Button type="button" variant="outline" className="w-full text-xs rounded-sm border-outline-variant">
                  <Download className="w-3.5 h-3.5 mr-1.5" />
                  Save QR Image
                </Button>
              </a>
            </div>
          ) : (
            <div className="flex flex-col items-center text-center gap-3 py-6 px-2">
              <div className="w-12 h-12 rounded-full bg-surface-container text-on-surface-variant flex items-center justify-center">
                <AlertCircle className="w-6 h-6" />
              </div>
              <div className="space-y-1">
                <p className="text-sm font-semibold text-on-surface">
                  No Bank QR uploaded yet
                </p>
                <p className="text-xs text-on-surface-variant leading-relaxed">
                  {qrDialogData?.payerName} hasn&apos;t uploaded their Bank QR code yet. Ask them to add their QR from their profile settings so you can scan and pay directly.
                </p>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
