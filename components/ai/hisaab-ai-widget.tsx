'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  Bot,
  Check,
  CheckCircle2,
  Download,
  Loader2,
  Maximize2,
  QrCode,
  Receipt,
  RotateCcw,
  Send,
  Sparkles,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import { formatCurrency } from '@/lib/services/balances';
import {
  confirmAiApprovePayment,
  confirmAiExpenseCreation,
  confirmAiPayment,
} from '@/lib/services/ai-actions';
import type {
  AiCardAction,
  AiChatMessage,
  ApprovePaymentCardAction,
  CreateExpenseCardAction,
  PaymentCardAction,
} from '@/lib/ai/types';
import { toast } from 'sonner';

interface HisaabAiWidgetProps {
  userName: string;
}

type ActionCardStatus = 'idle' | 'submitting' | 'done';

function renderInlineSegments(text: string): React.ReactNode[] {
  // Parse markdown links [label](href), **bold**, and `code` cleanly
  const pattern = /(\[[^\]]+\]\([^)]+\)|\*\*[^*]+\*\*|`[^`]+`)/g;
  const parts = text.split(pattern);

  return parts.map((part, idx) => {
    if (part.startsWith('[') && part.includes('](') && part.endsWith(')')) {
      const splitIdx = part.indexOf('](');
      const label = part.slice(1, splitIdx);
      const href = part.slice(splitIdx + 2, -1);
      if (href.startsWith('/')) {
        return (
          <Link
            key={idx}
            href={href}
            prefetch={false}
            className="text-primary underline underline-offset-2 font-medium hover:opacity-80"
          >
            {label}
          </Link>
        );
      }
      return (
        <span key={idx} className="font-medium underline">
          {label}
        </span>
      );
    }

    if (part.startsWith('**') && part.endsWith('**')) {
      return (
        <strong key={idx} className="font-semibold text-on-surface">
          {part.slice(2, -2)}
        </strong>
      );
    }

    if (part.startsWith('`') && part.endsWith('`')) {
      return (
        <code
          key={idx}
          className="px-1 py-0.5 rounded bg-surface-container text-[11px] font-mono text-on-surface"
        >
          {part.slice(1, -1)}
        </code>
      );
    }

    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

function FormattedMessage({ content }: { content: string }) {
  const lines = content.split('\n');
  return (
    <div className="space-y-1.5 text-[13px] leading-relaxed text-on-surface break-words">
      {lines.map((line, idx) => {
        const trimmed = line.trim();
        if (!trimmed) {
          return <div key={idx} className="h-1" />;
        }
        if (trimmed.startsWith('### ') || trimmed.startsWith('## ')) {
          const clean = trimmed.replace(/^#{2,3}\s+/, '');
          return (
            <div key={idx} className="font-semibold text-on-surface pt-1">
              {renderInlineSegments(clean)}
            </div>
          );
        }
        if (trimmed.startsWith('- ') || trimmed.startsWith('* ')) {
          return (
            <div key={idx} className="flex items-start gap-2 pl-0.5">
              <span className="text-primary mt-1 text-[10px]">•</span>
              <div className="flex-1 min-w-0">
                {renderInlineSegments(trimmed.slice(2))}
              </div>
            </div>
          );
        }
        return <p key={idx}>{renderInlineSegments(trimmed)}</p>;
      })}
    </div>
  );
}

function PaymentActionCard({
  action,
  status,
  onConfirm,
}: {
  action: PaymentCardAction;
  status: ActionCardStatus;
  onConfirm: () => void;
}) {
  return (
    <div className="mt-2.5 rounded-sm border border-outline-variant bg-surface-container-lowest p-3 space-y-2.5">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-on-surface">
            <QrCode className="w-3.5 h-3.5 text-primary shrink-0" />
            <span className="truncate">Pay {action.payeeName}</span>
          </div>
          <div className="text-[11px] text-on-surface-variant truncate">
            {action.groupName}
          </div>
        </div>
        {action.totalAmountOwed > 0 && (
          <div className="font-mono text-sm font-bold text-primary tabular-nums shrink-0">
            {formatCurrency(action.totalAmountOwed)}
          </div>
        )}
      </div>

      {/* Bank QR Code Preview (always on white pad for reliable camera scanning) */}
      {action.payeeBankQr ? (
        <div className="flex items-center gap-3 p-2.5 rounded-sm bg-surface-container-low border border-outline-variant">
          <Dialog>
            <DialogTrigger asChild>
              <button
                type="button"
                className="relative p-1.5 bg-white rounded-sm border border-outline-variant hover:border-primary transition-colors shrink-0 group"
                title="Enlarge Bank QR"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={action.payeeBankQr}
                  alt={`${action.payeeName} Bank QR`}
                  className="w-20 h-20 object-contain"
                />
                <span className="absolute bottom-1 right-1 p-0.5 rounded bg-inverse-surface text-inverse-on-surface opacity-0 group-hover:opacity-100 transition-opacity">
                  <Maximize2 className="w-2.5 h-2.5" />
                </span>
              </button>
            </DialogTrigger>
            <DialogContent className="sm:max-w-xs bg-surface-container-lowest border-outline-variant rounded">
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2 text-sm text-on-surface">
                  <QrCode className="w-4 h-4 text-primary" />
                  {action.payeeName}&apos;s Bank QR
                </DialogTitle>
              </DialogHeader>
              <div className="flex flex-col items-center gap-3 py-2">
                <div className="p-3 bg-white rounded border border-outline-variant">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={action.payeeBankQr}
                    alt={`${action.payeeName} Bank QR`}
                    className="w-60 h-60 object-contain"
                  />
                </div>
                {action.totalAmountOwed > 0 && (
                  <div className="font-mono text-sm font-semibold text-on-surface tabular-nums">
                    Amount due: {formatCurrency(action.totalAmountOwed)}
                  </div>
                )}
              </div>
            </DialogContent>
          </Dialog>

          <div className="min-w-0 flex-1 space-y-1.5">
            <p className="text-[11px] text-on-surface-variant leading-snug">
              Scan with your banking or wallet app to pay{' '}
              <span className="font-medium text-on-surface">{action.payeeName}</span>.
            </p>
            <a
              href={action.payeeBankQr}
              download={`${action.payeeName.replace(/\s+/g, '_').toLowerCase()}_qr.png`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-[11px] font-medium text-primary hover:underline"
            >
              <Download className="w-3 h-3" />
              Save QR image
            </a>
          </div>
        </div>
      ) : (
        <div className="px-2.5 py-2 rounded-sm bg-surface-container-low border border-outline-variant text-[11px] text-on-surface-variant">
          {action.payeeName} hasn&apos;t uploaded a Bank QR yet. Pay via cash/transfer and confirm below.
        </div>
      )}

      {/* Pending expenses list */}
      {action.expenses.length > 0 && (
        <div className="max-h-28 overflow-y-auto divide-y divide-outline-variant rounded-sm border border-outline-variant bg-surface-container-low/50">
          {action.expenses.map((item) => (
            <Link
              key={item.splitId}
              href={`/expenses/${item.expenseId}`}
              prefetch={false}
              className="flex items-center justify-between gap-2 px-2.5 py-1.5 text-[11px] hover:bg-surface-container-low transition-colors"
            >
              <span className="truncate text-on-surface">{item.title}</span>
              <span className="font-mono font-medium text-on-surface shrink-0 tabular-nums">
                {formatCurrency(item.amountOwed)}
              </span>
            </Link>
          ))}
        </div>
      )}

      {/* Confirm Button */}
      {action.pendingSplitCount > 0 && (
        status === 'done' ? (
          <div className="flex items-center gap-1.5 text-xs font-medium text-on-secondary-container bg-secondary-container px-2.5 py-1.5 rounded-sm">
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
            <span>Marked as paid — awaiting approval</span>
          </div>
        ) : (
          <Button
            type="button"
            size="sm"
            onClick={onConfirm}
            disabled={status === 'submitting'}
            className="w-full h-8 text-xs bg-primary text-on-primary hover:opacity-90 rounded-sm"
          >
            {status === 'submitting' ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin mr-1.5" />
            ) : (
              <Check className="w-3.5 h-3.5 mr-1.5" />
            )}
            Confirm &amp; Mark {action.pendingSplitCount === 1 ? 'Paid' : `${action.pendingSplitCount} Splits Paid`}
          </Button>
        )
      )}
    </div>
  );
}

function ExpenseDraftCard({
  action,
  status,
  onConfirm,
}: {
  action: CreateExpenseCardAction;
  status: ActionCardStatus;
  onConfirm: () => void;
}) {
  return (
    <div className="mt-2.5 rounded-sm border border-outline-variant bg-surface-container-lowest p-3 space-y-2.5">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-on-surface">
            <Receipt className="w-3.5 h-3.5 text-primary shrink-0" />
            <span className="truncate">{action.title}</span>
          </div>
          <div className="text-[11px] text-on-surface-variant">
            {action.groupName} · {action.date}
          </div>
        </div>
        <div className="font-mono text-sm font-bold text-on-surface tabular-nums shrink-0">
          {formatCurrency(action.totalAmount)}
        </div>
      </div>

      <div className="divide-y divide-outline-variant rounded-sm border border-outline-variant bg-surface-container-low/50 max-h-32 overflow-y-auto">
        {action.splits.map((s) => (
          <div
            key={s.userId}
            className="flex items-center justify-between gap-2 px-2.5 py-1.5 text-[11px]"
          >
            <span className="text-on-surface truncate">{s.name}</span>
            <span className="font-mono font-medium text-on-surface tabular-nums shrink-0">
              {formatCurrency(s.amountOwed)}
            </span>
          </div>
        ))}
      </div>

      {status === 'done' ? (
        <div className="flex items-center justify-between gap-2 text-xs font-medium text-on-secondary-container bg-secondary-container px-2.5 py-1.5 rounded-sm">
          <span className="inline-flex items-center gap-1.5">
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
            Expense saved
          </span>
          <Link href={`/groups/${action.groupId}`} className="underline text-[11px]">
            Open group →
          </Link>
        </div>
      ) : (
        <Button
          type="button"
          size="sm"
          onClick={onConfirm}
          disabled={status === 'submitting'}
          className="w-full h-8 text-xs bg-primary text-on-primary hover:opacity-90 rounded-sm"
        >
          {status === 'submitting' ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin mr-1.5" />
          ) : (
            <Check className="w-3.5 h-3.5 mr-1.5" />
          )}
          Confirm &amp; Add Expense
        </Button>
      )}
    </div>
  );
}

function ApprovePaymentCard({
  action,
  status,
  onConfirm,
}: {
  action: ApprovePaymentCardAction;
  status: ActionCardStatus;
  onConfirm: () => void;
}) {
  return (
    <div className="mt-2.5 rounded-sm border border-outline-variant bg-surface-container-lowest p-3 space-y-2.5">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="text-xs font-semibold text-on-surface truncate">
            Approve payment from {action.fromUserName}
          </div>
          <div className="text-[11px] text-on-surface-variant truncate">
            {action.groupName} · {action.paidSplitCount} item{action.paidSplitCount === 1 ? '' : 's'}
          </div>
        </div>
        <div className="font-mono text-sm font-bold text-secondary tabular-nums shrink-0">
          {formatCurrency(action.totalAmount)}
        </div>
      </div>

      {action.expenses.length > 0 && (
        <div className="max-h-28 overflow-y-auto divide-y divide-outline-variant rounded-sm border border-outline-variant bg-surface-container-low/50">
          {action.expenses.map((item) => (
            <div
              key={item.splitId}
              className="flex items-center justify-between gap-2 px-2.5 py-1.5 text-[11px]"
            >
              <span className="truncate text-on-surface">{item.title}</span>
              <span className="font-mono font-medium text-on-surface tabular-nums shrink-0">
                {formatCurrency(item.amountOwed)}
              </span>
            </div>
          ))}
        </div>
      )}

      {status === 'done' ? (
        <div className="flex items-center gap-1.5 text-xs font-medium text-on-secondary-container bg-secondary-container px-2.5 py-1.5 rounded-sm">
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
          <span>Payment approved</span>
        </div>
      ) : (
        <Button
          type="button"
          size="sm"
          onClick={onConfirm}
          disabled={status === 'submitting'}
          className="w-full h-8 text-xs bg-secondary text-on-secondary hover:opacity-90 rounded-sm"
        >
          {status === 'submitting' ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin mr-1.5" />
          ) : (
            <Check className="w-3.5 h-3.5 mr-1.5" />
          )}
          Confirm &amp; Approve
        </Button>
      )}
    </div>
  );
}

function sanitizeErrorText(raw?: string): string {
  if (!raw) return 'Unable to get a response right now. Please try again in a moment.';
  const looksLikeInternalDump =
    raw.includes('{"error"') ||
    raw.includes('rate_limit_exceeded') ||
    raw.includes('console.groq.com') ||
    raw.includes('org_') ||
    raw.length > 220;
  if (looksLikeInternalDump) {
    return 'Hisaab AI is temporarily busy right now. Please try again in a few seconds.';
  }
  return raw;
}

export function HisaabAiWidget({ userName }: HisaabAiWidgetProps) {
  const pathname = usePathname();
  const router = useRouter();

  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<AiChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [actionStates, setActionStates] = useState<Record<string, ActionCardStatus>>({});

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  const currentGroupId = useMemo(() => {
    const match = pathname?.match(/^\/groups\/([0-9a-fA-F-]{8,})/);
    return match ? match[1] : undefined;
  }, [pathname]);

  const starterPrompts = useMemo(
    () =>
      currentGroupId
        ? [
            'Who owes whom in this group?',
            'Minimum transfers to settle up here',
            'Show my pending payments & QR in this group',
          ]
        : [
            'Who owes me money right now?',
            'How much did I spend this month?',
            'Show pending payments I need to pay',
          ],
    [currentGroupId],
  );

  useEffect(() => {
    if (open) {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
      setTimeout(() => inputRef.current?.focus(), 60);
    }
  }, [open, messages, loading]);

  const sendMessage = async (textOverride?: string) => {
    const text = (textOverride ?? input).trim();
    if (!text || loading) return;

    const userMsg: AiChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      content: text,
    };

    const nextMessages = [...messages, userMsg];
    setMessages(nextMessages);
    if (!textOverride) setInput('');
    setLoading(true);

    try {
      const now = new Date();
      const currentDate = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

      // Exclude previously blocked off-topic/injection turns so they do not pollute future context
      const cleanHistory = nextMessages
        .filter((m) => !m.blocked)
        .map((m) => ({
          role: m.role,
          content: m.content,
        }));

      const res = await fetch('/api/ai/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: cleanHistory,
          context: {
            pathname,
            groupId: currentGroupId,
            currentDate,
          },
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        const cleanMsg = sanitizeErrorText(data?.error);
        if (res.status === 429 || res.status === 503) {
          toast.warning(cleanMsg);
          setMessages((prev) => [
            ...prev.map((m) => (m.id === userMsg.id ? { ...m, blocked: true } : m)),
            {
              id: `rl-${Date.now()}`,
              role: 'assistant',
              content: cleanMsg,
              blocked: true,
            },
          ]);
          return;
        }
        throw new Error(cleanMsg);
      }

      const isBlocked = Boolean(data.guardBlocked);
      const assistantMsg: AiChatMessage = {
        id: `a-${Date.now()}`,
        role: 'assistant',
        content: data.reply || 'Done.',
        actions: Array.isArray(data.actions) ? data.actions : undefined,
        blocked: isBlocked,
      };
      setMessages((prev) => [
        ...prev.map((m) => (isBlocked && m.id === userMsg.id ? { ...m, blocked: true } : m)),
        assistantMsg,
      ]);
    } catch (err) {
      const msg = sanitizeErrorText(err instanceof Error ? err.message : undefined);
      toast.error(msg);
      setMessages((prev) => [
        ...prev.map((m) => (m.id === userMsg.id ? { ...m, blocked: true } : m)),
        {
          id: `err-${Date.now()}`,
          role: 'assistant',
          content: msg,
          blocked: true,
        },
      ]);
    } finally {
      setLoading(false);
    }
  };

  const handleConfirmAction = async (action: AiCardAction) => {
    setActionStates((prev) => ({ ...prev, [action.id]: 'submitting' }));
    try {
      if (action.type === 'payment') {
        const res = await confirmAiPayment({
          groupId: action.groupId,
          payeeId: action.payeeId,
          expenseId: action.expenseId,
          splitId: action.splitId,
        });
        if (!res.success) {
          toast.error(res.message || 'Could not mark payment');
          setActionStates((prev) => ({ ...prev, [action.id]: 'idle' }));
          return;
        }
        toast.success(`Marked paid to ${action.payeeName}`);
      } else if (action.type === 'create_expense') {
        const res = await confirmAiExpenseCreation({
          groupId: action.groupId,
          title: action.title,
          totalAmount: action.totalAmount,
          date: action.date,
          notes: action.notes,
          splits: action.splits.map((s) => ({
            userId: s.userId,
            amountOwed: s.amountOwed,
          })),
        });
        if (!res.success) {
          toast.error(res.message || 'Could not create expense');
          setActionStates((prev) => ({ ...prev, [action.id]: 'idle' }));
          return;
        }
        toast.success(`Added "${action.title}" to ${action.groupName}`);
      } else if (action.type === 'approve_payment') {
        const res = await confirmAiApprovePayment({
          groupId: action.groupId,
          fromUserId: action.fromUserId,
        });
        if (!res.success) {
          toast.error(res.message || 'Could not approve payment');
          setActionStates((prev) => ({ ...prev, [action.id]: 'idle' }));
          return;
        }
        toast.success(`Approved payment from ${action.fromUserName}`);
      }

      setActionStates((prev) => ({ ...prev, [action.id]: 'done' }));
      router.refresh();
    } catch {
      toast.error('Action failed');
      setActionStates((prev) => ({ ...prev, [action.id]: 'idle' }));
    }
  };

  const firstName = userName.split(' ')[0] || 'there';

  return (
    <>
      {/* Floating Chat Box */}
      {open && (
        <section
          aria-label="Hisaab AI Assistant"
          className="fixed bottom-20 right-3 sm:right-5 z-50 w-[calc(100vw-1.5rem)] sm:w-[420px] h-[min(76vh,600px)] flex flex-col rounded border border-outline-variant bg-surface-container-lowest shadow-xl overflow-hidden"
        >
          {/* Header */}
          <div className="px-4 py-3 border-b border-outline-variant bg-surface-container-low flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="w-8 h-8 rounded-sm bg-primary text-on-primary flex items-center justify-center shrink-0">
                <Sparkles className="w-4 h-4" />
              </span>
              <div className="min-w-0">
                <div className="text-sm font-semibold text-on-surface flex items-center gap-1.5">
                  <span>Hisaab AI</span>
                </div>
                <div className="text-[11px] text-on-surface-variant truncate">
                  {currentGroupId
                    ? 'Context: Current Group Ledger'
                    : 'Ask about balances, spending, or pay via QR'}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              {messages.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setMessages([]);
                    setActionStates({});
                  }}
                  title="Clear conversation"
                  className="p-1.5 rounded-sm text-on-surface-variant hover:text-on-surface hover:bg-surface-container transition-colors"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
              )}
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Close Hisaab AI"
                className="p-1.5 rounded-sm text-on-surface-variant hover:text-on-surface hover:bg-surface-container transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Messages Area */}
          <div className="flex-1 overflow-y-auto p-3.5 space-y-3 bg-surface/50">
            {messages.length === 0 ? (
              <div className="space-y-4 py-2">
                <div className="p-3.5 rounded-sm border border-outline-variant bg-surface-container-lowest space-y-1.5">
                  <div className="flex items-center gap-2 text-xs font-semibold text-on-surface">
                    <Bot className="w-4 h-4 text-primary" />
                    <span>Hi {firstName}, how can I help?</span>
                  </div>
                  <p className="text-xs text-on-surface-variant leading-relaxed">
                    Ask me about who owes whom, monthly spending, group settlement plans, adding an expense, or paying a friend with their Bank QR.
                  </p>
                </div>

                <div className="space-y-1.5">
                  <div className="text-[11px] font-semibold uppercase tracking-[0.06em] text-on-surface-variant px-0.5">
                    Try asking
                  </div>
                  <div className="flex flex-col gap-1.5">
                    {starterPrompts.map((prompt) => (
                      <button
                        key={prompt}
                        type="button"
                        onClick={() => void sendMessage(prompt)}
                        className="text-left text-xs px-3 py-2 rounded-sm border border-outline-variant bg-surface-container-lowest hover:bg-surface-container-low hover:border-outline text-on-surface transition-colors"
                      >
                        {prompt}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            ) : (
              messages.map((msg) => {
                const isUser = msg.role === 'user';
                return (
                  <div
                    key={msg.id}
                    className={cn('flex flex-col', isUser ? 'items-end' : 'items-start')}
                  >
                    <div
                      className={cn(
                        'max-w-[90%] rounded-sm px-3 py-2',
                        isUser
                          ? 'bg-primary text-on-primary text-[13px]'
                          : 'bg-surface-container-low border border-outline-variant text-on-surface',
                      )}
                    >
                      {isUser ? (
                        <p className="whitespace-pre-wrap break-words leading-relaxed">
                          {msg.content}
                        </p>
                      ) : (
                        <>
                          <FormattedMessage content={msg.content} />
                          {msg.actions?.map((action) => {
                            const status = actionStates[action.id] ?? 'idle';
                            if (action.type === 'payment') {
                              return (
                                <PaymentActionCard
                                  key={action.id}
                                  action={action}
                                  status={status}
                                  onConfirm={() => void handleConfirmAction(action)}
                                />
                              );
                            }
                            if (action.type === 'create_expense') {
                              return (
                                <ExpenseDraftCard
                                  key={action.id}
                                  action={action}
                                  status={status}
                                  onConfirm={() => void handleConfirmAction(action)}
                                />
                              );
                            }
                            return (
                              <ApprovePaymentCard
                                key={action.id}
                                action={action}
                                status={status}
                                onConfirm={() => void handleConfirmAction(action)}
                              />
                            );
                          })}
                        </>
                      )}
                    </div>
                  </div>
                );
              })
            )}

            {loading && (
              <div className="flex items-start">
                <div className="inline-flex items-center gap-2 px-3 py-2 rounded-sm border border-outline-variant bg-surface-container-low text-xs text-on-surface-variant">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-primary" />
                  <span>Checking your ledger...</span>
                </div>
              </div>
            )}

            <div ref={messagesEndRef} />
          </div>

          {/* Input Composer */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void sendMessage();
            }}
            className="p-2.5 border-t border-outline-variant bg-surface-container-lowest flex items-end gap-2 shrink-0"
          >
            <textarea
              ref={inputRef}
              rows={1}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void sendMessage();
                }
              }}
              placeholder={
                currentGroupId
                  ? 'Ask about this group, pay via QR, or add expense...'
                  : 'Ask balances, monthly spend, pay via QR...'
              }
              className="flex-1 resize-none max-h-24 min-h-[36px] px-3 py-2 text-xs sm:text-[13px] rounded-sm border border-outline-variant bg-surface text-on-surface placeholder:text-on-surface-variant focus:outline-none focus:ring-1 focus:ring-primary"
            />
            <Button
              type="submit"
              size="icon"
              disabled={!input.trim() || loading}
              aria-label="Send message"
              className="h-9 w-9 shrink-0 rounded-sm bg-primary text-on-primary hover:opacity-90"
            >
              {loading ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Send className="w-4 h-4" />
              )}
            </Button>
          </form>
        </section>
      )}

      {/* Bottom-Right Floating Trigger Button */}
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-label={open ? 'Close Hisaab AI chat' : 'Open Hisaab AI chat'}
        className="fixed bottom-4 right-3 sm:bottom-5 sm:right-5 z-50 inline-flex items-center gap-2 h-11 px-4 rounded-full bg-primary text-on-primary shadow-lg hover:opacity-95 active:scale-[0.98] transition-all duration-state-change ease-state-change border border-on-primary/10"
      >
        {open ? (
          <X className="w-4 h-4 shrink-0" />
        ) : (
          <Sparkles className="w-4 h-4 shrink-0" />
        )}
        <span className="text-xs sm:text-sm font-medium">
          {open ? 'Close' : 'Ask AI'}
        </span>
      </button>
    </>
  );
}
