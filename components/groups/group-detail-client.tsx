'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useRealtimeRefresh } from '@/hooks/use-realtime-refresh';
import { useToast } from '@/hooks/use-toast';
import { format } from 'date-fns';
import type {
  GroupWithMembers,
  GroupExpensesFilter,
  GroupUnsettledExpense,
  PaginatedExpensesResult,
  UserNetBalance,
  PairwiseDebt,
} from '@/lib/types';
import { formatCurrency } from '@/lib/services/balances';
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
import {
  getGroupExpensesPaginated,
  getPairwiseSettledExpenses,
  markDebtAsPaidForUser,
  approveDebtPaymentsFromUser,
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
} from 'lucide-react';

interface Props {
  group: GroupWithMembers;
  initialExpensesPage: PaginatedExpensesResult;
  unsettledExpenses: GroupUnsettledExpense[];
  balances: UserNetBalance[];
  pairwiseDebts: PairwiseDebt[];
  currentUserId: string;
}

export function GroupDetailClient({
  group,
  initialExpensesPage,
  unsettledExpenses,
  balances,
  pairwiseDebts,
  currentUserId,
}: Props) {
  useRealtimeRefresh([
    { table: 'expenses', filter: `group_id=eq.${group.id}` },
    { table: 'expense_splits' },
  ]);

  const { toast } = useToast();
  const [loadingDebtUsers, setLoadingDebtUsers] = useState<Set<string>>(new Set());
  const [loadingOwedUsers, setLoadingOwedUsers] = useState<Set<string>>(new Set());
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
          description: `Marked ${result.count} expense${result.count !== 1 ? 's' : ''} as paid`,
        });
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
          description: `Approved ${result.count} expense${result.count !== 1 ? 's' : ''} payment${result.count !== 1 ? 's' : ''}`,
        });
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
          <Badge variant="destructive" className="text-xs bg-red-100 text-red-700">
            Pending
          </Badge>
        );
      case 'paid':
        return (
          <Badge variant="secondary" className="text-xs bg-yellow-100 text-yellow-700">
            Awaiting approval
          </Badge>
        );
      case 'approved':
        return (
          <Badge variant="secondary" className="text-xs bg-green-100 text-green-700">
            Settled
          </Badge>
        );
      default:
        return null;
    }
  };

  return (
    <div className="max-w-5xl mx-auto p-4 sm:p-6 lg:p-8 space-y-5 sm:space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3.5 min-w-0">
          <div className="w-12 h-12 sm:w-14 sm:h-14 bg-blue-50 border border-blue-100 rounded-2xl flex items-center justify-center text-blue-700 text-xl sm:text-2xl font-bold shrink-0">
            {group.name[0].toUpperCase()}
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight truncate">
                {group.name}
              </h1>
              {isAdmin && (
                <Badge variant="secondary" className="text-[11px] bg-slate-100 text-slate-600">
                  Admin
                </Badge>
              )}
            </div>
            {group.description && (
              <p className="text-xs sm:text-sm text-slate-500 mt-0.5 line-clamp-2">
                {group.description}
              </p>
            )}
            <div className="flex items-center gap-1.5 mt-1.5">
              <Users className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <span className="text-xs text-slate-500 font-medium">
                {group.members.length} member{group.members.length !== 1 ? 's' : ''}
              </span>
            </div>
          </div>
        </div>
        <Link href={`/groups/${group.id}/expenses/new`} className="shrink-0 w-full sm:w-auto">
          <Button className="gap-2 bg-blue-600 hover:bg-blue-700 w-full sm:w-auto rounded-xl shadow-sm">
            <Plus className="w-4 h-4" />
            <span>Add Expense</span>
          </Button>
        </Link>
      </div>

      {/* Balance Summary */}
      {myBalance && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <Card className="surface-card rounded-xl">
            <CardContent className="p-4">
              <div className="text-xs font-medium text-slate-500 mb-1">You Owe in Group</div>
              <div className="text-lg sm:text-xl font-bold text-rose-600 tabular-nums">
                {formatCurrency(myBalance.totalOwed)}
              </div>
            </CardContent>
          </Card>
          <Card className="surface-card rounded-xl">
            <CardContent className="p-4">
              <div className="text-xs font-medium text-slate-500 mb-1">Owed to You</div>
              <div className="text-lg sm:text-xl font-bold text-emerald-600 tabular-nums">
                {formatCurrency(myBalance.totalToReceive)}
              </div>
            </CardContent>
          </Card>
          <Card className={cn(
            'rounded-xl shadow-[0_1px_2px_rgba(15,23,42,0.04)] border',
            myBalance.netBalance > 0
              ? 'bg-emerald-50/50 border-emerald-200/80'
              : myBalance.netBalance < 0
                ? 'bg-rose-50/50 border-rose-200/80'
                : 'bg-white border-slate-200/80'
          )}>
            <CardContent className="p-4">
              <div className="text-xs font-medium text-slate-600 mb-1">Net Balance</div>
              <div className={cn(
                'text-lg sm:text-xl font-bold tabular-nums',
                myBalance.netBalance > 0 ? 'text-emerald-700' : myBalance.netBalance < 0 ? 'text-rose-700' : 'text-slate-600'
              )}>
                {myBalance.netBalance > 0 ? '+' : ''}{formatCurrency(myBalance.netBalance)}
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {/* Debts Section */}
      {(myDebts.length > 0 || owedToMe.length > 0) && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
          {myDebts.length > 0 && (
            <Card className="surface-card rounded-xl">
              <CardHeader className="pb-2.5 sm:pb-3">
                <CardTitle className="text-xs sm:text-sm font-semibold text-slate-800 flex items-center gap-2">
                  <TrendingDown className="w-4 h-4 text-rose-500" />
                  You owe
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3 pt-0">
                {myDebts.map((debt) => {
                  const status = getMyDebtStatusWithUser(debt.toUserId);
                  const recipient = group.members.find((m) => m.user_id === debt.toUserId)?.user;
                  return (
                    <div key={`${debt.fromUserId}-${debt.toUserId}`} className="flex flex-col gap-1.5 pt-2 first:pt-0 border-t first:border-t-0 border-slate-100">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0 flex-1">
                          <Avatar className="w-7 h-7 shrink-0">
                            <AvatarImage src={recipient?.avatar_url ?? undefined} />
                            <AvatarFallback className="text-xs bg-rose-100 text-rose-700 font-semibold">
                              {getUserName(debt.toUserId)[0]}
                            </AvatarFallback>
                          </Avatar>
                          <span className="text-xs sm:text-sm font-medium text-slate-800 truncate">{getUserName(debt.toUserId)}</span>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <span className="text-xs sm:text-sm font-bold text-rose-600 tabular-nums">
                            {formatCurrency(debt.amount)}
                          </span>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => openBreakdownModal(debt.toUserId, 'owe', debt.amount)}
                            className="text-xs h-7 px-2 sm:h-8 sm:px-2.5 gap-1 rounded-lg"
                            title="View expense breakdown"
                          >
                            <ListOrdered className="w-3.5 h-3.5" />
                            <span className="hidden md:inline">Breakdown</span>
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
                                amount: debt.amount,
                              });
                            }}
                            className="text-xs h-7 px-2 sm:h-8 sm:px-2.5 gap-1 rounded-lg relative"
                            title="Show Bank QR"
                          >
                            <QrCode className={cn('w-3.5 h-3.5', recipient?.bank_qr ? 'text-emerald-600' : 'text-slate-500')} />
                            <span className="hidden md:inline">QR</span>
                          </Button>
                          {status === "pending" && <Button
                            onClick={() => handleMarkAsPaidForUser(debt.toUserId)}
                            disabled={loadingDebtUsers.has(debt.toUserId)}
                            className="bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-xs h-7 px-2 sm:h-8 sm:px-2.5 rounded-lg"
                            size="sm"
                          >
                            {loadingDebtUsers.has(debt.toUserId) ? (
                              <span>...</span>
                            ) : (
                              <>
                                <span className="hidden sm:inline">Mark Paid</span>
                                <span className="sm:hidden">Paid</span>
                              </>
                            )}
                          </Button>}
                        </div>
                      </div>
                      {status && (
                        <div className="flex justify-end">
                          {getStatusBadge(status)}
                        </div>
                      )}
                    </div>
                  );
                })}
              </CardContent>
            </Card>
          )}

          {owedToMe.length > 0 && (
            <Card className="surface-card rounded-xl">
              <CardHeader className="pb-2.5 sm:pb-3">
                <CardTitle className="text-xs sm:text-sm font-semibold text-slate-800 flex items-center gap-2">
                  <TrendingUp className="w-4 h-4 text-emerald-500" />
                  Owed to you
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3 pt-0">
                {owedToMe.map((debt) => {
                  const status = getOwedToMeStatusFromUser(debt.fromUserId);
                  const shouldShowApprove = status === 'paid';
                  const debtor = group.members.find((m) => m.user_id === debt.fromUserId)?.user;
                  return (
                    <div key={`${debt.fromUserId}-${debt.toUserId}`} className="flex flex-col gap-1.5 pt-2 first:pt-0 border-t first:border-t-0 border-slate-100">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0 flex-1">
                          <Avatar className="w-7 h-7 shrink-0">
                            <AvatarImage src={debtor?.avatar_url ?? undefined} />
                            <AvatarFallback className="text-xs bg-emerald-100 text-emerald-700 font-semibold">
                              {getUserName(debt.fromUserId)[0]}
                            </AvatarFallback>
                          </Avatar>
                          <span className="text-xs sm:text-sm font-medium text-slate-800 truncate">{getUserName(debt.fromUserId)}</span>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <span className="text-xs sm:text-sm font-bold text-emerald-600 tabular-nums">
                            {formatCurrency(debt.amount)}
                          </span>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => openBreakdownModal(debt.fromUserId, 'owed', debt.amount)}
                            className="text-xs h-7 px-2 sm:h-8 sm:px-2.5 gap-1 rounded-lg"
                            title="View expense breakdown"
                          >
                            <ListOrdered className="w-3.5 h-3.5" />
                            <span className="hidden md:inline">Breakdown</span>
                          </Button>
                          {shouldShowApprove && (
                            <Button
                              onClick={() => handleApprovePaymentsFromUser(debt.fromUserId)}
                              disabled={loadingOwedUsers.has(debt.fromUserId)}
                              className="bg-emerald-600 hover:bg-emerald-700 text-xs h-7 px-2 sm:h-8 sm:px-3 rounded-lg"
                              size="sm"
                            >
                              {loadingOwedUsers.has(debt.fromUserId) ? (
                                <span>...</span>
                              ) : (
                                <>
                                  <span className="hidden sm:inline">Approve</span>
                                  <span className="sm:hidden">✓</span>
                                </>
                              )}
                            </Button>
                          )}
                        </div>
                      </div>
                      {status && (
                        <div className="flex justify-end">
                          {getStatusBadge(status)}
                        </div>
                      )}
                    </div>
                  );
                })}
              </CardContent>
            </Card>
          )}
        </div>
      )}

      {/* Tabs: Expenses | Members | Leaderboard | Balances */}
      <Tabs defaultValue="expenses" className="w-full">
        <TabsList className="bg-slate-100 w-full grid grid-cols-4">
          <TabsTrigger value="expenses" className="gap-1 sm:gap-2 text-xs sm:text-sm">
            <Receipt className="w-3 h-3 sm:w-4 sm:h-4" />
            <span className="hidden sm:inline">Expenses</span>
            <span className="sm:hidden">({initialExpensesPage.totalCount})</span>
            <span className="hidden sm:inline">({initialExpensesPage.totalCount})</span>
          </TabsTrigger>
          <TabsTrigger value="leaderboard" className="gap-1 sm:gap-2 text-xs sm:text-sm">
            <Trophy className="w-3 h-3 sm:w-4 sm:h-4" />
            <span className="hidden sm:inline">Leaderboard</span>
            <span className="sm:hidden">Board</span>
          </TabsTrigger>
          <TabsTrigger value="members" className="gap-1 sm:gap-2 text-xs sm:text-sm">
            <Users className="w-3 h-3 sm:w-4 sm:h-4" />
            <span className="hidden sm:inline">Members</span>
            <span className="sm:hidden">({group.members.length})</span>
            <span className="hidden sm:inline">({group.members.length})</span>
          </TabsTrigger>
          <TabsTrigger value="balances" className="text-xs sm:text-sm">
            <span className="hidden sm:inline">All Balances</span>
            <span className="sm:hidden">Balances</span>
          </TabsTrigger>
        </TabsList>

        {/* Expenses Tab */}
        <TabsContent value="expenses" className="mt-3 sm:mt-4 space-y-3">
          {/* Filter & Search Bar */}
          <Card className="surface-card rounded-xl">
            <CardContent className="p-3 flex flex-col sm:flex-row gap-2 sm:items-center">
              <div className="relative flex-1 min-w-0">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <Input
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  placeholder="Search expenses by title..."
                  className="pl-9 h-9 text-xs sm:text-sm"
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
                  <SelectTrigger className="h-9 text-xs sm:text-sm w-full sm:w-[155px]">
                    <SelectValue placeholder="Paid by" />
                  </SelectTrigger>
                  <SelectContent>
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
                  <SelectTrigger className="h-9 text-xs sm:text-sm w-full sm:w-[160px]">
                    <SelectValue placeholder="Status" />
                  </SelectTrigger>
                  <SelectContent>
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
                    className="h-9 px-2.5 text-xs text-slate-500 hover:text-slate-900 shrink-0"
                    title="Clear filters"
                  >
                    <X className="w-3.5 h-3.5 mr-1" />
                    Reset
                  </Button>
                )}
              </div>
            </CardContent>
          </Card>

          {loadingExpenses ? (
            <div className="flex items-center justify-center py-12 text-slate-500 gap-2 text-sm">
              <Loader2 className="w-4 h-4 animate-spin text-blue-600" />
              Loading expenses...
            </div>
          ) : expensesPage.expenses.length === 0 ? (
            <Card className="border-2 border-dashed border-slate-200 bg-transparent shadow-none">
              <CardContent className="p-6 sm:p-12 text-center">
                <Receipt className="w-8 sm:w-10 h-8 sm:h-10 text-slate-300 mx-auto mb-2 sm:mb-3" />
                <p className="text-slate-500 font-medium text-sm sm:text-base mb-1">
                  {hasActiveFilters ? 'No matching expenses found' : 'No expenses yet'}
                </p>
                <p className="text-slate-400 text-xs sm:text-sm mb-4">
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
                    className="text-sm"
                  >
                    Clear Filters
                  </Button>
                ) : (
                  <Link href={`/groups/${group.id}/expenses/new`}>
                    <Button className="bg-blue-600 hover:bg-blue-700 gap-2 text-sm">
                      <Plus className="w-4 h-4" />
                      Add First Expense
                    </Button>
                  </Link>
                )}
              </CardContent>
            </Card>
          ) : (
            <>
              <div className="space-y-2 sm:space-y-3">
                {expensesPage.expenses.map((expense) => {
                  const mySplit = expense.splits.find((s) => s.user_id === currentUserId);
                  const iAmPayer = expense.paid_by === currentUserId;
                  const pendingCount = expense.splits.filter((s) => s.status === 'pending').length;
                  const paidCount = expense.splits.filter((s) => s.status === 'paid').length;
                  const payerMember = group.members.find((m) => m.user_id === expense.paid_by)?.user;
                  const payerQr = payerMember?.bank_qr ?? expense.payer.bank_qr;

                  return (
                    <Card key={expense.id} className="surface-card rounded-xl hover:border-slate-300 hover:shadow-md transition-all">
                      <CardContent className="p-3.5 sm:p-4">
                        <Link href={`/expenses/${expense.id}`} className="block group">
                          <div className="flex items-start justify-between gap-2 sm:gap-4">
                            <div className="flex items-start gap-3 min-w-0 flex-1">
                              <div className="w-9 h-9 bg-slate-100 border border-slate-200/70 rounded-xl flex items-center justify-center shrink-0 mt-0.5">
                                <Receipt className="w-4 h-4 text-slate-500" />
                              </div>
                              <div className="min-w-0 flex-1">
                                <div className="font-semibold text-sm sm:text-base text-slate-900 group-hover:text-blue-700 transition-colors truncate">
                                  {expense.title}
                                </div>
                                <div className="text-xs text-slate-500 flex items-center gap-1.5 mt-0.5 flex-wrap">
                                  <Clock className="w-3 h-3 shrink-0 text-slate-400" />
                                  <span>{format(new Date(expense.date), 'MMM d, yyyy')}</span>
                                  <span>·</span>
                                  <span>Paid by {iAmPayer ? 'you' : expense.payer.name.split(' ')[0]}</span>
                                </div>
                              </div>
                            </div>

                            <div className="flex flex-col items-end shrink-0">
                              <div className="font-bold text-sm sm:text-base text-slate-900 tabular-nums">
                                {formatCurrency(expense.total_amount)}
                              </div>
                              <div className="flex gap-1 mt-1 flex-wrap justify-end">
                                {pendingCount > 0 && (
                                  <Badge variant="secondary" className="text-[11px] bg-rose-50 text-rose-700 border border-rose-200/70">
                                    {pendingCount} pending
                                  </Badge>
                                )}
                                {paidCount > 0 && (
                                  <Badge variant="secondary" className="text-[11px] bg-amber-50 text-amber-700 border border-amber-200/70">
                                    {paidCount} awaiting
                                  </Badge>
                                )}
                              </div>
                            </div>
                          </div>
                        </Link>

                        <div className="mt-2.5 sm:mt-3 pt-2.5 sm:pt-3 border-t border-slate-100 flex items-center justify-between gap-2 text-xs sm:text-sm">
                          {mySplit && !iAmPayer ? (
                            <div className="flex items-center gap-2 min-w-0 flex-wrap">
                              <span className="text-slate-500">Your share:</span>
                              <span className="font-semibold tabular-nums">{formatCurrency(Number(mySplit.amount_owed))}</span>
                              <Badge
                                variant="secondary"
                                className={cn(
                                  'text-[11px]',
                                  mySplit.status === 'approved'
                                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-200/70'
                                    : mySplit.status === 'paid'
                                      ? 'bg-amber-50 text-amber-700 border border-amber-200/70'
                                      : 'bg-rose-50 text-rose-700 border border-rose-200/70',
                                )}
                              >
                                {mySplit.status === 'approved' ? 'Settled' :
                                 mySplit.status === 'paid' ? 'Awaiting approval' : 'Pending'}
                              </Badge>
                            </div>
                          ) : (
                            <Link
                              href={`/expenses/${expense.id}`}
                              className="text-xs text-slate-400 hover:text-blue-600 font-medium transition-colors"
                            >
                              View details →
                            </Link>
                          )}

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
                                    ? Number(mySplit.amount_owed)
                                    : undefined,
                              })
                            }
                            className="h-7 px-2.5 text-xs gap-1.5 shrink-0 rounded-lg border-slate-200 hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700"
                          >
                            <QrCode className={cn('w-3.5 h-3.5', payerQr ? 'text-emerald-600' : 'text-slate-400')} />
                            Show QR
                          </Button>
                        </div>
                      </CardContent>
                    </Card>
                  );
                })}
              </div>

              {/* Pagination Footer */}
              <div className="flex flex-col sm:flex-row items-center justify-between gap-2 pt-2 text-xs text-slate-500">
                <div>
                  Showing{' '}
                  <span className="font-semibold text-slate-700">
                    {(expensesPage.page - 1) * expensesPage.pageSize + 1}
                  </span>
                  –
                  <span className="font-semibold text-slate-700">
                    {Math.min(
                      expensesPage.page * expensesPage.pageSize,
                      expensesPage.totalCount,
                    )}
                  </span>{' '}
                  of{' '}
                  <span className="font-semibold text-slate-700">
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
                      className="h-8 px-2.5 text-xs"
                    >
                      <ChevronLeft className="w-3.5 h-3.5 mr-1" />
                      Prev
                    </Button>
                    <span className="text-xs font-medium text-slate-700 px-1">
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
                      className="h-8 px-2.5 text-xs"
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
        <TabsContent value="members" className="mt-3 sm:mt-4">
          <Card className="surface-card rounded-xl">
            <CardContent className="divide-y divide-slate-100 p-0">
              {group.members.map((member) => (
                <div key={member.id} className="flex items-center justify-between px-4 py-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <Avatar className="w-9 h-9 shrink-0">
                      <AvatarImage src={member.user.avatar_url ?? undefined} />
                      <AvatarFallback className="bg-blue-100 text-blue-700 font-semibold text-sm">
                        {member.user.name[0].toUpperCase()}
                      </AvatarFallback>
                    </Avatar>
                    <div className="min-w-0">
                      <div className="font-medium text-sm text-slate-900 flex items-center gap-2 flex-wrap">
                        <span className="truncate">{member.user.name}</span>
                        {member.user_id === currentUserId && (
                          <span className="text-xs text-slate-400 shrink-0">(you)</span>
                        )}
                      </div>
                      <div className="text-xs text-slate-400 truncate">{member.user.email}</div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {member.user.bank_qr && (
                      <Badge variant="secondary" className="text-[11px] bg-emerald-50 text-emerald-700 border border-emerald-200/70 gap-1">
                        <QrCode className="w-3 h-3" />
                        <span className="hidden sm:inline">QR</span>
                      </Badge>
                    )}
                    {member.role === 'admin' && (
                      <Badge variant="secondary" className="text-xs gap-1">
                        <Crown className="w-3 h-3" />
                        <span className="hidden sm:inline">Admin</span>
                      </Badge>
                    )}
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>

          {isAdmin && (
            <div className="mt-3 sm:mt-4">
              <InviteMemberModal groupId={group.id} />
            </div>
          )}
        </TabsContent>

        {/* Leaderboard Tab */}
        <TabsContent value="leaderboard" className="mt-3 sm:mt-4">
          <div className="space-y-3">
            <Card className="surface-card rounded-xl">
              <CardContent className="p-4 sm:p-5">
                <p className="text-sm text-slate-600 mb-4">View the complete leaderboard with detailed analytics and comparisons for this month.</p>
                <Link href={`/groups/${group.id}/leaderboard`}>
                  <Button className="w-full bg-blue-600 hover:bg-blue-700 gap-2 rounded-xl">
                    <Trophy className="w-4 h-4" />
                    View Full Leaderboard
                    <ChevronRight className="w-4 h-4" />
                  </Button>
                </Link>
              </CardContent>
            </Card>
            <p className="text-xs text-slate-400 text-center">See spending rankings, charts, and member comparisons</p>
          </div>
        </TabsContent>

        {/* All Balances Tab */}
        <TabsContent value="balances" className="mt-3 sm:mt-4">
          <Card className="surface-card rounded-xl">
            <CardHeader className="pb-2 sm:pb-4">
              <CardTitle className="text-sm sm:text-base">Balance Summary</CardTitle>
            </CardHeader>
            <CardContent className="divide-y divide-slate-100 p-0">
              {balances.map((b) => (
                <div key={b.userId} className="flex items-center justify-between px-4 py-3">
                  <div className="flex items-center gap-3">
                    <Avatar className="w-8 h-8">
                      <AvatarImage src={b.user.avatar_url ?? undefined} />
                      <AvatarFallback className="text-xs bg-blue-100 text-blue-700">
                        {b.user.name[0]}
                      </AvatarFallback>
                    </Avatar>
                    <span className="font-medium text-sm text-slate-900">
                      {b.user.name}
                      {b.userId === currentUserId && <span className="text-slate-400 ml-1 font-normal text-xs">(you)</span>}
                    </span>
                  </div>
                  <div className="text-right">
                    <div className={cn(
                      'font-semibold tabular-nums text-sm',
                      b.netBalance > 0 ? 'text-emerald-600' : b.netBalance < 0 ? 'text-rose-600' : 'text-slate-400'
                    )}>
                      {b.netBalance > 0 ? '+' : ''}{formatCurrency(b.netBalance)}
                    </div>
                    <div className="text-xs text-slate-400">
                      {b.netBalance > 0 ? 'to receive' : b.netBalance < 0 ? 'to pay' : 'settled'}
                    </div>
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      {/* Payer Bank QR Dialog */}
      <Dialog open={Boolean(qrDialogData)} onOpenChange={(open) => !open && setQrDialogData(null)}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base">
              <QrCode className="w-4 h-4 text-blue-600" />
              {qrDialogData?.isCurrentUser
                ? 'Your Bank QR Code'
                : `${qrDialogData?.payerName}'s Bank QR`}
            </DialogTitle>
            {qrDialogData?.expenseTitle && (
              <DialogDescription className="truncate">
                {qrDialogData.expenseTitle}
              </DialogDescription>
            )}
          </DialogHeader>

          {qrDialogData?.bankQr ? (
            <div className="flex flex-col items-center gap-3 py-2">
              <div className="p-3 bg-white rounded-2xl border border-slate-200 shadow-sm">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={qrDialogData.bankQr}
                  alt={`${qrDialogData.payerName} Bank QR`}
                  className="w-60 h-60 object-contain"
                />
              </div>

              {qrDialogData.amount !== undefined && (
                <div className="text-sm font-semibold text-blue-700 bg-blue-50 border border-blue-100 rounded-lg px-3 py-1.5">
                  Amount to pay: {formatCurrency(qrDialogData.amount)}
                </div>
              )}

              <p className="text-xs text-slate-500 text-center">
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
                <Button type="button" variant="outline" className="w-full text-xs">
                  <Download className="w-3.5 h-3.5 mr-1.5" />
                  Save QR Image
                </Button>
              </a>
            </div>
          ) : (
            <div className="flex flex-col items-center text-center gap-3 py-6 px-2">
              <div className="w-12 h-12 rounded-full bg-slate-100 text-slate-400 flex items-center justify-center">
                <AlertCircle className="w-6 h-6" />
              </div>
              <div className="space-y-1">
                <p className="text-sm font-semibold text-slate-900">
                  No Bank QR uploaded yet
                </p>
                <p className="text-xs text-slate-500 leading-relaxed">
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
        <DialogContent className="sm:max-w-lg max-h-[85vh] flex flex-col">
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
              status: 'pending' | 'paid' | 'approved';
            };

            const collectItems = (sourceExpenses: GroupUnsettledExpense[]): BreakdownItem[] => {
              const items: BreakdownItem[] = [];
              for (const exp of sourceExpenses) {
                if (exp.paid_by === breakdownTarget.userId) {
                  const mySplit = exp.splits.find((s) => s.user_id === currentUserId);
                  if (mySplit && Number(mySplit.amount_owed) > 0) {
                    items.push({
                      expense: exp,
                      kind: 'you_owe',
                      amount: Number(mySplit.amount_owed),
                      status: mySplit.status,
                    });
                  }
                } else if (exp.paid_by === currentUserId) {
                  const theirSplit = exp.splits.find(
                    (s) => s.user_id === breakdownTarget.userId
                  );
                  if (theirSplit && Number(theirSplit.amount_owed) > 0) {
                    items.push({
                      expense: exp,
                      kind: 'owed_to_you',
                      amount: Number(theirSplit.amount_owed),
                      status: theirSplit.status,
                    });
                  }
                }
              }
              return items;
            };

            const unsettledItems = collectItems(unsettledExpenses).filter(
              (i) => i.status !== 'approved'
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

            return (
              <>
                <DialogHeader>
                  <DialogTitle className="flex items-center gap-2 text-base">
                    <ListOrdered className="w-4 h-4 text-blue-600" />
                    Expense Breakdown with {targetName}
                  </DialogTitle>
                  <DialogDescription>
                    {breakdownTarget.direction === 'owe'
                      ? `Net amount you owe ${targetName.split(' ')[0]}: ${formatCurrency(breakdownTarget.netAmount)}`
                      : `Net amount ${targetName.split(' ')[0]} owes you: ${formatCurrency(breakdownTarget.netAmount)}`}
                  </DialogDescription>
                </DialogHeader>

                <div className="flex-1 overflow-y-auto space-y-2 pr-1 my-1">
                  {visibleItems.length === 0 ? (
                    <div className="text-center py-8 text-xs sm:text-sm text-slate-500">
                      No unsettled expenses found with {targetName}.
                    </div>
                  ) : (
                    visibleItems.map((item) => {
                      const isOwe = item.kind === 'you_owe';
                      return (
                        <Link
                          key={`${item.expense.id}-${item.kind}`}
                          href={`/expenses/${item.expense.id}`}
                          onClick={() => setBreakdownTarget(null)}
                          className="flex items-center justify-between gap-3 p-3 rounded-xl border border-slate-200/80 hover:border-blue-300 hover:bg-blue-50/30 transition-colors"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="font-medium text-xs sm:text-sm text-slate-900 truncate flex items-center gap-1.5">
                              <span className="truncate">{item.expense.title}</span>
                              <ExternalLink className="w-3 h-3 text-slate-400 shrink-0" />
                            </div>
                            <div className="text-[11px] text-slate-500 mt-0.5 flex items-center gap-1.5 flex-wrap">
                              <span>{format(new Date(item.expense.date), 'MMM d, yyyy')}</span>
                              <span>·</span>
                              <span>
                                {isOwe
                                  ? `${targetName.split(' ')[0]} paid ${formatCurrency(item.expense.total_amount)}`
                                  : `You paid ${formatCurrency(item.expense.total_amount)}`}
                              </span>
                            </div>
                          </div>

                          <div className="text-right shrink-0 space-y-1">
                            <div
                              className={cn(
                                'text-xs sm:text-sm font-bold',
                                item.status === 'approved'
                                  ? 'text-slate-400 line-through'
                                  : isOwe
                                  ? 'text-red-600'
                                  : 'text-green-600'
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
                </div>

                <div className="flex justify-center pt-1">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={loadingSettledBreakdown}
                    onClick={() => handleToggleSettledBreakdown(breakdownTarget.userId)}
                    className="text-xs text-slate-500 h-7"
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
                <div className="border-t border-slate-200 pt-3 mt-1 space-y-1.5 text-xs sm:text-sm">
                  {totalOwedToYou > 0 && (
                    <div className="flex items-center justify-between text-slate-600">
                      <span>{targetName.split(' ')[0]} owes you (unsettled)</span>
                      <span className="font-semibold text-green-600">
                        +{formatCurrency(totalOwedToYou)}
                      </span>
                    </div>
                  )}
                  {totalYouOwe > 0 && (
                    <div className="flex items-center justify-between text-slate-600">
                      <span>You owe {targetName.split(' ')[0]} (unsettled)</span>
                      <span className="font-semibold text-red-600">
                        -{formatCurrency(totalYouOwe)}
                      </span>
                    </div>
                  )}
                  <div className="flex items-center justify-between font-bold text-slate-900 pt-1.5 border-t border-slate-100">
                    <span>
                      {breakdownTarget.direction === 'owe'
                        ? `Net you owe ${targetName.split(' ')[0]}`
                        : `Net owed to you by ${targetName.split(' ')[0]}`}
                    </span>
                    <span
                      className={
                        breakdownTarget.direction === 'owe'
                          ? 'text-red-600'
                          : 'text-green-600'
                      }
                    >
                      {formatCurrency(breakdownTarget.netAmount)}
                    </span>
                  </div>

                  {breakdownTarget.direction === 'owe' && (
                    <div className="pt-2 flex justify-end">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="text-xs gap-1.5"
                        onClick={() => {
                          setBreakdownTarget(null);
                          setQrDialogData({
                            payerName: targetName,
                            payerAvatarUrl: targetUser?.avatar_url ?? null,
                            bankQr: targetUser?.bank_qr,
                            isCurrentUser: false,
                            amount: breakdownTarget.netAmount,
                          });
                        }}
                      >
                        <QrCode className="w-3.5 h-3.5" />
                        Show {targetName.split(' ')[0]}&apos;s QR
                      </Button>
                    </div>
                  )}
                </div>
              </>
            );
          })()}
        </DialogContent>
      </Dialog>
    </div>
  );
}
