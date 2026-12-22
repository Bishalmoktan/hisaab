'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useRealtimeRefresh } from '@/hooks/use-realtime-refresh';
import { format } from 'date-fns';
import type { ExpenseWithDetails } from '@/lib/types';
import { formatCurrency, getSplitRemainingAmount } from '@/lib/services/balances';
import { markSplitAsPaid, approveSplit, rejectSplit, deleteExpense } from '@/lib/services/expenses';
import { cn } from '@/lib/utils';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Calendar, Receipt, CircleCheck as CheckCircle, Circle as XCircle, Clock, Trash2, Loader as Loader2, CreditCard, QrCode, Download, Maximize2 } from 'lucide-react';
import { toast } from 'sonner';

interface Props {
  expense: ExpenseWithDetails;
  currentUserId: string;
}

const statusConfig = {
  pending: { label: 'Pending', className: 'bg-error-container text-on-error-container', icon: Clock },
  paid: { label: 'Awaiting Approval', className: 'bg-warning-container text-on-warning-container', icon: CreditCard },
  approved: { label: 'Settled', className: 'bg-secondary-container text-on-secondary-container', icon: CheckCircle },
};

export function ExpenseDetailClient({ expense, currentUserId }: Props) {
  const router = useRouter();
  const [loadingAction, setLoadingAction] = useState<string | null>(null);
  useRealtimeRefresh([{ table: 'expense_splits', filter: `expense_id=eq.${expense.id}` }]);
  const iAmPayer = expense.paid_by === currentUserId;
  const mySplit = expense.splits.find((s) => s.user_id === currentUserId);

  const totalSplits = expense.splits.reduce((sum, s) => sum + Number(s.amount_owed), 0);
  const settledAmount = expense.splits.reduce((sum, s) => {
    if (s.status === 'approved') return sum + Number(s.amount_owed);
    return sum + Number(s.amount_paid ?? 0);
  }, 0);
  const pendingAmount = expense.splits
    .filter((s) => s.status === 'pending')
    .reduce((sum, s) => sum + getSplitRemainingAmount(s), 0);
  const myRemainingAmount = mySplit ? getSplitRemainingAmount(mySplit) : 0;
  const myPaidSoFar = mySplit ? Number(mySplit.amount_paid ?? 0) : 0;

  const handleMarkPaid = async (splitId: string) => {
    setLoadingAction(`pay-${splitId}`);
    const result = await markSplitAsPaid(splitId, expense.id);
    if (!result.success) {
      toast.error(result.message || "Failed to mark as paid");
      setLoadingAction(null);
      return;
    }
    toast.success("Marked as paid! Waiting for approval.");
    router.refresh();
    setLoadingAction(null);
  };

  const handleApprove = async (splitId: string) => {
    setLoadingAction(`approve-${splitId}`);
    const result = await approveSplit(splitId, expense.id);
    if (!result.success) {
      toast.error(result.message || "Failed to approve");
      setLoadingAction(null);
      return;
    }
    toast.success("Payment approved!");
    router.refresh();
    setLoadingAction(null);
  };

  const handleReject = async (splitId: string) => {
    setLoadingAction(`reject-${splitId}`);
    const result = await rejectSplit(splitId, expense.id);
    if (!result.success) {
      toast.error(result.message || "Failed to reject");
      setLoadingAction(null);
      return;
    }
    toast.success("Payment rejected — marked as pending again");
    router.refresh();
    setLoadingAction(null);
  };

  const handleDelete = async () => {
    setLoadingAction("delete");
    const result = await deleteExpense(expense.id, expense.group_id);
    if (!result.success) {
      toast.error(result.message || "Failed to delete");
      setLoadingAction(null);
      return;
    }
    toast.success("Expense deleted");
    router.push(`/groups/${expense.group_id}`);
  };

  return (
    <div className="space-y-4 sm:space-y-6">
      {/* Expense Header */}
      <Card className="bg-surface-container-lowest border border-outline-variant rounded shadow-none">
        <CardContent className="p-5">
          <div className="flex items-start justify-between gap-3 sm:gap-4">
            <div className="flex items-start gap-3 min-w-0">
              <div className="w-10 h-10 sm:w-12 sm:h-12 bg-primary-container text-on-primary-container rounded-sm flex items-center justify-center shrink-0 mt-0.5">
                <Receipt className="w-5 h-5 sm:w-6 sm:h-6" />
              </div>
              <div className="min-w-0">
                <h1 className="font-headline text-lg sm:text-xl font-semibold text-on-surface tracking-[-0.2px] truncate">{expense.title}</h1>
                <div className="flex items-center gap-2 mt-1 text-xs sm:text-sm text-on-surface-variant flex-wrap">
                  <span className="flex items-center gap-1 font-mono text-xs">
                    <Calendar className="w-3.5 h-3.5" />
                    {format(new Date(expense.date), 'MMM d, yyyy')}
                  </span>
                </div>
              </div>
            </div>
            <div className="text-right shrink-0">
              <div className="font-mono text-xl sm:text-2xl font-semibold text-on-surface tabular-nums">
                {formatCurrency(expense.total_amount)}
              </div>
              <div className="text-xs sm:text-sm text-on-surface-variant mt-0.5">
                <span className="hidden sm:inline">Paid by </span>
                <span className="font-medium text-on-surface">
                  {iAmPayer ? 'you' : expense.payer.name.split(' ')[0]}
                </span>
              </div>
            </div>
          </div>

          {expense.notes && (
            <div className="mt-4 pt-4 border-t border-outline-variant">
              <p className="text-xs sm:text-sm text-on-surface-variant">{expense.notes}</p>
            </div>
          )}

          {/* Summary bars */}
          <div className="mt-4 pt-4 border-t border-outline-variant grid grid-cols-3 gap-2 sm:gap-4 text-center text-xs sm:text-sm">
            <div>
              <div className="font-mono font-semibold text-on-surface tabular-nums">{formatCurrency(expense.total_amount)}</div>
              <div className="text-xs text-on-surface-variant mt-0.5">Total</div>
            </div>
            <div>
              <div className="font-mono font-semibold text-secondary tabular-nums">{formatCurrency(settledAmount)}</div>
              <div className="text-xs text-on-surface-variant mt-0.5">Settled</div>
            </div>
            <div>
              <div className="font-mono font-semibold text-error tabular-nums">{formatCurrency(pendingAmount)}</div>
              <div className="text-xs text-on-surface-variant mt-0.5">Pending</div>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* My Action (if I'm not the payer and have a pending split) */}
      {mySplit && !iAmPayer && mySplit.status === 'pending' && (
        <Card className="border border-outline-variant bg-primary-container shadow-none rounded">
          <CardContent className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4">
            <div className="min-w-0">
              <div className="font-semibold text-on-primary-container flex items-center gap-2 text-sm sm:text-base">
                <CreditCard className="w-4 h-4 shrink-0" />
                {myPaidSoFar > 0.005 ? 'Remaining share:' : 'Your share:'}{' '}
                <span className="font-mono tabular-nums">{formatCurrency(myRemainingAmount)}</span>
              </div>
              <div className="text-xs sm:text-sm text-on-primary-container/80 mt-0.5">
                {myPaidSoFar > 0.005
                  ? `${formatCurrency(myPaidSoFar)} already paid of ${formatCurrency(Number(mySplit.amount_owed))} · Mark remaining as paid once sent`
                  : 'Mark as paid once you send the money'}
              </div>
            </div>
            <Button
              onClick={() => handleMarkPaid(mySplit.id)}
              disabled={loadingAction === `pay-${mySplit.id}`}
              className="shrink-0 bg-primary text-on-primary hover:opacity-90 w-full sm:w-auto text-sm rounded-sm"
            >
              {loadingAction === `pay-${mySplit.id}` ? (
                <Loader2 className="w-4 h-4 animate-spin mr-2" />
              ) : null}
              Mark Paid
            </Button>
          </CardContent>
        </Card>
      )}

      {mySplit && !iAmPayer && mySplit.status === 'paid' && (
        <Card className="border border-outline-variant bg-warning-container shadow-none rounded">
          <CardContent className="p-4">
            <div className="font-semibold text-on-warning-container flex items-center gap-2 text-sm sm:text-base">
              <Clock className="w-4 h-4 shrink-0" />
              Awaiting confirmation
            </div>
            <div className="text-xs sm:text-sm text-on-warning-container/85 mt-1">
              Your payment of <span className="font-mono tabular-nums">{formatCurrency(myRemainingAmount)}</span> is waiting for approval from {expense.payer.name.split(' ')[0]}.
            </div>
          </CardContent>
        </Card>
      )}

      {mySplit && !iAmPayer && mySplit.status === 'approved' && (
        <Card className="border border-outline-variant bg-secondary-container shadow-none rounded">
          <CardContent className="p-4">
            <div className="font-semibold text-on-secondary-container flex items-center gap-2 text-sm sm:text-base">
              <CheckCircle className="w-4 h-4 shrink-0" />
              Payment settled
            </div>
            <div className="text-xs sm:text-sm text-on-secondary-container/85 mt-1">
              Your payment of <span className="font-mono tabular-nums">{formatCurrency(Number(mySplit.amount_owed))}</span> has been approved.
            </div>
          </CardContent>
        </Card>
      )}

      {/* Payer's own share (if they are part of the splits) */}
      {mySplit && iAmPayer && (
        <Card className={cn(
          "border border-outline-variant shadow-none rounded",
          mySplit.status === 'pending' && "bg-surface-container-low",
          mySplit.status === 'paid' && "bg-warning-container",
          mySplit.status === 'approved' && "bg-secondary-container"
        )}>
          <CardContent className="p-4">
            <div className="font-semibold text-on-surface flex items-center gap-2 text-sm sm:text-base">
              <CreditCard className="w-4 h-4 shrink-0 text-primary" />
              Your responsibility: <span className="font-mono tabular-nums">{formatCurrency(Number(mySplit.amount_owed))}</span>
            </div>
            <div className="text-xs sm:text-sm text-on-surface-variant mt-1">
              {mySplit.status === 'pending' && 'You paid this full amount'}
              {mySplit.status === 'paid' && 'You paid this amount - awaiting your own approval'}
              {mySplit.status === 'approved' && 'Settled'}
            </div>
          </CardContent>
        </Card>
      )}

      {/* Payer Bank QR (shown whenever the payer has uploaded a QR code) */}
      {expense.payer?.bank_qr && (
        <Card className="bg-surface-container-lowest border border-outline-variant rounded shadow-none overflow-hidden">
          <CardHeader className="pb-2 sm:pb-3">
            <CardTitle className="text-sm sm:text-base flex items-center gap-2 text-on-surface">
              <QrCode className="w-4 h-4 text-primary" />
              {iAmPayer
                ? 'Your Payment QR Code'
                : `Pay ${expense.payer.name.split(' ')[0]} via Bank QR`}
            </CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col sm:flex-row items-center gap-4 pt-0">
            <Dialog>
              <DialogTrigger asChild>
                <button
                  type="button"
                  className="group relative p-2.5 bg-surface-container-lowest rounded border border-outline-variant hover:border-primary transition-colors duration-state-change ease-state-change shrink-0"
                  title="Click to enlarge QR code"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={expense.payer.bank_qr}
                    alt={`${expense.payer.name} Bank QR`}
                    className="w-36 h-36 sm:w-40 sm:h-40 object-contain rounded-sm"
                  />
                  <span className="absolute bottom-2 right-2 p-1 rounded-sm bg-inverse-surface text-inverse-on-surface opacity-0 group-hover:opacity-100 transition-opacity">
                    <Maximize2 className="w-3.5 h-3.5" />
                  </span>
                </button>
              </DialogTrigger>
              <DialogContent className="sm:max-w-sm bg-surface-container-lowest border-outline-variant rounded">
                <DialogHeader>
                  <DialogTitle className="flex items-center gap-2 text-base text-on-surface">
                    <QrCode className="w-4 h-4 text-primary" />
                    {expense.payer.name}&apos;s Bank QR
                  </DialogTitle>
                </DialogHeader>
                <div className="flex flex-col items-center gap-3 py-2">
                  <div className="p-3 bg-surface-container-lowest rounded border border-outline-variant">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={expense.payer.bank_qr}
                      alt={`${expense.payer.name} Bank QR`}
                      className="w-64 h-64 object-contain"
                    />
                  </div>
                  {!iAmPayer && mySplit && mySplit.status === 'pending' && (
                    <div className="font-mono text-sm font-semibold text-on-surface tabular-nums">
                      Amount due: {formatCurrency(myRemainingAmount)}
                    </div>
                  )}
                </div>
              </DialogContent>
            </Dialog>

            <div className="flex-1 text-center sm:text-left space-y-2 min-w-0">
              <div className="text-sm font-medium text-on-surface">
                {iAmPayer
                  ? 'Group members can scan this QR code to pay their share.'
                  : `Scan with your banking or wallet app to pay ${expense.payer.name}.`}
              </div>
              {!iAmPayer && mySplit && mySplit.status === 'pending' && (
                <div className="font-mono text-xs sm:text-sm font-semibold text-on-primary-container bg-primary-container border border-outline-variant rounded-sm px-3 py-1.5 inline-block tabular-nums">
                  Your pending share: {formatCurrency(myRemainingAmount)}
                </div>
              )}
              <div className="flex items-center justify-center sm:justify-start gap-2 pt-1">
                <a
                  href={expense.payer.bank_qr}
                  download={`${expense.payer.name.replace(/\s+/g, '_').toLowerCase()}_qr.png`}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <Button type="button" variant="outline" size="sm" className="text-xs rounded-sm border-outline-variant bg-surface-container-lowest hover:bg-surface-container-low">
                    <Download className="w-3.5 h-3.5 mr-1.5" />
                    Save QR
                  </Button>
                </a>
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Splits List */}
      <Card className="bg-surface-container-lowest border border-outline-variant rounded shadow-none">
        <CardHeader className="pb-2 sm:pb-4">
          <CardTitle className="text-sm sm:text-base text-on-surface">Split Breakdown</CardTitle>
        </CardHeader>
        <CardContent className="divide-y divide-outline-variant p-0">
          {expense.splits.map((split) => {
            const config = statusConfig[split.status];
            const StatusIcon = config.icon;
            const isMe = split.user_id === currentUserId;
            const isPayerApproving = iAmPayer && split.status === 'paid';

            return (
              <div key={split.id} className="px-3 sm:px-4 py-3 sm:py-4">
                <div className="flex items-start justify-between gap-2 sm:gap-4">
                  <div className="flex items-start gap-2 sm:gap-3 min-w-0 flex-1">
                    <Avatar className="w-8 sm:w-9 h-8 sm:h-9 shrink-0 mt-0.5">
                      <AvatarImage src={split.user.avatar_url ?? undefined} />
                      <AvatarFallback className="text-xs sm:text-sm bg-surface-container text-on-surface font-semibold">
                        {split.user.name[0].toUpperCase()}
                      </AvatarFallback>
                    </Avatar>
                    <div className="min-w-0">
                      <div className="font-medium text-xs sm:text-base text-on-surface flex items-center gap-1 flex-wrap">
                        <span className="truncate">{split.user.name}</span>
                        {isMe && <span className="text-xs text-on-surface-variant font-normal">(you)</span>}
                        {split.user_id === expense.paid_by && (
                          <Badge variant="secondary" className="text-xs">Payer</Badge>
                        )}
                      </div>
                      <div className="text-xs text-on-surface-variant">
                        {split.status === 'approved' && split.approved_at &&
                          `Approved ${format(new Date(split.approved_at), 'MMM d')}`}
                        {split.status === 'paid' && split.paid_at &&
                          `Paid ${format(new Date(split.paid_at), 'MMM d')} – awaiting`}
                        {split.status === 'pending' && 'Not yet paid'}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-col sm:flex-row items-end sm:items-center gap-2 sm:gap-3 shrink-0">
                    <div className="text-right">
                      <div className="font-mono font-semibold text-sm sm:text-base text-on-surface tabular-nums">
                        {split.status === 'approved'
                          ? formatCurrency(Number(split.amount_owed))
                          : formatCurrency(getSplitRemainingAmount(split))}
                      </div>
                      {split.status !== 'approved' && Number(split.amount_paid ?? 0) > 0.005 && (
                        <div className="font-mono text-[11px] text-secondary tabular-nums">
                          {formatCurrency(Number(split.amount_paid ?? 0))} of {formatCurrency(Number(split.amount_owed))} paid
                        </div>
                      )}
                      <div className={cn('inline-flex items-center gap-1 text-xs font-medium px-2 py-0.5 rounded-full mt-0.5', config.className)}>
                        <StatusIcon className="w-3 h-3" />
                        <span className="hidden sm:inline">{config.label}</span>
                        <span className="sm:hidden text-xs">{config.label.split(' ')[0]}</span>
                      </div>
                    </div>

                    {/* Payer approval actions */}
                    {isPayerApproving && (
                      <div className="flex gap-1">
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-7 sm:h-8 px-2 sm:px-3 gap-1 text-secondary border-outline-variant bg-surface-container-lowest hover:bg-secondary-container/60 text-xs rounded-sm"
                          onClick={() => handleApprove(split.id)}
                          disabled={loadingAction === `approve-${split.id}`}
                          title="Approve"
                        >
                          {loadingAction === `approve-${split.id}` ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          ) : (
                            <>
                              <CheckCircle className="w-3 h-3" />
                              <span className="hidden sm:inline">Approve</span>
                            </>
                          )}
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-7 sm:h-8 px-2 sm:px-3 gap-1 text-error border-outline-variant bg-surface-container-lowest hover:bg-error-container/60 text-xs rounded-sm"
                          onClick={() => handleReject(split.id)}
                          disabled={loadingAction === `reject-${split.id}`}
                          title="Reject"
                        >
                          {loadingAction === `reject-${split.id}` ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          ) : (
                            <>
                              <XCircle className="w-3 h-3" />
                              <span className="hidden sm:inline">Reject</span>
                            </>
                          )}
                        </Button>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </CardContent>
      </Card>

      {/* Delete Button (payer only) */}
      {iAmPayer && (
        <div className="flex justify-end">
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button variant="outline" className="gap-2 text-red-600 border-red-200 hover:bg-red-50 hover:text-red-700 text-sm">
                <Trash2 className="w-4 h-4" />
                <span className="hidden sm:inline">Delete Expense</span>
                <span className="sm:hidden">Delete</span>
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Delete this expense?</AlertDialogTitle>
                <AlertDialogDescription>
                  This will permanently delete &ldquo;{expense.title}&rdquo; and all associated splits.
                  This action cannot be undone.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancel</AlertDialogCancel>
                <AlertDialogAction
                  onClick={handleDelete}
                  className="bg-red-600 hover:bg-red-700"
                >
                  {loadingAction === 'delete' ? (
                    <Loader2 className="w-4 h-4 animate-spin mr-2" />
                  ) : null}
                  Delete
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </div>
      )}
    </div>
  );
}
