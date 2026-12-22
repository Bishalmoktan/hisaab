'use client';

import { useEffect, useState } from 'react';
import { format } from 'date-fns';
import type { PartialPayment, User } from '@/lib/types';
import { formatCurrency } from '@/lib/services/balances';
import {
  cancelPartialPayment,
  createPartialPayment,
} from '@/lib/services/expenses';
import { useToast } from '@/hooks/use-toast';
import { cn } from '@/lib/utils';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Coins,
  Clock,
  Loader2,
  QrCode,
  X,
  CheckCircle2,
} from 'lucide-react';

interface PartialPaymentModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  groupId: string;
  recipient: User | undefined;
  recipientName: string;
  toUserId: string;
  totalOwed: number;
  awaitingAmount: number;
  remainingPayable: number;
  pendingPayments: PartialPayment[];
  onShowQr?: (amount: number) => void;
  onSuccess?: () => void;
}

const QUICK_PERCENTAGES = [
  { label: '25%', ratio: 0.25 },
  { label: '50%', ratio: 0.5 },
  { label: '75%', ratio: 0.75 },
  { label: 'Full', ratio: 1 },
] as const;

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function PartialPaymentModal({
  open,
  onOpenChange,
  groupId,
  recipient,
  recipientName,
  toUserId,
  totalOwed,
  awaitingAmount,
  remainingPayable,
  pendingPayments,
  onShowQr,
  onSuccess,
}: PartialPaymentModalProps) {
  const { toast } = useToast();
  const [amountInput, setAmountInput] = useState('');
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [cancellingId, setCancellingId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setAmountInput('');
      setNote('');
      setErrorMsg(null);
    }
  }, [open, toUserId]);

  const parsedAmount = Number(amountInput);
  const hasTypedAmount = amountInput.trim() !== '';
  const isValidAmount =
    hasTypedAmount &&
    Number.isFinite(parsedAmount) &&
    parsedAmount > 0 &&
    parsedAmount <= remainingPayable + 0.01;

  const clampedPaying = isValidAmount
    ? Math.min(round2(parsedAmount), remainingPayable)
    : 0;
  const newBalanceAfterApproval = round2(
    Math.max(0, remainingPayable - clampedPaying),
  );
  const isSettlingFull = isValidAmount && newBalanceAfterApproval <= 0.005;

  const progressAwaitingPct =
    totalOwed > 0 ? Math.min(100, (awaitingAmount / totalOwed) * 100) : 0;
  const progressPayingPct =
    totalOwed > 0
      ? Math.min(100 - progressAwaitingPct, (clampedPaying / totalOwed) * 100)
      : 0;

  const firstName = recipientName.split(' ')[0];

  const handleAmountChange = (raw: string) => {
    if (raw === '' || /^\d*\.?\d{0,2}$/.test(raw)) {
      setAmountInput(raw);
      setErrorMsg(null);
    }
  };

  const handleQuickFill = (ratio: number) => {
    const val = ratio === 1 ? remainingPayable : round2(remainingPayable * ratio);
    if (val <= 0) return;
    setAmountInput(String(val));
    setErrorMsg(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!hasTypedAmount || !Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setErrorMsg('Enter an amount greater than ₹0.');
      return;
    }
    if (parsedAmount > remainingPayable + 0.01) {
      setErrorMsg(
        `Amount cannot exceed your remaining balance of ${formatCurrency(remainingPayable)}.`,
      );
      return;
    }

    setSubmitting(true);
    setErrorMsg(null);
    try {
      const result = await createPartialPayment(
        groupId,
        toUserId,
        clampedPaying,
        note,
      );
      if (result.success) {
        toast({
          title: 'Partial payment submitted',
          description: `Sent ${formatCurrency(clampedPaying)} to ${firstName}. Waiting for approval.`,
        });
        onOpenChange(false);
        onSuccess?.();
      } else {
        setErrorMsg(result.message || 'Failed to submit partial payment');
      }
    } catch {
      setErrorMsg('An unexpected error occurred. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancelPending = async (paymentId: string, amount: number) => {
    setCancellingId(paymentId);
    try {
      const result = await cancelPartialPayment(paymentId);
      if (result.success) {
        toast({
          title: 'Payment cancelled',
          description: `Cancelled awaiting partial payment of ${formatCurrency(amount)}.`,
        });
        onSuccess?.();
      } else {
        toast({
          title: 'Could not cancel',
          description: result.message || 'Failed to cancel payment',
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
      setCancellingId(null);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md bg-surface-container-lowest border-outline-variant rounded">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base text-on-surface">
            <span className="inline-flex items-center justify-center w-7 h-7 rounded-sm bg-primary-container text-on-primary-container shrink-0">
              <Coins className="w-4 h-4" />
            </span>
            <span>Partial Payment</span>
          </DialogTitle>
          <DialogDescription className="text-on-surface-variant text-xs sm:text-sm">
            Pay any part of what you owe {firstName}. Your balance reduces once approved.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          {/* Recipient & Balance Summary */}
          <div className="p-3.5 rounded-sm bg-surface-container-low border border-outline-variant space-y-2.5">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <Avatar className="w-8 h-8 shrink-0">
                  <AvatarImage src={recipient?.avatar_url ?? undefined} />
                  <AvatarFallback className="text-xs bg-error-container text-on-error-container font-medium">
                    {recipientName[0]}
                  </AvatarFallback>
                </Avatar>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-on-surface truncate">
                    {recipientName}
                  </p>
                  <p className="text-[11px] text-on-surface-variant">
                    Total owed:{' '}
                    <span className="font-mono font-medium text-error tabular-nums">
                      {formatCurrency(totalOwed)}
                    </span>
                  </p>
                </div>
              </div>

              {onShowQr && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    onShowQr(clampedPaying > 0 ? clampedPaying : remainingPayable)
                  }
                  className="h-7 px-2.5 text-xs gap-1.5 rounded-sm bg-surface-container-lowest border-outline-variant text-on-surface hover:bg-surface-container shrink-0"
                  title={`Show ${firstName}'s Bank QR`}
                >
                  <QrCode
                    className={cn(
                      'w-3.5 h-3.5',
                      recipient?.bank_qr ? 'text-secondary' : 'text-on-surface-variant',
                    )}
                  />
                  <span>QR</span>
                </Button>
              )}
            </div>

            {awaitingAmount > 0.005 && (
              <div className="pt-2 border-t border-outline-variant flex items-center justify-between text-xs">
                <span className="text-on-surface-variant flex items-center gap-1">
                  <Clock className="w-3 h-3 text-warning" />
                  Awaiting approval
                </span>
                <span className="font-mono font-medium text-warning tabular-nums">
                  {formatCurrency(awaitingAmount)}
                </span>
              </div>
            )}

            <div className="pt-2 border-t border-outline-variant flex items-center justify-between text-xs">
              <span className="text-on-surface-variant font-medium">
                Remaining payable
              </span>
              <span className="font-mono text-sm font-semibold text-on-surface tabular-nums">
                {formatCurrency(remainingPayable)}
              </span>
            </div>
          </div>

          {/* Amount Input & Quick Chips */}
          {remainingPayable > 0.005 ? (
            <>
              <div className="space-y-2">
                <Label
                  htmlFor="partial-payment-amount"
                  className="text-xs font-medium text-on-surface"
                >
                  Amount to pay
                </Label>
                <div className="relative">
                  <span className="absolute left-3.5 top-1/2 -translate-y-1/2 font-mono text-lg font-semibold text-on-surface-variant select-none">
                    ₹
                  </span>
                  <Input
                    id="partial-payment-amount"
                    type="text"
                    inputMode="decimal"
                    autoComplete="off"
                    autoFocus
                    value={amountInput}
                    onChange={(e) => handleAmountChange(e.target.value)}
                    placeholder="0.00"
                    className={cn(
                      'pl-8 pr-4 h-12 font-mono text-xl font-semibold tabular-nums rounded-sm bg-surface-container-lowest border-outline-variant text-on-surface placeholder:text-on-surface-variant/40',
                      (errorMsg ||
                        (hasTypedAmount && parsedAmount > remainingPayable + 0.01)) &&
                        'border-error focus-visible:ring-error',
                    )}
                  />
                </div>

                {/* Quick percentage fill chips */}
                <div className="grid grid-cols-4 gap-1.5">
                  {QUICK_PERCENTAGES.map(({ label, ratio }) => {
                    const chipVal =
                      ratio === 1
                        ? remainingPayable
                        : round2(remainingPayable * ratio);
                    const isSelected =
                      isValidAmount && Math.abs(clampedPaying - chipVal) < 0.01;
                    return (
                      <button
                        key={label}
                        type="button"
                        onClick={() => handleQuickFill(ratio)}
                        className={cn(
                          'h-7 px-2 rounded-sm text-xs font-medium border transition-colors duration-state-change ease-state-change',
                          isSelected
                            ? 'bg-primary-container border-primary text-on-primary-container'
                            : 'bg-surface-container-low border-outline-variant text-on-surface-variant hover:text-on-surface hover:bg-surface-container',
                        )}
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>

                {(errorMsg ||
                  (hasTypedAmount && parsedAmount > remainingPayable + 0.01)) && (
                  <p className="text-xs text-error">
                    {errorMsg ||
                      `Cannot exceed remaining balance (${formatCurrency(remainingPayable)}).`}
                  </p>
                )}
              </div>

              {/* Live Reduction Preview */}
              <div className="p-3 rounded-sm bg-surface-container-low/70 border border-outline-variant space-y-2">
                <div className="h-1.5 w-full rounded-full bg-surface-container-highest overflow-hidden flex">
                  {progressAwaitingPct > 0 && (
                    <div
                      className="h-full bg-warning transition-all duration-150"
                      style={{ width: `${progressAwaitingPct}%` }}
                    />
                  )}
                  {progressPayingPct > 0 && (
                    <div
                      className="h-full bg-secondary transition-all duration-150"
                      style={{ width: `${progressPayingPct}%` }}
                    />
                  )}
                </div>

                <div className="flex items-center justify-between text-xs gap-2">
                  <div>
                    <span className="text-on-surface-variant">Paying now</span>
                    <p className="font-mono font-semibold text-secondary tabular-nums mt-0.5">
                      {formatCurrency(clampedPaying)}
                    </p>
                  </div>
                  <div className="text-right">
                    <span className="text-on-surface-variant">
                      After approval
                    </span>
                    <p
                      className={cn(
                        'font-mono font-semibold tabular-nums mt-0.5 flex items-center justify-end gap-1',
                        isSettlingFull ? 'text-secondary' : 'text-on-surface',
                      )}
                    >
                      {isSettlingFull && <CheckCircle2 className="w-3.5 h-3.5" />}
                      {isSettlingFull
                        ? '₹0.00 (Settled)'
                        : formatCurrency(newBalanceAfterApproval)}
                    </p>
                  </div>
                </div>
              </div>

              {/* Optional Note */}
              <div className="space-y-1.5">
                <Label
                  htmlFor="partial-payment-note"
                  className="text-xs font-medium text-on-surface-variant"
                >
                  Note <span className="font-normal">(optional)</span>
                </Label>
                <Input
                  id="partial-payment-note"
                  type="text"
                  maxLength={160}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="e.g. Paid via UPI, Cash, Bank transfer"
                  className="h-9 text-sm rounded-sm bg-surface-container-lowest border-outline-variant text-on-surface placeholder:text-on-surface-variant/60"
                />
              </div>
            </>
          ) : (
            <div className="p-3 rounded-sm bg-warning-container/60 border border-outline-variant text-xs text-on-warning-container">
              Your full owed balance is already awaiting approval from {firstName}.
            </div>
          )}

          {/* Active Awaiting Partial Payments (with cancel option) */}
          {pendingPayments.length > 0 && (
            <div className="space-y-1.5 pt-1">
              <p className="text-xs font-medium text-on-surface-variant">
                Awaiting {firstName}&apos;s approval
              </p>
              <div className="space-y-1.5 max-h-32 overflow-y-auto pr-0.5">
                {pendingPayments.map((p) => (
                  <div
                    key={p.id}
                    className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-sm bg-warning-container/40 border border-outline-variant text-xs"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono font-semibold text-on-surface tabular-nums">
                          {formatCurrency(p.amount)}
                        </span>
                        <span className="text-[11px] text-on-surface-variant font-mono">
                          · {format(new Date(p.created_at), 'MMM d')}
                        </span>
                      </div>
                      {p.note && (
                        <p className="text-[11px] text-on-surface-variant truncate">
                          {p.note}
                        </p>
                      )}
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={cancellingId === p.id}
                      onClick={() => handleCancelPending(p.id, p.amount)}
                      className="h-7 px-2 text-xs text-error hover:bg-error-container/60 hover:text-on-error-container shrink-0"
                      title="Cancel awaiting payment"
                    >
                      {cancellingId === p.id ? (
                        <Loader2 className="w-3 h-3 animate-spin" />
                      ) : (
                        <>
                          <X className="w-3 h-3 mr-1" />
                          Cancel
                        </>
                      )}
                    </Button>
                  </div>
                ))}
              </div>
            </div>
          )}

          <DialogFooter className="gap-2 sm:gap-2 pt-1">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              className="rounded-sm border-outline-variant bg-surface-container-lowest text-on-surface hover:bg-surface-container-low text-xs h-9"
            >
              Close
            </Button>
            {remainingPayable > 0.005 && (
              <Button
                type="submit"
                disabled={submitting || !isValidAmount}
                className="rounded-sm bg-primary text-on-primary hover:opacity-90 disabled:opacity-50 text-xs h-9 gap-1.5"
              >
                {submitting ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    Submitting...
                  </>
                ) : (
                  <>
                    <Coins className="w-3.5 h-3.5" />
                    {isValidAmount
                      ? `Pay ${formatCurrency(clampedPaying)}`
                      : 'Submit Payment'}
                  </>
                )}
              </Button>
            )}
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
