"use client";

import Link from "next/link";
import { format } from "date-fns";
import type {
  GroupWithMembers,
  ExpenseWithDetails,
  UserNetBalance,
  User,
} from "@/lib/types";
import { formatCurrency, getSplitRemainingAmount } from "@/lib/services/balances";
import { Card, CardContent } from "@/components/ui/card";
import { CreateGroupModal } from "@/components/groups/create-group-modal";
import {
  TrendingUp,
  TrendingDown,
  Wallet,
  Users,
  ArrowRight,
  Receipt,
  Clock,
  BarChart3,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { PushNotificationSetup } from "@/components/push-notification/push-notification-setup";
import { McpReleaseBanner } from "@/components/mcp/mcp-release-banner";

interface Props {
  user: User;
  groups: GroupWithMembers[];
  recentExpenses: ExpenseWithDetails[];
  myBalance: UserNetBalance | null;
}

export function DashboardClient({
  user,
  groups,
  recentExpenses,
  myBalance,
}: Props) {
  const totalOwed = myBalance?.totalOwed ?? 0;
  const totalToReceive = myBalance?.totalToReceive ?? 0;
  const netBalance = myBalance?.netBalance ?? 0;

  const greeting = () => {
    const hour = new Date().getHours();
    if (hour < 12) return "Good morning";
    if (hour < 18) return "Good afternoon";
    return "Good evening";
  };

  return (
    <>
      <PushNotificationSetup />
      <div className="max-w-5xl mx-auto px-5 py-6 lg:px-8 lg:py-8 space-y-6 w-full">
        {/* Page Header */}
        <header className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="flex flex-col gap-1 min-w-0">
            <h1 className="font-headline text-[26px] font-semibold leading-[32px] tracking-[-0.4px] text-on-surface text-balance">
              {greeting()}, {user.name.split(" ")[0]}
            </h1>
            <p className="text-sm text-on-surface-variant">
              Here&apos;s an overview of your shared expenses
            </p>
          </div>
          <div className="shrink-0">
            <CreateGroupModal />
          </div>
        </header>

        {/* MCP Server Release Announcement */}
        <McpReleaseBanner />

        {/* 3-Column Balance Strip */}
        <section aria-label="Balance summary" className="grid grid-cols-1 md:grid-cols-3 gap-4 items-stretch">
          <article className="h-full bg-surface-container-lowest border border-outline-variant rounded p-5 flex flex-col justify-between gap-3">
            <header className="flex items-center justify-between gap-2">
              <h2 className="text-[13px] text-on-surface-variant">You Owe</h2>
              <span className="inline-flex items-center justify-center w-8 h-8 rounded-sm bg-error-container text-on-error-container">
                <TrendingDown className="w-4 h-4" />
              </span>
            </header>
            <div className="flex flex-col gap-1">
              <p className="font-mono text-[28px] font-semibold leading-[34px] tracking-[-0.5px] text-error tabular-nums">
                {formatCurrency(totalOwed)}
              </p>
              <p className="text-[13px] text-on-surface-variant">
                pending payments
              </p>
            </div>
          </article>

          <article className="h-full bg-surface-container-lowest border border-outline-variant rounded p-5 flex flex-col justify-between gap-3">
            <header className="flex items-center justify-between gap-2">
              <h2 className="text-[13px] text-on-surface-variant">You&apos;re Owed</h2>
              <span className="inline-flex items-center justify-center w-8 h-8 rounded-sm bg-secondary-container text-on-secondary-container">
                <TrendingUp className="w-4 h-4" />
              </span>
            </header>
            <div className="flex flex-col gap-1">
              <p className="font-mono text-[28px] font-semibold leading-[34px] tracking-[-0.5px] text-secondary tabular-nums">
                {formatCurrency(totalToReceive)}
              </p>
              <p className="text-[13px] text-on-surface-variant">to collect</p>
            </div>
          </article>

          <article
            className={cn(
              "h-full border border-outline-variant rounded p-5 flex flex-col justify-between gap-3",
              netBalance > 0
                ? "bg-secondary-container"
                : netBalance < 0
                  ? "bg-error-container"
                  : "bg-surface-container-low",
            )}
          >
            <header className="flex items-center justify-between gap-2">
              <h2
                className={cn(
                  "text-[13px]",
                  netBalance > 0
                    ? "text-on-secondary-container"
                    : netBalance < 0
                      ? "text-on-error-container"
                      : "text-on-surface-variant",
                )}
              >
                Net Balance
              </h2>
              <span
                className={cn(
                  "inline-flex items-center justify-center w-8 h-8 rounded-sm bg-surface-container-lowest",
                  netBalance > 0
                    ? "text-secondary"
                    : netBalance < 0
                      ? "text-error"
                      : "text-on-surface-variant",
                )}
              >
                <Wallet className="w-4 h-4" />
              </span>
            </header>
            <div className="flex flex-col gap-1">
              <p
                className={cn(
                  "font-mono text-[28px] font-semibold leading-[34px] tracking-[-0.5px] tabular-nums",
                  netBalance > 0
                    ? "text-on-secondary-container"
                    : netBalance < 0
                      ? "text-on-error-container"
                      : "text-on-surface",
                )}
              >
                {netBalance > 0 ? "+" : ""}
                {formatCurrency(netBalance)}
              </p>
              <p
                className={cn(
                  "text-[13px]",
                  netBalance > 0
                    ? "text-on-secondary-container"
                    : netBalance < 0
                      ? "text-on-error-container"
                      : "text-on-surface-variant",
                )}
              >
                {netBalance > 0
                  ? "overall to receive"
                  : netBalance < 0
                    ? "overall to settle"
                    : "all settled up"}
              </p>
            </div>
          </article>
        </section>

        {/* Compact Analytics Banner */}
        <Link href="/dashboard/expenses" className="block group">
          <div className="bg-primary-container border border-outline-variant rounded p-4 flex items-center justify-between gap-4 hover:border-primary transition-colors duration-state-change ease-state-change cursor-pointer">
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="w-10 h-10 rounded-sm bg-surface-container-lowest text-primary flex items-center justify-center shrink-0">
                <BarChart3 className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <h2 className="text-base font-semibold text-on-primary-container">
                  Monthly Expense Analytics
                </h2>
                <p className="text-[13px] text-on-primary-container/90 truncate">
                  View trends, charts &amp; detailed breakdown of your spending
                </p>
              </div>
            </div>
            <ArrowRight className="w-4 h-4 text-on-primary-container group-hover:translate-x-0.5 transition-transform duration-state-change ease-state-change shrink-0" />
          </div>
        </Link>

        {/* Two-Column Workspace: Groups (5 cols) + Recent Expenses (7 cols) */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Your Groups */}
          <section aria-labelledby="groups-heading" className="lg:col-span-5 flex flex-col gap-3">
            <div className="flex items-center justify-between">
              <h2
                id="groups-heading"
                className="font-headline text-[20px] font-semibold leading-[28px] tracking-[-0.2px] text-on-surface"
              >
                Your Groups
              </h2>
              <Link
                href="/groups"
                className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
              >
                <span>View all</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            </div>

            {groups.length === 0 ? (
              <Card className="border border-dashed border-outline-variant bg-surface-container-lowest shadow-none rounded">
                <CardContent className="p-8 text-center">
                  <div className="w-11 h-11 rounded-sm bg-surface-container flex items-center justify-center mx-auto mb-3">
                    <Users className="w-5 h-5 text-on-surface-variant" />
                  </div>
                  <p className="text-on-surface font-semibold text-sm mb-1">
                    No groups yet
                  </p>
                  <p className="text-on-surface-variant text-xs mb-4 max-w-xs mx-auto">
                    Create a group to start splitting expenses with friends or roommates.
                  </p>
                  <CreateGroupModal />
                </CardContent>
              </Card>
            ) : (
              <div className="flex flex-col gap-3">
                {groups.slice(0, 5).map((group, idx) => (
                  <Link
                    key={group.id}
                    href={`/groups/${group.id}`}
                    prefetch={false}
                    className="bg-surface-container-lowest border border-outline-variant rounded p-4 flex items-center justify-between gap-3 hover:border-outline hover:-translate-y-0.5 transition-all duration-state-change ease-state-change"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className={cn(
                          "w-10 h-10 rounded-sm flex items-center justify-center shrink-0 font-headline text-base font-semibold",
                          idx === 0
                            ? "bg-primary-container text-on-primary-container"
                            : "bg-surface-container text-on-surface",
                        )}
                      >
                        {group.name[0].toUpperCase()}
                      </div>
                      <div className="min-w-0">
                        <h3 className="text-base font-semibold text-on-surface truncate">
                          {group.name}
                        </h3>
                        <p className="text-[13px] text-on-surface-variant truncate">
                          {group.members.length} member
                          {group.members.length !== 1 ? "s" : ""}
                          {group.description ? ` · ${group.description}` : ""}
                        </p>
                      </div>
                    </div>
                    <ArrowRight className="w-4 h-4 text-on-surface-variant shrink-0" />
                  </Link>
                ))}
              </div>
            )}
          </section>

          {/* Recent Expenses */}
          <section aria-labelledby="recent-heading" className="lg:col-span-7 flex flex-col gap-3">
            <div className="flex items-center justify-between">
              <h2
                id="recent-heading"
                className="font-headline text-[20px] font-semibold leading-[28px] tracking-[-0.2px] text-on-surface"
              >
                Recent Expenses
              </h2>
              {recentExpenses.length > 0 && (
                <span className="font-mono text-xs text-on-surface-variant tabular-nums">
                  {Math.min(5, recentExpenses.length)} latest
                </span>
              )}
            </div>

            {recentExpenses.length === 0 ? (
              <Card className="border border-dashed border-outline-variant bg-surface-container-lowest shadow-none rounded">
                <CardContent className="p-8 text-center">
                  <div className="w-11 h-11 rounded-sm bg-surface-container flex items-center justify-center mx-auto mb-3">
                    <Receipt className="w-5 h-5 text-on-surface-variant" />
                  </div>
                  <p className="text-on-surface font-semibold text-sm">
                    No expenses yet
                  </p>
                  <p className="text-on-surface-variant text-xs mt-1">
                    Open any group to log your first shared expense.
                  </p>
                </CardContent>
              </Card>
            ) : (
              <div className="bg-surface-container-lowest border border-outline-variant rounded divide-y divide-outline-variant">
                {recentExpenses.slice(0, 5).map((expense) => {
                  const mySplit = expense.splits.find(
                    (s) => s.user_id === user.id,
                  );
                  const iAmPayer = expense.paid_by === user.id;

                  return (
                    <Link
                      key={expense.id}
                      href={`/expenses/${expense.id}`}
                      prefetch={false}
                      className="p-4 flex items-center justify-between gap-4 hover:bg-surface-container-low transition-colors duration-state-change ease-state-change"
                    >
                      <div className="flex items-center gap-3.5 min-w-0">
                        <div className="w-9 h-9 rounded-sm bg-surface-container text-on-surface-variant flex items-center justify-center shrink-0">
                          <Receipt className="w-4 h-4" />
                        </div>
                        <div className="min-w-0">
                          <p className="text-[15px] font-semibold text-on-surface truncate">
                            {expense.title}
                          </p>
                          <div className="flex items-center gap-2 text-on-surface-variant text-[13px] flex-wrap">
                            <span className="inline-flex items-center gap-1 font-mono text-xs">
                              <Clock className="w-3 h-3" />
                              {format(new Date(expense.date), "MMM d")}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span>
                              {iAmPayer
                                ? "Paid by you"
                                : `Paid by ${expense.payer.name.split(" ")[0]}`}
                            </span>
                          </div>
                        </div>
                      </div>
                      <div className="flex flex-col items-end gap-1 shrink-0">
                        <span className="font-mono text-[15px] font-semibold text-on-surface tabular-nums">
                          {formatCurrency(expense.total_amount)}
                        </span>
                        {mySplit && !iAmPayer && (
                          <span
                            className={cn(
                              "inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium tabular-nums whitespace-nowrap",
                              mySplit.status === "approved"
                                ? "bg-secondary-container text-on-secondary-container"
                                : mySplit.status === "paid"
                                  ? "bg-warning-container text-on-warning-container"
                                  : "bg-error-container text-on-error-container",
                            )}
                          >
                            {mySplit.status === "approved"
                              ? "Settled"
                              : mySplit.status === "paid"
                                ? "Awaiting approval"
                                : `you owe ${formatCurrency(getSplitRemainingAmount(mySplit))}`}
                          </span>
                        )}
                      </div>
                    </Link>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      </div>
    </>
  );
}
