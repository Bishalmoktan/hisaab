'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useRealtimeRefresh } from '@/hooks/use-realtime-refresh';
import { useToast } from '@/hooks/use-toast';
import { format } from 'date-fns';
import type {
  GroupWithMembers,
  GroupExpensesFilter,
  GroupUnsettledExpense,
  PaginatedExpensesResult,
  PartialPayment,
  UserNetBalance,
  PairwiseDebt,
} from '@/lib/types';
import { formatCurrency, getSplitRemainingAmount } from '@/lib/services/balances';
import { cn } from '@/lib/utils';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { InviteMemberModal } from '@/components/groups/invite-member-modal';
import { PartialPaymentModal } from '@/components/groups/partial-payment-modal';
import {
  getGroupExpensesPaginated,
  getPairwiseSettledExpenses,
  markDebtAsPaidForUser,
  approveDebtPaymentsFromUser,
  approvePartialPayment,
  rejectPartialPayment,
  cancelPartialPayment,
} from '@/lib/services/expenses';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Plus,
  Receipt,
  Users,
  TrendingUp,
  TrendingDown,
  ArrowRight,
  Crown,
  Clock,
  ChevronRight,
  Trophy,
  QrCode,
  Download,
  AlertCircle,
  ListOrdered,
  ExternalLink,
  Search,
  ChevronLeft,
  Loader2,
  X,
  Coins,
  Check,
} from 'lucide-react';

interface Props {
  group: GroupWithMembers;
  initialExpensesPage: PaginatedExpensesResult;
  unsettledExpenses: GroupUnsettledExpense[];
  partialPayments: PartialPayment[];
  balances: UserNetBalance[];
  pairwiseDebts: PairwiseDebt[];
  currentUserId: string;
}

export function GroupDetailClient({
  group,
  initialExpensesPage,
  unsettledExpenses,
  partialPayments,
  balances,
  pairwiseDebts,
  currentUserId,
}: Props) {
  const router = useRouter();
  useRealtimeRefresh([
    { table: 'expenses', filter: `group_id=eq.${group.id}` },
    { table: 'expense_splits' },
    { table: 'partial_payments', filter: `group_id=eq.${group.id}` },
  ]);

  const { toast } = useToast();
  const [loadingDebtUsers, setLoadingDebtUsers] = useState<Set<string>>(new Set());
  const [loadingOwedUsers, setLoadingOwedUsers] = useState<Set<string>>(new Set());
  const [loadingPartialId, setLoadingPartialId] = useState<string | null>(null);
  const [partialPayTarget, setPartialPayTarget] = useState<{
    toUserId: string;
    totalOwed: number;
  } | null>(null);
  const [qrDialogData, setQrDialogData] = useState<{
    payerName: string;
    payerAvatarUrl: string | null;
    bankQr: string | null | undefined;
    isCurrentUser: boolean;
    expenseTitle?: string;
    amount?: number;
  } | null>(null);
  const [breakdownTarget, setBreakdownTarget] = useState<{
    userId: string;
    direction: 'owe' | 'owed';
    netAmount: number;
  } | null>(null);
  const [showSettledInBreakdown, setShowSettledInBreakdown] = useState(false);
  const [settledBreakdownItems, setSettledBreakdownItems] = useState<GroupUnsettledExpense[]>([]);
  const [loadingSettledBreakdown, setLoadingSettledBreakdown] = useState(false);

  // Paginated & filtered expenses list state (20 per page)
  const [expensesPage, setExpensesPage] = useState<PaginatedExpensesResult>(initialExpensesPage);
  const [searchInput, setSearchInput] = useState('');
  const [paidByFilter, setPaidByFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<NonNullable<GroupExpensesFilter['status']>>('all');
  const [loadingExpenses, setLoadingExpenses] = useState(false);
  const isFirstRender = useRef(true);

  const hasActiveFilters =
    searchInput.trim() !== '' || paidByFilter !== 'all' || statusFilter !== 'all';

  const fetchExpensesPage = useCallback(
    async (
      page: number,
      searchVal: string,
      paidByVal: string,
      statusVal: NonNullable<GroupExpensesFilter['status']>,
    ) => {
      setLoadingExpenses(true);
      try {
        const result = await getGroupExpensesPaginated(group.id, {
          page,
          pageSize: 20,
          search: searchVal,
          paidBy: paidByVal,
          status: statusVal,
        });
        setExpensesPage(result);
      } catch {
        toast({
          title: 'Error',
          description: 'Failed to load expenses',
          variant: 'destructive',
        });
      } finally {
        setLoadingExpenses(false);
      }
    },
    [group.id, toast],
  );

  // Sync with server refresh when on default page 1 without filters, or re-query current page
  useEffect(() => {
    if (isFirstRender.current) {
      isFirstRender.current = false;
      return;
    }
    if (!hasActiveFilters && expensesPage.page === 1) {
      setExpensesPage(initialExpensesPage);
    } else {
      fetchExpensesPage(expensesPage.page, searchInput, paidByFilter, statusFilter);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialExpensesPage]);

  // Debounce search input changes
  useEffect(() => {
    if (isFirstRender.current) return;
    const timer = setTimeout(() => {
      fetchExpensesPage(1, searchInput, paidByFilter, statusFilter);
    }, 300);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchInput]);

  const myRole = group.members.find((m) => m.user_id === currentUserId)?.role;
  const isAdmin = myRole === 'admin';
  const myBalance = balances.find((b) => b.userId === currentUserId);

  const myDebts = pairwiseDebts.filter((d) => d.fromUserId === currentUserId);
  const owedToMe = pairwiseDebts.filter((d) => d.toUserId === currentUserId);

  const getUserName = (userId: string) => {
    const member = group.members.find((m) => m.user_id === userId);
    return member?.user.name ?? 'Unknown';
  };

  const handleMarkAsPaidForUser = async (toUserId: string) => {
    setLoadingDebtUsers((prev) => new Set(prev).add(toUserId));
    try {
      const result = await markDebtAsPaidForUser(group.id, toUserId);
      if (result.success) {
        toast({
          title: 'Success',
          description: `Marked ${result.count} payment${result.count !== 1 ? 's' : ''} as paid`,
        });
        router.refresh();
      } else {
        toast({
          title: 'Error',
          description: result.message || 'Failed to mark expenses as paid',
          variant: 'destructive',
        });
      }
    } catch (error) {
      toast({
        title: 'Error',
        description: 'An unexpected error occurred',
        variant: 'destructive',
      });
    } finally {
      setLoadingDebtUsers((prev) => {
        const next = new Set(prev);
        next.delete(toUserId);
        return next;
      });
    }
  };

  const handleApprovePaymentsFromUser = async (fromUserId: string) => {
    setLoadingOwedUsers((prev) => new Set(prev).add(fromUserId));
    try {
      const result = await approveDebtPaymentsFromUser(group.id, fromUserId);
      if (result.success) {
        toast({
          title: 'Success',
          description: `Approved ${result.count} payment${result.count !== 1 ? 's' : ''}`,
        });
        router.refresh();
      } else {
        toast({
          title: 'Error',
          description: result.message || 'Failed to approve expenses',
          variant: 'destructive',
        });
      }
    } catch (error) {
      toast({
        title: 'Error',
        description: 'An unexpected error occurred',
        variant: 'destructive',
      });
    } finally {
      setLoadingOwedUsers((prev) => {
        const next = new Set(prev);
        next.delete(fromUserId);
        return next;
      });
    }
  };

  // Partial payment helpers
  const getPendingPartialsBetween = (fromUserId: string, toUserId: string) =>
    partialPayments.filter(
      (p) => p.from_user_id === fromUserId && p.to_user_id === toUserId && p.status === 'paid'
    );

  const getApprovedPartialsTotalBetween = (fromUserId: string, toUserId: string) =>
    Math.round(
      partialPayments
        .filter(
          (p) => p.from_user_id === fromUserId && p.to_user_id === toUserId && p.status === 'approved'
        )
        .reduce((sum, p) => sum + Number(p.amount), 0) * 100
    ) / 100;

  const getAwaitingSplitsAmountToUser = (toUserId: string) =>
    Math.round(
      unsettledExpenses
        .filter((e) => e.paid_by === toUserId)
        .flatMap((e) => e.splits.filter((s) => s.user_id === currentUserId && s.status === 'paid'))
        .reduce((sum, s) => sum + getSplitRemainingAmount(s), 0) * 100
    ) / 100;

  const getRemainingPayableToUser = (toUserId: string, netDebt: number) => {
    const pendingPartials = getPendingPartialsBetween(currentUserId, toUserId);
    const pendingPartialTotal = pendingPartials.reduce((sum, p) => sum + Number(p.amount), 0);
    const paidSplitsAwaiting = getAwaitingSplitsAmountToUser(toUserId);
    return Math.max(0, Math.round((netDebt - pendingPartialTotal - paidSplitsAwaiting) * 100) / 100);
  };

  const handleApprovePartialPayment = async (payment: PartialPayment) => {
    setLoadingPartialId(payment.id);
    try {
      const result = await approvePartialPayment(payment.id);
      if (result.success) {
        toast({
          title: 'Partial payment approved',
          description: `Approved ${formatCurrency(payment.amount)} from ${getUserName(payment.from_user_id)}.`,
        });
        router.refresh();
      } else {
        toast({
          title: 'Error',
          description: result.message || 'Failed to approve partial payment',
          variant: 'destructive',
        });
      }
    } catch {
      toast({
        title: 'Error',
        description: 'An unexpected error occurred',
        variant: 'destructive',
      });
    } finally {
      setLoadingPartialId(null);
    }
  };

  const handleRejectPartialPayment = async (payment: PartialPayment) => {
    setLoadingPartialId(payment.id);
    try {
      const result = await rejectPartialPayment(payment.id);
      if (result.success) {
        toast({
          title: 'Partial payment rejected',
          description: `Rejected ${formatCurrency(payment.amount)} from ${getUserName(payment.from_user_id)}.`,
        });
        router.refresh();
      } else {
        toast({
          title: 'Error',
          description: result.message || 'Failed to reject partial payment',
          variant: 'destructive',
        });
      }
    } catch {
      toast({
        title: 'Error',
        description: 'An unexpected error occurred',
        variant: 'destructive',
      });
    } finally {
      setLoadingPartialId(null);
    }
  };

  const handleCancelPartialPayment = async (payment: PartialPayment) => {
    setLoadingPartialId(payment.id);
    try {
      const result = await cancelPartialPayment(payment.id);
      if (result.success) {
        toast({
          title: 'Payment cancelled',
          description: `Cancelled awaiting partial payment of ${formatCurrency(payment.amount)}.`,
        });
        router.refresh();
      } else {
        toast({
          title: 'Error',
          description: result.message || 'Failed to cancel partial payment',
          variant: 'destructive',
        });
      }
    } catch {
      toast({
        title: 'Error',
        description: 'An unexpected error occurred',
        variant: 'destructive',
      });
    } finally {
      setLoadingPartialId(null);
    }
  };

  // Helper function to get status for a user in "You owe"
  const getMyDebtStatusWithUser = (toUserId: string) => {
    const userExpenses = unsettledExpenses.filter((e) => e.paid_by === toUserId);
    const mySplits = userExpenses.flatMap((e) =>
      e.splits.filter((s) => s.user_id === currentUserId)
    );

    if (mySplits.length === 0) return null;

    // If any are pending, show pending
    if (mySplits.some((s) => s.status === 'pending')) return 'pending';
    // If any are paid, show paid
    if (mySplits.some((s) => s.status === 'paid')) return 'paid';
    // Otherwise all approved
    return 'approved';
  };

  // Helper function to get status for a user in "Owed to me"
  const getOwedToMeStatusFromUser = (fromUserId: string) => {
    const userExpenses = unsettledExpenses.filter((e) => e.paid_by === currentUserId);
    const theirSplits = userExpenses.flatMap((e) =>
      e.splits.filter((s) => s.user_id === fromUserId)
    );

    if (theirSplits.length === 0) return null;

    // If any are pending, show pending
    if (theirSplits.some((s) => s.status === 'pending')) return 'pending';
    // If any are paid, show paid (awaiting approval)
    if (theirSplits.some((s) => s.status === 'paid')) return 'paid';
    // Otherwise all approved
    return 'approved';
  };

  const openBreakdownModal = (userId: string, direction: 'owe' | 'owed', netAmount: number) => {
    setShowSettledInBreakdown(false);
    setSettledBreakdownItems([]);
    setBreakdownTarget({ userId, direction, netAmount });
  };

  const handleToggleSettledBreakdown = async (targetUserId: string) => {
    if (showSettledInBreakdown) {
      setShowSettledInBreakdown(false);
      return;
    }
    setShowSettledInBreakdown(true);
    if (settledBreakdownItems.length === 0) {
      setLoadingSettledBreakdown(true);
      try {
        const items = await getPairwiseSettledExpenses(group.id, targetUserId);
        setSettledBreakdownItems(items);
      } finally {
        setLoadingSettledBreakdown(false);
      }
    }
  };

  const getStatusBadge = (status: string | null) => {
    switch (status) {
      case 'pending':
        return (
          <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-error-container text-on-error-container">
            Pending
          </span>
        );
      case 'paid':
        return (
          <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-warning-container text-on-warning-container">
            Awaiting approval
          </span>
        );
      case 'approved':
        return (
          <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-secondary-container text-on-secondary-container">
            Settled
          </span>
        );
      default:
        return null;
    }
  };

  return (
    <div className="max-w-5xl mx-auto px-5 py-6 lg:px-8 lg:py-8 space-y-6">
      {/* Contextual Group Header */}
      <header className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="flex items-center gap-3.5 min-w-0">
          <div className="w-12 h-12 rounded bg-primary text-on-primary flex items-center justify-center shrink-0 font-headline text-[20px] font-semibold">
            {group.name[0].toUpperCase()}
          </div>
          <div className="min-w-0 flex flex-col gap-1">
            <h1 className="font-headline text-[26px] font-semibold leading-[32px] tracking-[-0.4px] text-on-surface truncate">
              {group.name}
            </h1>
            <div className="flex items-center gap-2 flex-wrap">
              <span className="inline-flex items-center gap-1 text-[13px] text-on-surface-variant">
                <Users className="w-3.5 h-3.5 shrink-0" />
                {group.members.length} member{group.members.length !== 1 ? 's' : ''}
              </span>
              {isAdmin && (
                <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-surface-container text-on-surface-variant text-xs font-medium">
                  Admin
                </span>
              )}
              {group.description && (
                <span className="text-[13px] text-on-surface-variant truncate max-w-xs hidden sm:inline">
                  · {group.description}
                </span>
              )}
            </div>
          </div>
        </div>
        <Link href={`/groups/${group.id}/expenses/new`} className="shrink-0 self-start sm:self-auto">
          <Button className="gap-2 bg-primary text-on-primary hover:opacity-90 rounded-sm">
            <Plus className="w-4 h-4" />
            <span>Add Expense</span>
          </Button>
        </Link>
      </header>

      {/* 3-Column Group Balance Strip */}
      {myBalance && (
        <section aria-label="Group balance summary" className="grid grid-cols-1 md:grid-cols-3 gap-4 items-stretch">
          <article className="h-full bg-surface-container-lowest border border-outline-variant rounded p-5 flex flex-col justify-between gap-2">
            <h2 className="text-[13px] text-on-surface-variant">You Owe in Group</h2>
            <p className="font-mono text-[28px] font-semibold leading-[34px] tracking-[-0.5px] text-error tabular-nums">
              {formatCurrency(myBalance.totalOwed)}
            </p>
          </article>
          <article className="h-full bg-surface-container-lowest border border-outline-variant rounded p-5 flex flex-col justify-between gap-2">
            <h2 className="text-[13px] text-on-surface-variant">Owed to You</h2>
            <p className="font-mono text-[28px] font-semibold leading-[34px] tracking-[-0.5px] text-secondary tabular-nums">
              {formatCurrency(myBalance.totalToReceive)}
            </p>
          </article>
          <article
            className={cn(
              'h-full border border-outline-variant rounded p-5 flex flex-col justify-between gap-2',
              myBalance.netBalance > 0
                ? 'bg-secondary-container'
                : myBalance.netBalance < 0
                  ? 'bg-error-container'
                  : 'bg-surface-container-low'
            )}
          >
            <h2
              className={cn(
                'text-[13px]',
                myBalance.netBalance > 0
                  ? 'text-on-secondary-container'
                  : myBalance.netBalance < 0
                    ? 'text-on-error-container'
                    : 'text-on-surface-variant'
              )}
            >
              Net Balance
            </h2>
            <p
              className={cn(
                'font-mono text-[28px] font-semibold leading-[34px] tracking-[-0.5px] tabular-nums',
                myBalance.netBalance > 0
                  ? 'text-on-secondary-container'
                  : myBalance.netBalance < 0
                    ? 'text-on-error-container'
                    : 'text-on-surface'
              )}
            >
              {myBalance.netBalance > 0 ? '+' : ''}
              {formatCurrency(myBalance.netBalance)}
            </p>
          </article>
        </section>
      )}

      {/* 2-Column Settlement Panels */}
      {(myDebts.length > 0 || owedToMe.length > 0) && (
        <section aria-label="Settlements" className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-stretch">
          {myDebts.length > 0 && (
            <article className="bg-surface-container-lowest border border-outline-variant rounded p-5 flex flex-col gap-4">
              <header className="flex items-center justify-between gap-2 pb-3 border-b border-outline-variant">
                <div className="flex items-center gap-2">
                  <TrendingDown className="w-4 h-4 text-error" />
                  <h2 className="text-base font-semibold text-on-surface">You owe</h2>
                </div>
                <span className="font-mono text-xs text-on-surface-variant tabular-nums">
                  {myDebts.length} {myDebts.length === 1 ? 'person' : 'people'}
                </span>
              </header>
              <div className="flex flex-col gap-3">
                {myDebts.map((debt) => {
                  const status = getMyDebtStatusWithUser(debt.toUserId);
                  const recipient = group.members.find((m) => m.user_id === debt.toUserId)?.user;
                  const pendingPartials = getPendingPartialsBetween(currentUserId, debt.toUserId);
                  const pendingPartialTotal = Math.round(
                    pendingPartials.reduce((sum, p) => sum + Number(p.amount), 0) * 100
                  ) / 100;
                  const approvedPartialTotal = getApprovedPartialsTotalBetween(currentUserId, debt.toUserId);
                  const remainingPayable = getRemainingPayableToUser(debt.toUserId, debt.amount);
                  const isFullyAwaiting = remainingPayable <= 0.005;
                  const canPay = status === 'pending' && !isFullyAwaiting;
                  const displayStatus = isFullyAwaiting ? 'paid' : status;

                  return (
                    <div
                      key={`${debt.fromUserId}-${debt.toUserId}`}
                      className="p-3.5 rounded-sm bg-surface-container-low border border-outline-variant flex flex-col gap-3"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                          <Avatar className="w-9 h-9 shrink-0">
                            <AvatarImage src={recipient?.avatar_url ?? undefined} />
                            <AvatarFallback className="text-xs bg-error-container text-on-error-container font-medium">
                              {getUserName(debt.toUserId)[0]}
                            </AvatarFallback>
                          </Avatar>
                          <div className="min-w-0">
                            <p className="text-[15px] font-semibold text-on-surface truncate">
                              {getUserName(debt.toUserId)}
                            </p>
                            <div className="mt-0.5 flex items-center gap-1.5 flex-wrap">
                              {isFullyAwaiting && pendingPartialTotal > 0 ? (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setPartialPayTarget({
                                      toUserId: debt.toUserId,
                                      totalOwed: debt.amount,
                                    })
                                  }
                                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-warning-container text-on-warning-container hover:opacity-85 transition-opacity"
                                  title="View or manage awaiting partial payment"
                                >
                                  <Clock className="w-3 h-3" />
                                  <span>Awaiting approval</span>
                                </button>
                              ) : (
                                displayStatus && getStatusBadge(displayStatus)
                              )}
                              {pendingPartialTotal > 0 && !isFullyAwaiting && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setPartialPayTarget({
                                      toUserId: debt.toUserId,
                                      totalOwed: debt.amount,
                                    })
                                  }
                                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-warning-container text-on-warning-container hover:opacity-85 transition-opacity tabular-nums"
                                  title="View or manage awaiting partial payment"
                                >
                                  <Clock className="w-3 h-3" />
                                  <span className="font-mono">{formatCurrency(pendingPartialTotal)}</span>
                                  <span>awaiting</span>
                                </button>
                              )}
                            </div>
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <p className="font-mono text-[15px] font-semibold text-error tabular-nums">
                            {formatCurrency(debt.amount)}
                          </p>
                          {pendingPartialTotal > 0 && !isFullyAwaiting ? (
                            <p className="font-mono text-[11px] text-on-surface-variant tabular-nums mt-0.5">
                              {formatCurrency(remainingPayable)} left
                            </p>
                          ) : approvedPartialTotal > 0 ? (
                            <p className="font-mono text-[11px] text-secondary tabular-nums mt-0.5">
                              {formatCurrency(approvedPartialTotal)} paid
                            </p>
                          ) : null}
                        </div>
                      </div>

                      <div className="flex items-center justify-between flex-wrap gap-2 pt-2.5 border-t border-outline-variant">
                        <div className="flex items-center gap-1.5">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => openBreakdownModal(debt.toUserId, 'owe', debt.amount)}
                            className="h-8 px-2.5 rounded-sm bg-surface-container-lowest text-on-surface border-outline-variant hover:bg-surface-container text-xs gap-1.5"
                            title="View expense breakdown"
                          >
                            <ListOrdered className="w-3.5 h-3.5" />
                            <span>Breakdown</span>
                          </Button>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => {
                              setQrDialogData({
                                payerName: recipient?.name ?? getUserName(debt.toUserId),
                                payerAvatarUrl: recipient?.avatar_url ?? null,
                                bankQr: recipient?.bank_qr,
                                isCurrentUser: false,
                                amount: remainingPayable > 0.005 ? remainingPayable : debt.amount,
                              });
                            }}
                            className="h-8 w-8 p-0 rounded-sm bg-surface-container-lowest text-on-surface border-outline-variant hover:bg-surface-container"
                            title="Show Bank QR"
                            aria-label={`Show ${getUserName(debt.toUserId)} payment QR code`}
                          >
                            <QrCode className={cn('w-4 h-4', recipient?.bank_qr ? 'text-secondary' : 'text-on-surface-variant')} />
                          </Button>
                        </div>

                        {canPay && (
                          <div className="flex items-center gap-1.5">
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() =>
                                setPartialPayTarget({
                                  toUserId: debt.toUserId,
                                  totalOwed: debt.amount,
                                })
                              }
                              className="h-8 px-2.5 rounded-sm border-primary/40 bg-primary-container/50 text-on-primary-container hover:bg-primary-container text-xs gap-1.5 font-medium"
                              title="Pay a partial amount from the total"
                            >
                              <Coins className="w-3.5 h-3.5" />
                              <span>Pay Part</span>
                            </Button>
                            <Button
                              onClick={() => handleMarkAsPaidForUser(debt.toUserId)}
                              disabled={loadingDebtUsers.has(debt.toUserId)}
                              className="h-8 px-3 rounded-sm bg-primary text-on-primary hover:opacity-90 disabled:opacity-50 text-xs"
                              size="sm"
                              title={
                                pendingPartialTotal > 0
                                  ? `Mark remaining ${formatCurrency(remainingPayable)} as paid`
                                  : 'Mark full balance as paid'
                              }
                            >
                              {loadingDebtUsers.has(debt.toUserId) ? '...' : 'Mark Paid'}
                            </Button>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </article>
          )}

          {owedToMe.length > 0 && (
            <article className="bg-surface-container-lowest border border-outline-variant rounded p-5 flex flex-col gap-4">
              <header className="flex items-center justify-between gap-2 pb-3 border-b border-outline-variant">
                <div className="flex items-center gap-2">
                  <TrendingUp className="w-4 h-4 text-secondary" />
                  <h2 className="text-base font-semibold text-on-surface">Owed to you</h2>
                </div>
                <span className="font-mono text-xs text-on-surface-variant tabular-nums">
                  {owedToMe.length} {owedToMe.length === 1 ? 'person' : 'people'}
                </span>
              </header>
              <div className="divide-y divide-outline-variant">
                {owedToMe.map((debt) => {
                  const status = getOwedToMeStatusFromUser(debt.fromUserId);
                  const pendingPartialsFrom = getPendingPartialsBetween(debt.fromUserId, currentUserId);
                  const shouldShowApprove = status === 'paid';
                  const debtor = group.members.find((m) => m.user_id === debt.fromUserId)?.user;
                  return (
                    <div
                      key={`${debt.fromUserId}-${debt.toUserId}`}
                      className="py-3 first:pt-0 last:pb-0 space-y-2.5"
                    >
                      <div className="flex items-center justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                          <Avatar className="w-8 h-8 shrink-0">
                            <AvatarImage src={debtor?.avatar_url ?? undefined} />
                            <AvatarFallback className="text-xs bg-secondary-container text-on-secondary-container font-medium">
                              {getUserName(debt.fromUserId)[0]}
                            </AvatarFallback>
                          </Avatar>
                          <div className="min-w-0">
                            <p className="text-sm font-medium text-on-surface truncate">
                              {getUserName(debt.fromUserId)}
                            </p>
                            <div className="mt-0.5 flex items-center gap-1.5 flex-wrap">
                              {pendingPartialsFrom.length > 0 && status === 'pending' ? (
                                <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-warning-container text-on-warning-container">
                                  Partial awaiting
                                </span>
                              ) : status ? (
                                getStatusBadge(status)
                              ) : (
                                <span className="text-xs text-on-surface-variant">Pending</span>
                              )}
                            </div>
                          </div>
                        </div>
                        <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
                          <span className="font-mono text-[15px] font-semibold text-secondary tabular-nums">
                            {formatCurrency(debt.amount)}
                          </span>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => openBreakdownModal(debt.fromUserId, 'owed', debt.amount)}
                            className="h-8 px-2.5 rounded-sm bg-surface-container-lowest text-on-surface border-outline-variant hover:bg-surface-container-low text-xs gap-1"
                            title="View expense breakdown"
                          >
                            <ListOrdered className="w-3.5 h-3.5" />
                            <span className="hidden sm:inline">Breakdown</span>
                          </Button>
                          {shouldShowApprove && (
                            <Button
                              onClick={() => handleApprovePaymentsFromUser(debt.fromUserId)}
                              disabled={loadingOwedUsers.has(debt.fromUserId)}
                              className="h-8 px-3 rounded-sm bg-secondary text-on-secondary hover:opacity-90 text-xs"
                              size="sm"
                            >
                              {loadingOwedUsers.has(debt.fromUserId) ? '...' : 'Approve'}
                            </Button>
                          )}
                        </div>
                      </div>

                      {pendingPartialsFrom.length > 0 && (
                        <div className="space-y-1.5 pl-11">
                          {pendingPartialsFrom.map((payment) => (
                            <div
                              key={payment.id}
                              className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-sm bg-warning-container/45 border border-outline-variant"
                            >
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5 text-xs">
                                  <Coins className="w-3.5 h-3.5 text-warning shrink-0" />
                                  <span className="font-mono font-semibold text-on-surface tabular-nums">
                                    {formatCurrency(payment.amount)}
                                  </span>
                                  <span className="text-on-surface-variant text-[11px]">
                                    partial · {format(new Date(payment.created_at), 'MMM d')}
                                  </span>
                                </div>
                                {payment.note && (
                                  <p className="text-[11px] text-on-surface-variant truncate mt-0.5 pl-5">
                                    {payment.note}
                                  </p>
                                )}
                              </div>

                              <div className="flex items-center gap-1 shrink-0">
                                <Button
                                  type="button"
                                  size="sm"
                                  disabled={loadingPartialId === payment.id}
                                  onClick={() => handleApprovePartialPayment(payment)}
                                  className="h-7 px-2.5 rounded-sm bg-secondary text-on-secondary hover:opacity-90 text-xs gap-1"
                                  title="Approve partial payment"
                                >
                                  {loadingPartialId === payment.id ? (
                                    <Loader2 className="w-3 h-3 animate-spin" />
                                  ) : (
                                    <>
                                      <Check className="w-3 h-3" />
                                      <span>Approve</span>
                                    </>
                                  )}
                                </Button>
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  disabled={loadingPartialId === payment.id}
                                  onClick={() => handleRejectPartialPayment(payment)}
                                  className="h-7 w-7 p-0 rounded-sm bg-surface-container-lowest border-outline-variant text-error hover:bg-error-container/60"
                                  title="Reject partial payment"
                                  aria-label="Reject partial payment"
                                >
                                  <X className="w-3.5 h-3.5" />
                                </Button>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </article>
          )}
        </section>
      )}

      {/* Tabs: Expenses | Members | Leaderboard | Balances */}
      <Tabs defaultValue="expenses" className="w-full">
        <TabsList className="bg-surface-container border border-outline-variant w-full grid grid-cols-4 p-1 h-auto rounded">
          <TabsTrigger value="expenses" className="gap-1.5 text-xs sm:text-sm py-2 rounded-sm data-[state=active]:bg-surface-container-lowest data-[state=active]:text-on-surface data-[state=active]:shadow-none text-on-surface-variant">
            <Receipt className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
            <span className="hidden sm:inline">Expenses</span>
            <span className="font-mono text-xs">({initialExpensesPage.totalCount})</span>
          </TabsTrigger>
          <TabsTrigger value="leaderboard" className="gap-1.5 text-xs sm:text-sm py-2 rounded-sm data-[state=active]:bg-surface-container-lowest data-[state=active]:text-on-surface data-[state=active]:shadow-none text-on-surface-variant">
            <Trophy className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
            <span className="hidden sm:inline">Leaderboard</span>
            <span className="sm:hidden">Board</span>
          </TabsTrigger>
          <TabsTrigger value="members" className="gap-1.5 text-xs sm:text-sm py-2 rounded-sm data-[state=active]:bg-surface-container-lowest data-[state=active]:text-on-surface data-[state=active]:shadow-none text-on-surface-variant">
            <Users className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
            <span className="hidden sm:inline">Members</span>
            <span className="font-mono text-xs">({group.members.length})</span>
          </TabsTrigger>
          <TabsTrigger value="balances" className="text-xs sm:text-sm py-2 rounded-sm data-[state=active]:bg-surface-container-lowest data-[state=active]:text-on-surface data-[state=active]:shadow-none text-on-surface-variant">
            <span className="hidden sm:inline">All Balances</span>
            <span className="sm:hidden">Balances</span>
          </TabsTrigger>
        </TabsList>

        {/* Expenses Tab */}
        <TabsContent value="expenses" className="mt-4 space-y-4">
          {/* Filter & Search Bar */}
          <div className="bg-surface-container-lowest border border-outline-variant rounded p-3 flex flex-col sm:flex-row gap-3 sm:items-center">
            <div className="relative flex-1 min-w-0">
              <Search className="w-4 h-4 text-on-surface-variant absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <Input
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Search expenses by title..."
                className="pl-9 h-9 text-sm rounded-sm bg-surface-container-low border-outline-variant text-on-surface placeholder:text-on-surface-variant"
              />
            </div>

            <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
              <Select
                value={paidByFilter}
                onValueChange={(val) => {
                  setPaidByFilter(val);
                  fetchExpensesPage(1, searchInput, val, statusFilter);
                }}
              >
                <SelectTrigger className="h-9 text-sm rounded-sm bg-surface-container-low border-outline-variant w-full sm:w-[155px]">
                  <SelectValue placeholder="Paid by" />
                </SelectTrigger>
                <SelectContent className="bg-surface-container-lowest border-outline-variant">
                  <SelectItem value="all">All payers</SelectItem>
                  {group.members.map((m) => (
                    <SelectItem key={m.user_id} value={m.user_id}>
                      {m.user_id === currentUserId ? 'Paid by you' : m.user.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <Select
                value={statusFilter}
                onValueChange={(val) => {
                  const nextStatus = val as NonNullable<GroupExpensesFilter['status']>;
                  setStatusFilter(nextStatus);
                  fetchExpensesPage(1, searchInput, paidByFilter, nextStatus);
                }}
              >
                <SelectTrigger className="h-9 text-sm rounded-sm bg-surface-container-low border-outline-variant w-full sm:w-[165px]">
                  <SelectValue placeholder="Status" />
                </SelectTrigger>
                <SelectContent className="bg-surface-container-lowest border-outline-variant">
                  <SelectItem value="all">All statuses</SelectItem>
                  <SelectItem value="unsettled">Unsettled</SelectItem>
                  <SelectItem value="my_pending">My share pending</SelectItem>
                  <SelectItem value="paid">Awaiting approval</SelectItem>
                  <SelectItem value="approved">Settled</SelectItem>
                </SelectContent>
              </Select>

              {hasActiveFilters && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setSearchInput('');
                    setPaidByFilter('all');
                    setStatusFilter('all');
                    fetchExpensesPage(1, '', 'all', 'all');
                  }}
                  className="h-9 px-2.5 text-xs text-on-surface-variant hover:text-on-surface shrink-0"
                  title="Clear filters"
                >
                  <X className="w-3.5 h-3.5 mr-1" />
                  Reset
                </Button>
              )}
            </div>
          </div>

          {loadingExpenses ? (
            <div className="flex items-center justify-center py-12 text-on-surface-variant gap-2 text-sm">
              <Loader2 className="w-4 h-4 animate-spin text-primary" />
              Loading expenses...
            </div>
          ) : expensesPage.expenses.length === 0 ? (
            <Card className="border border-dashed border-outline-variant bg-surface-container-lowest shadow-none rounded">
              <CardContent className="p-8 sm:p-12 text-center">
                <Receipt className="w-9 h-9 text-on-surface-variant/50 mx-auto mb-3" />
                <p className="text-on-surface font-medium text-sm sm:text-base mb-1">
                  {hasActiveFilters ? 'No matching expenses found' : 'No expenses yet'}
                </p>
                <p className="text-on-surface-variant text-xs sm:text-sm mb-4">
                  {hasActiveFilters
                    ? 'Try adjusting your search or filter options'
                    : 'Be the first to add an expense'}
                </p>
                {hasActiveFilters ? (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => {
                      setSearchInput('');
                      setPaidByFilter('all');
                      setStatusFilter('all');
                      fetchExpensesPage(1, '', 'all', 'all');
                    }}
                    className="text-sm rounded-sm border-outline-variant"
                  >
                    Clear Filters
                  </Button>
                ) : (
                  <Link href={`/groups/${group.id}/expenses/new`}>
                    <Button className="bg-primary text-on-primary hover:opacity-90 gap-2 text-sm rounded-sm">
                      <Plus className="w-4 h-4" />
                      Add First Expense
                    </Button>
                  </Link>
                )}
              </CardContent>
            </Card>
          ) : (
            <>
              <div className="bg-surface-container-lowest border border-outline-variant rounded divide-y divide-outline-variant">
                {expensesPage.expenses.map((expense) => {
                  const mySplit = expense.splits.find((s) => s.user_id === currentUserId);
                  const iAmPayer = expense.paid_by === currentUserId;
                  const pendingCount = expense.splits.filter((s) => s.status === 'pending').length;
                  const paidCount = expense.splits.filter((s) => s.status === 'paid').length;
                  const payerMember = group.members.find((m) => m.user_id === expense.paid_by)?.user;
                  const payerQr = payerMember?.bank_qr ?? expense.payer.bank_qr;

                  return (
                    <div
                      key={expense.id}
                      className="p-4 hover:bg-surface-container-low transition-colors duration-state-change ease-state-change flex flex-col gap-3"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <Link href={`/expenses/${expense.id}`} prefetch={false} className="flex items-start gap-3.5 min-w-0 flex-1 group">
                          <span className="w-9 h-9 rounded-sm bg-surface-container text-on-surface-variant flex items-center justify-center shrink-0 mt-0.5">
                            <Receipt className="w-4 h-4" />
                          </span>
                          <div className="min-w-0 flex-1">
                            <p className="text-[15px] font-semibold text-on-surface group-hover:text-primary transition-colors truncate">
                              {expense.title}
                            </p>
                            <p className="text-[13px] text-on-surface-variant mt-0.5 flex items-center gap-1.5 flex-wrap">
                              <span>Paid by {iAmPayer ? 'you' : expense.payer.name}</span>
                              <span aria-hidden="true">·</span>
                              <span>Split {expense.splits.length} ways</span>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono text-xs">{format(new Date(expense.date), 'MMM d, yyyy')}</span>
                            </p>
                          </div>
                        </Link>

                        <div className="flex flex-col items-end gap-1 shrink-0">
                          <span className="font-mono text-[15px] font-semibold text-on-surface tabular-nums">
                            {formatCurrency(expense.total_amount)}
                          </span>
                          <div className="flex items-center gap-1.5 flex-wrap justify-end">
                            {mySplit && !iAmPayer ? (
                              <span
                                className={cn(
                                  'inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium tabular-nums',
                                  mySplit.status === 'approved'
                                    ? 'bg-secondary-container text-on-secondary-container'
                                    : mySplit.status === 'paid'
                                      ? 'bg-warning-container text-on-warning-container'
                                      : 'bg-error-container text-on-error-container',
                                )}
                              >
                                {mySplit.status === 'approved'
                                  ? 'Settled'
                                  : mySplit.status === 'paid'
                                    ? 'Awaiting approval'
                                    : `you owe ${formatCurrency(getSplitRemainingAmount(mySplit))}`}
                              </span>
                            ) : (
                              <>
                                {pendingCount > 0 && (
                                  <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-error-container text-on-error-container">
                                    {pendingCount} pending
                                  </span>
                                )}
                                {paidCount > 0 && (
                                  <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-warning-container text-on-warning-container">
                                    {paidCount} awaiting
                                  </span>
                                )}
                              </>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-2 pl-12">
                        <Link
                          href={`/expenses/${expense.id}`}
                          prefetch={false}
                          className="text-xs font-medium text-on-surface-variant hover:text-primary transition-colors"
                        >
                          View split details →
                        </Link>

                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() =>
                            setQrDialogData({
                              payerName: payerMember?.name ?? expense.payer.name,
                              payerAvatarUrl: payerMember?.avatar_url ?? expense.payer.avatar_url,
                              bankQr: payerQr,
                              isCurrentUser: iAmPayer,
                              expenseTitle: expense.title,
                              amount:
                                mySplit && !iAmPayer && mySplit.status === 'pending'
                                  ? getSplitRemainingAmount(mySplit)
                                  : undefined,
                            })
                          }
                          className="h-7 px-2.5 text-xs gap-1.5 shrink-0 rounded-sm bg-surface-container-lowest border-outline-variant text-on-surface hover:bg-surface-container"
                        >
                          <QrCode className={cn('w-3.5 h-3.5', payerQr ? 'text-secondary' : 'text-on-surface-variant')} />
                          Show QR
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Pagination Footer */}
              <div className="flex flex-col sm:flex-row items-center justify-between gap-2 pt-1 text-xs text-on-surface-variant">
                <div className="font-mono">
                  Showing{' '}
                  <span className="font-semibold text-on-surface">
                    {(expensesPage.page - 1) * expensesPage.pageSize + 1}
                  </span>
                  –
                  <span className="font-semibold text-on-surface">
                    {Math.min(
                      expensesPage.page * expensesPage.pageSize,
                      expensesPage.totalCount,
                    )}
                  </span>{' '}
                  of{' '}
                  <span className="font-semibold text-on-surface">
                    {expensesPage.totalCount}
                  </span>{' '}
                  expense{expensesPage.totalCount !== 1 ? 's' : ''}
                </div>

                {expensesPage.totalPages > 1 && (
                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={expensesPage.page <= 1 || loadingExpenses}
                      onClick={() =>
                        fetchExpensesPage(
                          expensesPage.page - 1,
                          searchInput,
                          paidByFilter,
                          statusFilter,
                        )
                      }
                      className="h-8 px-2.5 text-xs rounded-sm bg-surface-container-lowest border-outline-variant"
                    >
                      <ChevronLeft className="w-3.5 h-3.5 mr-1" />
                      Prev
                    </Button>
                    <span className="font-mono text-xs font-medium text-on-surface px-1">
                      Page {expensesPage.page} of {expensesPage.totalPages}
                    </span>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={expensesPage.page >= expensesPage.totalPages || loadingExpenses}
                      onClick={() =>
                        fetchExpensesPage(
                          expensesPage.page + 1,
                          searchInput,
                          paidByFilter,
                          statusFilter,
                        )
                      }
                      className="h-8 px-2.5 text-xs rounded-sm bg-surface-container-lowest border-outline-variant"
                    >
                      Next
                      <ChevronRight className="w-3.5 h-3.5 ml-1" />
                    </Button>
                  </div>
                )}
              </div>
            </>
          )}
        </TabsContent>

        {/* Members Tab */}
        <TabsContent value="members" className="mt-4">
          <div className="bg-surface-container-lowest border border-outline-variant rounded p-5">
            <h3 className="text-base font-semibold text-on-surface mb-3">
              Group Members ({group.members.length})
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {group.members.map((member) => (
                <div
                  key={member.id}
                  className="p-3 rounded-sm bg-surface-container-low border border-outline-variant flex items-center justify-between gap-2"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Avatar className="w-8 h-8 shrink-0">
                      <AvatarImage src={member.user.avatar_url ?? undefined} />
                      <AvatarFallback className="bg-inverse-surface text-inverse-on-surface text-xs font-medium">
                        {member.user.name[0].toUpperCase()}
                      </AvatarFallback>
                    </Avatar>
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-on-surface truncate">
                        {member.user.name}
                        {member.user_id === currentUserId && (
                          <span className="text-xs text-on-surface-variant ml-1">(you)</span>
                        )}
                      </div>
                      <div className="text-xs text-on-surface-variant truncate">{member.user.email}</div>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {member.user.bank_qr && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-secondary-container text-on-secondary-container text-[11px] font-medium">
                        <QrCode className="w-3 h-3" />
                        <span className="hidden sm:inline">QR</span>
                      </span>
                    )}
                    {member.role === 'admin' ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-surface-container text-on-surface-variant text-xs font-medium">
                        <Crown className="w-3 h-3" />
                        Admin
                      </span>
                    ) : (
                      <span className="text-xs font-medium text-on-surface-variant">
                        Member
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {isAdmin && (
            <div className="mt-4">
              <InviteMemberModal groupId={group.id} />
            </div>
          )}
        </TabsContent>

        {/* Leaderboard Tab */}
        <TabsContent value="leaderboard" className="mt-4">
          <div className="space-y-3">
            <Card className="bg-surface-container-lowest border border-outline-variant rounded shadow-none">
              <CardContent className="p-5">
                <p className="text-sm text-on-surface-variant mb-4">
                  View the complete leaderboard with detailed analytics and spending comparisons for this month.
                </p>
                <Link href={`/groups/${group.id}/leaderboard`}>
                  <Button className="w-full bg-primary text-on-primary hover:opacity-90 gap-2 rounded-sm">
                    <Trophy className="w-4 h-4" />
                    View Full Leaderboard
                    <ChevronRight className="w-4 h-4" />
                  </Button>
                </Link>
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        {/* All Balances Tab */}
        <TabsContent value="balances" className="mt-4">
          <div className="bg-surface-container-lowest border border-outline-variant rounded p-5">
            <h3 className="text-base font-semibold text-on-surface mb-3">
              Net Group Balances
            </h3>
            <div className="divide-y divide-outline-variant">
              {balances.map((b) => (
                <div key={b.userId} className="py-2.5 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <Avatar className="w-8 h-8 shrink-0">
                      <AvatarImage src={b.user.avatar_url ?? undefined} />
                      <AvatarFallback className="text-xs bg-inverse-surface text-inverse-on-surface font-medium">
                        {b.user.name[0]}
                      </AvatarFallback>
                    </Avatar>
                    <span className="text-sm font-medium text-on-surface truncate">
                      {b.user.name}
                      {b.userId === currentUserId && (
                        <span className="text-on-surface-variant ml-1 font-normal text-xs">(you)</span>
                      )}
                    </span>
                  </div>
                  <div className="text-right shrink-0">
                    <div
                      className={cn(
                        'font-mono text-[15px] font-semibold tabular-nums',
                        b.netBalance > 0
                          ? 'text-secondary'
                          : b.netBalance < 0
                            ? 'text-error'
                            : 'text-on-surface-variant'
                      )}
                    >
                      {b.netBalance > 0 ? '+' : ''}
                      {formatCurrency(b.netBalance)}
                    </div>
                    <div className="text-xs text-on-surface-variant">
                      {b.netBalance > 0 ? 'to receive' : b.netBalance < 0 ? 'to pay' : 'settled'}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </TabsContent>
      </Tabs>

      {/* Payer Bank QR Dialog */}
      <Dialog open={Boolean(qrDialogData)} onOpenChange={(open) => !open && setQrDialogData(null)}>
        <DialogContent className="sm:max-w-sm bg-surface-container-lowest border-outline-variant rounded">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base text-on-surface">
              <QrCode className="w-4 h-4 text-primary" />
              {qrDialogData?.isCurrentUser
                ? 'Your Bank QR Code'
                : `${qrDialogData?.payerName}'s Bank QR`}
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

              <p className="text-xs text-on-surface-variant text-center">
                {qrDialogData.isCurrentUser
                  ? 'Group members can scan this QR code to pay you back.'
                  : `Scan using your banking or wallet app to pay ${qrDialogData.payerName}.`}
              </p>

              <a
                href={qrDialogData.bankQr}
                download={`${qrDialogData.payerName.replace(/\s+/g, '_').toLowerCase()}_qr.png`}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full"
              >
                <Button type="button" variant="outline" className="w-full text-xs rounded-sm border-outline-variant bg-surface-container-lowest hover:bg-surface-container-low">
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
                  {qrDialogData?.isCurrentUser
                    ? "You haven't uploaded a Bank QR code yet. Open \"Update Profile & QR\" from your account menu to add your QR so friends can scan and pay you directly."
                    : `${qrDialogData?.payerName} hasn't uploaded their Bank QR code yet. Ask them to add their QR from their profile settings so you can scan and pay directly.`}
                </p>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Per-User Expense Breakdown Dialog */}
      <Dialog
        open={Boolean(breakdownTarget)}
        onOpenChange={(open) => !open && setBreakdownTarget(null)}
      >
        <DialogContent className="sm:max-w-lg max-h-[85vh] flex flex-col bg-surface-container-lowest border-outline-variant rounded">
          {breakdownTarget && (() => {
            const targetUser = group.members.find(
              (m) => m.user_id === breakdownTarget.userId
            )?.user;
            const targetName = targetUser?.name ?? getUserName(breakdownTarget.userId);

            // Collect unsettled expense splits connecting currentUserId and targetUserId
            type BreakdownItem = {
              expense: GroupUnsettledExpense;
              kind: 'you_owe' | 'owed_to_you';
              amount: number;
              originalAmount: number;
              amountPaid: number;
              status: 'pending' | 'paid' | 'approved';
            };

            const collectItems = (sourceExpenses: GroupUnsettledExpense[]): BreakdownItem[] => {
              const items: BreakdownItem[] = [];
              for (const exp of sourceExpenses) {
                if (exp.paid_by === breakdownTarget.userId) {
                  const mySplit = exp.splits.find((s) => s.user_id === currentUserId);
                  if (mySplit && Number(mySplit.amount_owed) > 0) {
                    const remaining =
                      mySplit.status === 'approved'
                        ? Number(mySplit.amount_owed)
                        : getSplitRemainingAmount(mySplit);
                    items.push({
                      expense: exp,
                      kind: 'you_owe',
                      amount: remaining,
                      originalAmount: Number(mySplit.amount_owed),
                      amountPaid: Number(mySplit.amount_paid ?? 0),
                      status: mySplit.status,
                    });
                  }
                } else if (exp.paid_by === currentUserId) {
                  const theirSplit = exp.splits.find(
                    (s) => s.user_id === breakdownTarget.userId
                  );
                  if (theirSplit && Number(theirSplit.amount_owed) > 0) {
                    const remaining =
                      theirSplit.status === 'approved'
                        ? Number(theirSplit.amount_owed)
                        : getSplitRemainingAmount(theirSplit);
                    items.push({
                      expense: exp,
                      kind: 'owed_to_you',
                      amount: remaining,
                      originalAmount: Number(theirSplit.amount_owed),
                      amountPaid: Number(theirSplit.amount_paid ?? 0),
                      status: theirSplit.status,
                    });
                  }
                }
              }
              return items;
            };

            const unsettledItems = collectItems(unsettledExpenses).filter(
              (i) => i.status !== 'approved' && i.amount > 0.001
            );
            const settledItems = collectItems(settledBreakdownItems);
            const visibleItems = showSettledInBreakdown
              ? [...unsettledItems, ...settledItems]
              : unsettledItems;

            const totalYouOwe = unsettledItems
              .filter((i) => i.kind === 'you_owe')
              .reduce((sum, i) => sum + i.amount, 0);
            const totalOwedToYou = unsettledItems
              .filter((i) => i.kind === 'owed_to_you')
              .reduce((sum, i) => sum + i.amount, 0);

            const pairwisePartials = partialPayments.filter(
              (p) =>
                (p.from_user_id === currentUserId && p.to_user_id === breakdownTarget.userId) ||
                (p.from_user_id === breakdownTarget.userId && p.to_user_id === currentUserId)
            );
            const breakdownRemainingPayable =
              breakdownTarget.direction === 'owe'
                ? getRemainingPayableToUser(breakdownTarget.userId, breakdownTarget.netAmount)
                : 0;

            return (
              <>
                <DialogHeader>
                  <DialogTitle className="flex items-center gap-2 text-base text-on-surface">
                    <ListOrdered className="w-4 h-4 text-primary" />
                    Expense Breakdown with {targetName}
                  </DialogTitle>
                  <DialogDescription className="text-on-surface-variant">
                    {breakdownTarget.direction === 'owe'
                      ? `Net amount you owe ${targetName.split(' ')[0]}: ${formatCurrency(breakdownTarget.netAmount)}`
                      : `Net amount ${targetName.split(' ')[0]} owes you: ${formatCurrency(breakdownTarget.netAmount)}`}
                  </DialogDescription>
                </DialogHeader>

                <div className="flex-1 overflow-y-auto space-y-2 pr-1 my-1">
                  {visibleItems.length === 0 ? (
                    <div className="text-center py-8 text-xs sm:text-sm text-on-surface-variant">
                      No unsettled expenses found with {targetName}.
                    </div>
                  ) : (
                    visibleItems.map((item) => {
                      const isOwe = item.kind === 'you_owe';
                      return (
                        <Link
                          key={`${item.expense.id}-${item.kind}`}
                          href={`/expenses/${item.expense.id}`}
                          prefetch={false}
                          onClick={() => setBreakdownTarget(null)}
                          className="flex items-center justify-between gap-3 p-3 rounded-sm border border-outline-variant bg-surface-container-lowest hover:bg-surface-container-low hover:border-outline transition-colors duration-state-change ease-state-change"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="font-medium text-xs sm:text-sm text-on-surface truncate flex items-center gap-1.5">
                              <span className="truncate">{item.expense.title}</span>
                              <ExternalLink className="w-3 h-3 text-on-surface-variant shrink-0" />
                            </div>
                            <div className="text-[11px] text-on-surface-variant mt-0.5 flex items-center gap-1.5 flex-wrap">
                              <span className="font-mono">{format(new Date(item.expense.date), 'MMM d, yyyy')}</span>
                              <span>·</span>
                              <span>
                                {isOwe
                                  ? `${targetName.split(' ')[0]} paid ${formatCurrency(item.expense.total_amount)}`
                                  : `You paid ${formatCurrency(item.expense.total_amount)}`}
                              </span>
                              {item.status !== 'approved' && item.amountPaid > 0.005 && (
                                <>
                                  <span>·</span>
                                  <span className="text-secondary font-mono">
                                    {formatCurrency(item.amountPaid)} of {formatCurrency(item.originalAmount)} paid
                                  </span>
                                </>
                              )}
                            </div>
                          </div>

                          <div className="text-right shrink-0 space-y-1">
                            <div
                              className={cn(
                                'font-mono text-xs sm:text-sm font-semibold tabular-nums',
                                item.status === 'approved'
                                  ? 'text-on-surface-variant line-through'
                                  : isOwe
                                    ? 'text-error'
                                    : 'text-secondary'
                              )}
                            >
                              {isOwe ? '-' : '+'}
                              {formatCurrency(item.amount)}
                            </div>
                            <div>{getStatusBadge(item.status)}</div>
                          </div>
                        </Link>
                      );
                    })
                  )}

                  {pairwisePartials.length > 0 && (
                    <div className="pt-2 space-y-1.5">
                      <p className="text-[11px] font-medium uppercase tracking-wider text-on-surface-variant px-0.5">
                        Partial Payments
                      </p>
                      {pairwisePartials.slice(0, 10).map((p) => {
                        const iPaid = p.from_user_id === currentUserId;
                        const canApproveThis = !iPaid && p.status === 'paid';
                        const canCancelThis = iPaid && p.status === 'paid';
                        return (
                          <div
                            key={p.id}
                            className="flex items-center justify-between gap-2.5 px-3 py-2 rounded-sm border border-outline-variant bg-surface-container-low/70 text-xs"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <Coins className="w-3.5 h-3.5 text-primary shrink-0" />
                                <span className="font-medium text-on-surface">
                                  {iPaid ? 'You paid' : `${targetName.split(' ')[0]} paid`}
                                </span>
                                <span className="font-mono font-semibold text-on-surface tabular-nums">
                                  {formatCurrency(p.amount)}
                                </span>
                                <span className="font-mono text-[11px] text-on-surface-variant">
                                  · {format(new Date(p.created_at), 'MMM d')}
                                </span>
                              </div>
                              {p.note && (
                                <p className="text-[11px] text-on-surface-variant truncate mt-0.5 pl-5">
                                  {p.note}
                                </p>
                              )}
                            </div>

                            <div className="flex items-center gap-1.5 shrink-0">
                              {p.status === 'approved' && (
                                <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium bg-secondary-container text-on-secondary-container">
                                  Approved
                                </span>
                              )}
                              {p.status === 'rejected' && (
                                <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium bg-error-container text-on-error-container">
                                  Rejected
                                </span>
                              )}
                              {p.status === 'paid' && !canApproveThis && (
                                <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium bg-warning-container text-on-warning-container">
                                  Awaiting
                                </span>
                              )}
                              {canCancelThis && (
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="sm"
                                  disabled={loadingPartialId === p.id}
                                  onClick={() => handleCancelPartialPayment(p)}
                                  className="h-6 px-1.5 text-[11px] text-error hover:bg-error-container/60"
                                  title="Cancel awaiting payment"
                                >
                                  {loadingPartialId === p.id ? (
                                    <Loader2 className="w-3 h-3 animate-spin" />
                                  ) : (
                                    <X className="w-3 h-3" />
                                  )}
                                </Button>
                              )}
                              {canApproveThis && (
                                <>
                                  <Button
                                    type="button"
                                    size="sm"
                                    disabled={loadingPartialId === p.id}
                                    onClick={() => handleApprovePartialPayment(p)}
                                    className="h-6 px-2 text-[11px] rounded-sm bg-secondary text-on-secondary hover:opacity-90 gap-1"
                                  >
                                    <Check className="w-3 h-3" />
                                    Approve
                                  </Button>
                                  <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    disabled={loadingPartialId === p.id}
                                    onClick={() => handleRejectPartialPayment(p)}
                                    className="h-6 w-6 p-0 rounded-sm bg-surface-container-lowest border-outline-variant text-error hover:bg-error-container/60"
                                    title="Reject partial payment"
                                  >
                                    <X className="w-3 h-3" />
                                  </Button>
                                </>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                <div className="flex justify-center pt-1">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={loadingSettledBreakdown}
                    onClick={() => handleToggleSettledBreakdown(breakdownTarget.userId)}
                    className="text-xs text-on-surface-variant hover:text-on-surface h-7"
                  >
                    {loadingSettledBreakdown ? (
                      <>
                        <Loader2 className="w-3 h-3 mr-1.5 animate-spin" />
                        Loading settled expenses...
                      </>
                    ) : showSettledInBreakdown ? (
                      'Hide settled expenses'
                    ) : (
                      'Load settled expenses'
                    )}
                  </Button>
                </div>

                {/* Summary Footer */}
                <div className="border-t border-outline-variant pt-3 mt-1 space-y-1.5 text-xs sm:text-sm">
                  {totalOwedToYou > 0 && (
                    <div className="flex items-center justify-between text-on-surface-variant">
                      <span>{targetName.split(' ')[0]} owes you (unsettled)</span>
                      <span className="font-mono font-semibold text-secondary tabular-nums">
                        +{formatCurrency(totalOwedToYou)}
                      </span>
                    </div>
                  )}
                  {totalYouOwe > 0 && (
                    <div className="flex items-center justify-between text-on-surface-variant">
                      <span>You owe {targetName.split(' ')[0]} (unsettled)</span>
                      <span className="font-mono font-semibold text-error tabular-nums">
                        -{formatCurrency(totalYouOwe)}
                      </span>
                    </div>
                  )}
                  <div className="flex items-center justify-between font-semibold text-on-surface pt-1.5 border-t border-outline-variant">
                    <span>
                      {breakdownTarget.direction === 'owe'
                        ? `Net you owe ${targetName.split(' ')[0]}`
                        : `Net owed to you by ${targetName.split(' ')[0]}`}
                    </span>
                    <span
                      className={cn(
                        'font-mono tabular-nums',
                        breakdownTarget.direction === 'owe'
                          ? 'text-error'
                          : 'text-secondary'
                      )}
                    >
                      {formatCurrency(breakdownTarget.netAmount)}
                    </span>
                  </div>

                  {breakdownTarget.direction === 'owe' && (
                    <div className="pt-2 flex items-center justify-end gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="text-xs gap-1.5 rounded-sm border-outline-variant bg-surface-container-lowest"
                        onClick={() => {
                          setBreakdownTarget(null);
                          setQrDialogData({
                            payerName: targetName,
                            payerAvatarUrl: targetUser?.avatar_url ?? null,
                            bankQr: targetUser?.bank_qr,
                            isCurrentUser: false,
                            amount:
                              breakdownRemainingPayable > 0.005
                                ? breakdownRemainingPayable
                                : breakdownTarget.netAmount,
                          });
                        }}
                      >
                        <QrCode className="w-3.5 h-3.5" />
                        Show {targetName.split(' ')[0]}&apos;s QR
                      </Button>
                      {breakdownRemainingPayable > 0.005 && (
                        <Button
                          type="button"
                          size="sm"
                          className="text-xs gap-1.5 rounded-sm bg-primary text-on-primary hover:opacity-90"
                          onClick={() => {
                            const toUserId = breakdownTarget.userId;
                            const totalOwed = breakdownTarget.netAmount;
                            setBreakdownTarget(null);
                            setPartialPayTarget({ toUserId, totalOwed });
                          }}
                        >
                          <Coins className="w-3.5 h-3.5" />
                          Pay Part
                        </Button>
                      )}
                    </div>
                  )}
                </div>
              </>
            );
          })()}
        </DialogContent>
      </Dialog>

      {/* Partial Payment Dialog */}
      {partialPayTarget && (() => {
        const liveDebt = myDebts.find((d) => d.toUserId === partialPayTarget.toUserId);
        const totalOwed = liveDebt?.amount ?? partialPayTarget.totalOwed;
        const recipient = group.members.find(
          (m) => m.user_id === partialPayTarget.toUserId
        )?.user;
        const recipientName = recipient?.name ?? getUserName(partialPayTarget.toUserId);
        const pendingPayments = getPendingPartialsBetween(
          currentUserId,
          partialPayTarget.toUserId
        );
        const pendingPartialTotal =
          Math.round(
            pendingPayments.reduce((sum, p) => sum + Number(p.amount), 0) * 100
          ) / 100;
        const awaitingSplits = getAwaitingSplitsAmountToUser(partialPayTarget.toUserId);
        const awaitingAmount =
          Math.round((pendingPartialTotal + awaitingSplits) * 100) / 100;
        const remainingPayable = getRemainingPayableToUser(
          partialPayTarget.toUserId,
          totalOwed
        );

        return (
          <PartialPaymentModal
            open={Boolean(partialPayTarget)}
            onOpenChange={(open) => !open && setPartialPayTarget(null)}
            groupId={group.id}
            recipient={recipient}
            recipientName={recipientName}
            toUserId={partialPayTarget.toUserId}
            totalOwed={totalOwed}
            awaitingAmount={awaitingAmount}
            remainingPayable={remainingPayable}
            pendingPayments={pendingPayments}
            onShowQr={(qrAmount) => {
              setQrDialogData({
                payerName: recipientName,
                payerAvatarUrl: recipient?.avatar_url ?? null,
                bankQr: recipient?.bank_qr,
                isCurrentUser: false,
                amount: qrAmount,
              });
            }}
            onSuccess={() => router.refresh()}
          />
        );
      })()}
    </div>
  );
}
