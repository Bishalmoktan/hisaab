"use client";

import Link from "next/link";
import { format } from "date-fns";
import type {
  GroupWithMembers,
  ExpenseWithDetails,
  UserNetBalance,
  User,
} from "@/lib/types";
import { formatCurrency } from "@/lib/services/balances";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { CreateGroupModal } from "@/components/groups/create-group-modal";
import {
  TrendingUp,
  TrendingDown,
  Minus,
  Users,
  ArrowRight,
  Receipt,
  Clock,
  BarChart3,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { PushNotificationSetup } from "@/components/push-notification/push-notification-setup";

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
      <div className="max-w-6xl mx-auto p-4 sm:p-6 lg:p-8 space-y-6 w-full">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="min-w-0">
            <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">
              {greeting()}, {user.name.split(" ")[0]}
            </h1>
            <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
              Overview of your active groups, balances, and recent expenses
            </p>
          </div>
          <div className="shrink-0">
            <CreateGroupModal />
          </div>
        </div>

        {/* Balance Summary Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4">
          <Card className="surface-card rounded-xl">
            <CardContent className="p-4 sm:p-5">
              <div className="flex items-center justify-between mb-3">
                <span className="text-xs font-medium text-slate-500">
                  You Owe
                </span>
                <div className="w-8 h-8 bg-rose-50 border border-rose-100 rounded-lg flex items-center justify-center">
                  <TrendingDown className="w-4 h-4 text-rose-600" />
                </div>
              </div>
              <div className="text-xl sm:text-2xl font-bold text-rose-600 tabular-nums tracking-tight">
                {formatCurrency(totalOwed)}
              </div>
              <div className="text-xs text-slate-400 mt-1">
                pending repayments
              </div>
            </CardContent>
          </Card>

          <Card className="surface-card rounded-xl">
            <CardContent className="p-4 sm:p-5">
              <div className="flex items-center justify-between mb-3">
                <span className="text-xs font-medium text-slate-500">
                  You&apos;re Owed
                </span>
                <div className="w-8 h-8 bg-emerald-50 border border-emerald-100 rounded-lg flex items-center justify-center">
                  <TrendingUp className="w-4 h-4 text-emerald-600" />
                </div>
              </div>
              <div className="text-xl sm:text-2xl font-bold text-emerald-600 tabular-nums tracking-tight">
                {formatCurrency(totalToReceive)}
              </div>
              <div className="text-xs text-slate-400 mt-1">to collect</div>
            </CardContent>
          </Card>

          <Card
            className={cn(
              "rounded-xl shadow-[0_1px_2px_rgba(15,23,42,0.04)] border",
              netBalance > 0
                ? "bg-emerald-50/50 border-emerald-200/80"
                : netBalance < 0
                  ? "bg-rose-50/50 border-rose-200/80"
                  : "bg-white border-slate-200/80",
            )}
          >
            <CardContent className="p-4 sm:p-5">
              <div className="flex items-center justify-between mb-3">
                <span className="text-xs font-medium text-slate-600">
                  Net Position
                </span>
                <div
                  className={cn(
                    "w-8 h-8 rounded-lg flex items-center justify-center border",
                    netBalance > 0
                      ? "bg-emerald-100/80 border-emerald-200 text-emerald-700"
                      : netBalance < 0
                        ? "bg-rose-100/80 border-rose-200 text-rose-700"
                        : "bg-slate-100 border-slate-200 text-slate-500",
                  )}
                >
                  {netBalance > 0 ? (
                    <TrendingUp className="w-4 h-4" />
                  ) : netBalance < 0 ? (
                    <TrendingDown className="w-4 h-4" />
                  ) : (
                    <Minus className="w-4 h-4" />
                  )}
                </div>
              </div>
              <div
                className={cn(
                  "text-xl sm:text-2xl font-bold tabular-nums tracking-tight",
                  netBalance > 0
                    ? "text-emerald-700"
                    : netBalance < 0
                      ? "text-rose-700"
                      : "text-slate-600",
                )}
              >
                {netBalance > 0 ? "+" : ""}
                {formatCurrency(netBalance)}
              </div>
              <div className="text-xs text-slate-500 mt-1">
                {netBalance > 0
                  ? "overall in your favor"
                  : netBalance < 0
                    ? "overall to settle"
                    : "all settled up"}
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Analytics Quick Strip */}
        <Link href="/dashboard/expenses" className="block group">
          <Card className="surface-card rounded-xl hover:border-blue-300 hover:shadow-md transition-all cursor-pointer">
            <CardContent className="p-4 sm:p-5">
              <div className="flex items-center justify-between gap-4">
                <div className="flex items-center gap-3.5 min-w-0">
                  <div className="w-10 h-10 bg-blue-50 border border-blue-100 rounded-xl flex items-center justify-center shrink-0">
                    <BarChart3 className="w-5 h-5 text-blue-600" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm sm:text-base font-semibold text-slate-900 group-hover:text-blue-700 transition-colors">
                      Monthly Expense Analytics
                    </p>
                    <p className="text-xs text-slate-500 truncate">
                      Explore daily spending charts, category splits, and monthly totals
                    </p>
                  </div>
                </div>
                <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-blue-600 group-hover:translate-x-0.5 transition-all shrink-0" />
              </div>
            </CardContent>
          </Card>
        </Link>

        {/* Groups & Recent Expenses Columns */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Groups */}
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base sm:text-lg font-semibold text-slate-900 tracking-tight">
                Your Groups
              </h2>
              <Link
                href="/groups"
                className="text-xs text-blue-600 hover:text-blue-700 font-semibold flex items-center gap-1 whitespace-nowrap"
              >
                View all <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            </div>

            {groups.length === 0 ? (
              <Card className="border-2 border-dashed border-slate-200 bg-white/60 shadow-none rounded-xl">
                <CardContent className="p-8 text-center">
                  <div className="w-11 h-11 rounded-xl bg-slate-100 flex items-center justify-center mx-auto mb-3">
                    <Users className="w-5 h-5 text-slate-400" />
                  </div>
                  <p className="text-slate-700 font-semibold text-sm mb-1">
                    No groups yet
                  </p>
                  <p className="text-slate-500 text-xs mb-4 max-w-xs mx-auto">
                    Create a group to start tracking shared expenses with friends or roommates.
                  </p>
                  <CreateGroupModal />
                </CardContent>
              </Card>
            ) : (
              <div className="space-y-2.5">
                {groups.slice(0, 5).map((group) => (
                  <Link key={group.id} href={`/groups/${group.id}`} className="block group">
                    <Card className="surface-card rounded-xl hover:border-slate-300 hover:shadow-md transition-all cursor-pointer">
                      <CardContent className="p-3.5 sm:p-4">
                        <div className="flex items-center justify-between gap-3">
                          <div className="flex items-center gap-3 min-w-0">
                            <div className="w-10 h-10 bg-blue-50 border border-blue-100 rounded-xl flex items-center justify-center text-sm font-bold text-blue-700 shrink-0">
                              {group.name[0].toUpperCase()}
                            </div>
                            <div className="min-w-0">
                              <div className="font-semibold text-sm text-slate-900 group-hover:text-blue-700 transition-colors truncate">
                                {group.name}
                              </div>
                              <div className="text-xs text-slate-500 mt-0.5 truncate">
                                {group.description || "Shared expense group"}
                              </div>
                            </div>
                          </div>
                          <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-blue-600 group-hover:translate-x-0.5 transition-all shrink-0" />
                        </div>
                      </CardContent>
                    </Card>
                  </Link>
                ))}
              </div>
            )}
          </div>

          {/* Recent Expenses */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-base sm:text-lg font-semibold text-slate-900 tracking-tight">
                Recent Expenses
              </h2>
            </div>

            {recentExpenses.length === 0 ? (
              <Card className="border-2 border-dashed border-slate-200 bg-white/60 shadow-none rounded-xl">
                <CardContent className="p-8 text-center">
                  <div className="w-11 h-11 rounded-xl bg-slate-100 flex items-center justify-center mx-auto mb-3">
                    <Receipt className="w-5 h-5 text-slate-400" />
                  </div>
                  <p className="text-slate-700 font-semibold text-sm">
                    No expenses yet
                  </p>
                  <p className="text-slate-500 text-xs mt-1">
                    Open any group to log your first shared expense.
                  </p>
                </CardContent>
              </Card>
            ) : (
              <div className="space-y-2.5">
                {recentExpenses.slice(0, 5).map((expense) => {
                  const mySplit = expense.splits.find(
                    (s) => s.user_id === user.id,
                  );
                  const iAmPayer = expense.paid_by === user.id;

                  return (
                    <Link key={expense.id} href={`/expenses/${expense.id}`} className="block group">
                      <Card className="surface-card rounded-xl hover:border-slate-300 hover:shadow-md transition-all cursor-pointer">
                        <CardContent className="p-3.5 sm:p-4">
                          <div className="flex items-center justify-between gap-3">
                            <div className="flex items-center gap-3 min-w-0">
                              <div className="w-9 h-9 bg-slate-100 border border-slate-200/70 rounded-xl flex items-center justify-center shrink-0">
                                <Receipt className="w-4 h-4 text-slate-500" />
                              </div>
                              <div className="min-w-0">
                                <div className="font-semibold text-sm text-slate-900 group-hover:text-blue-700 transition-colors truncate">
                                  {expense.title}
                                </div>
                                <div className="text-xs text-slate-500 flex items-center gap-1.5 mt-0.5 flex-wrap">
                                  <Clock className="w-3 h-3 shrink-0 text-slate-400" />
                                  <span>{format(new Date(expense.date), "MMM d")}</span>
                                  <span>·</span>
                                  <span>
                                    {iAmPayer
                                      ? "Paid by you"
                                      : `Paid by ${expense.payer.name.split(" ")[0]}`}
                                  </span>
                                </div>
                              </div>
                            </div>
                            <div className="text-right shrink-0 space-y-1">
                              <div className="font-bold text-slate-900 text-sm tabular-nums">
                                {formatCurrency(expense.total_amount)}
                              </div>
                              {mySplit && !iAmPayer && (
                                <Badge
                                  variant="secondary"
                                  className={cn(
                                    "text-[11px] font-semibold whitespace-nowrap",
                                    mySplit.status === "approved"
                                      ? "bg-emerald-50 text-emerald-700 border border-emerald-200/70"
                                      : mySplit.status === "paid"
                                        ? "bg-amber-50 text-amber-700 border border-amber-200/70"
                                        : "bg-rose-50 text-rose-700 border border-rose-200/70",
                                  )}
                                >
                                  {mySplit.status === "approved"
                                    ? "Settled"
                                    : mySplit.status === "paid"
                                      ? "Awaiting approval"
                                      : `Owe ${formatCurrency(Number(mySplit.amount_owed))}`}
                                </Badge>
                              )}
                            </div>
                          </div>
                        </CardContent>
                      </Card>
                    </Link>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </>
  );
}
