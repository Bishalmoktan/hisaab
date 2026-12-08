"use client";

import { useState, useMemo } from "react";
import { format, parseISO } from "date-fns";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
  ScatterChart,
  Scatter,
} from "recharts";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { formatCurrency } from "@/lib/services/balances";
import {
  Trophy,
  TrendingDown,
  DollarSign,
  Users,
  Zap,
  Target,
} from "lucide-react";
import { cn } from "@/lib/utils";

interface LeaderboardUser {
  userId: string;
  user: {
    id: string;
    name: string;
    email: string;
    avatar_url: string | null;
  };
  totalExpense: number;
  amountPaid: number;
  balance: number;
}

interface GroupLeaderboardClientProps {
  leaderboard: LeaderboardUser[];
  groupName: string;
  month: number;
  year: number;
}

export function GroupLeaderboardClient({
  leaderboard,
  groupName,
  month,
  year,
}: GroupLeaderboardClientProps) {
  const [sortBy, setSortBy] = useState<"least" | "most" | "balance">("least");

  const sortedData = useMemo(() => {
    const data = [...leaderboard];
    if (sortBy === "least") {
      return data.sort((a, b) => a.totalExpense - b.totalExpense);
    } else if (sortBy === "most") {
      return data.sort((a, b) => b.totalExpense - a.totalExpense);
    } else {
      return data.sort((a, b) => b.balance - a.balance);
    }
  }, [leaderboard, sortBy]);

  const chartData = sortedData.map((user, idx) => ({
    rank: idx + 1,
    name: user.user.name.split(" ")[0],
    expense: user.totalExpense,
    paid: user.amountPaid,
    balance: user.balance,
  }));

  const stats = useMemo(() => {
    const totalExpenses = leaderboard.reduce(
      (sum, u) => sum + u.totalExpense,
      0
    );
    const avgExpense = totalExpenses / Math.max(leaderboard.length, 1);
    const highestSpender = leaderboard.reduce((max, u) =>
      u.totalExpense > max.totalExpense ? u : max
    );
    const lowestSpender = leaderboard.reduce((min, u) =>
      u.totalExpense < min.totalExpense ? u : min
    );

    return {
      totalExpenses,
      avgExpense,
      highestSpender,
      lowestSpender,
    };
  }, [leaderboard]);

  const getMedalColor = (rank: number) => {
    if (rank === 1) return "text-warning";
    if (rank === 2) return "text-on-surface-variant";
    if (rank === 3) return "text-primary";
    return "text-on-surface-variant";
  };

  const getMedalIcon = (rank: number) => {
    if (rank === 1) return "🥇";
    if (rank === 2) return "🥈";
    if (rank === 3) return "🥉";
    return rank.toString();
  };

  return (
    <div className="space-y-6 w-full">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="font-headline text-2xl font-bold text-on-surface">Group Leaderboard</h2>
          <p className="text-sm text-on-surface-variant">
            {groupName} • {format(new Date(year, month - 1), "MMMM yyyy")}
          </p>
        </div>
        <Select value={sortBy} onValueChange={(v) => setSortBy(v as "least" | "most" | "balance")}>
          <SelectTrigger className="w-[160px]">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="least">Least Spent ⬆️</SelectItem>
            <SelectItem value="most">Most Spent ⬇️</SelectItem>
            <SelectItem value="balance">By Balance</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {/* Stats Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card className="bg-surface-container-lowest border border-outline-variant rounded shadow-none">
          <CardContent className="p-4">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-medium text-on-surface-variant">
                Total Group Expense
              </span>
              <div className="w-8 h-8 bg-primary-container rounded-sm flex items-center justify-center">
                <DollarSign className="w-4 h-4 text-on-primary-container" />
              </div>
            </div>
            <div className="font-mono text-2xl font-bold text-on-surface tabular-nums">
              {formatCurrency(stats.totalExpenses)}
            </div>
            <div className="text-xs text-on-surface-variant mt-1">
              {leaderboard.length} members
            </div>
          </CardContent>
        </Card>

        <Card className="bg-surface-container-lowest border border-outline-variant rounded shadow-none">
          <CardContent className="p-4">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-medium text-on-surface-variant">Average Spend</span>
              <div className="w-8 h-8 bg-tertiary-container rounded-sm flex items-center justify-center">
                <Target className="w-4 h-4 text-on-tertiary-container" />
              </div>
            </div>
            <div className="font-mono text-2xl font-bold text-on-surface tabular-nums">
              {formatCurrency(stats.avgExpense)}
            </div>
            <div className="text-xs text-on-surface-variant mt-1">per person</div>
          </CardContent>
        </Card>

        <Card className="bg-surface-container-lowest border border-outline-variant rounded shadow-none">
          <CardContent className="p-4">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-medium text-on-surface-variant">
                Most Spent
              </span>
              <div className="w-8 h-8 bg-error-container rounded-sm flex items-center justify-center">
                <TrendingDown className="w-4 h-4 text-on-error-container" />
              </div>
            </div>
            <div className="text-sm font-bold text-on-surface truncate">
              {stats.highestSpender.user.name}
            </div>
            <div className="font-mono text-xs text-on-surface-variant mt-1 tabular-nums">
              {formatCurrency(stats.highestSpender.totalExpense)}
            </div>
          </CardContent>
        </Card>

        <Card className="bg-surface-container-lowest border border-outline-variant rounded shadow-none">
          <CardContent className="p-4">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-medium text-on-surface-variant">
                Least Spent 🎯
              </span>
              <div className="w-8 h-8 bg-secondary-container rounded-sm flex items-center justify-center">
                <Zap className="w-4 h-4 text-on-secondary-container" />
              </div>
            </div>
            <div className="text-sm font-bold text-on-surface truncate">
              {stats.lowestSpender.user.name}
            </div>
            <div className="font-mono text-xs text-on-surface-variant mt-1 tabular-nums">
              {formatCurrency(stats.lowestSpender.totalExpense)}
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Bar Chart */}
      <Card className="bg-surface-container-lowest border border-outline-variant rounded shadow-none">
        <CardHeader className="pb-4">
          <CardTitle className="text-lg text-on-surface">Expense Comparison</CardTitle>
          <CardDescription className="text-on-surface-variant">How much each member spent this month</CardDescription>
        </CardHeader>
        <CardContent>
          <ResponsiveContainer width="100%" height={400}>
            <BarChart data={chartData}>
              <CartesianGrid strokeDasharray="3 3" stroke="rgb(var(--color-outline-variant))" />
              <XAxis
                dataKey="name"
                tick={{ fontSize: 12, fill: "rgb(var(--color-on-surface-variant))" }}
              />
              <YAxis tick={{ fontSize: 12, fill: "rgb(var(--color-on-surface-variant))" }} />
              <Tooltip
                contentStyle={{
                  backgroundColor: "rgb(var(--color-surface-container-lowest))",
                  border: "1px solid rgb(var(--color-outline-variant))",
                  color: "rgb(var(--color-on-surface))",
                  borderRadius: "0.5rem",
                }}
                formatter={(value) => formatCurrency(Number(value))}
              />
              <Legend />
              <Bar dataKey="expense" fill="rgb(var(--color-primary))" name="Amount Spent" />
              <Bar dataKey="paid" fill="rgb(var(--color-secondary))" name="Amount Paid" />
            </BarChart>
          </ResponsiveContainer>
        </CardContent>
      </Card>

      {/* Scatter Chart - Balance Analysis */}
      <Card className="bg-surface-container-lowest border border-outline-variant rounded shadow-none">
        <CardHeader className="pb-4">
          <CardTitle className="text-lg text-on-surface">Balance Analysis</CardTitle>
          <CardDescription className="text-on-surface-variant">
            Relationship between spending and balance
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ResponsiveContainer width="100%" height={300}>
            <ScatterChart margin={{ top: 20, right: 20, bottom: 20, left: 20 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="rgb(var(--color-outline-variant))" />
              <XAxis
                dataKey="expense"
                name="Amount Spent"
                tick={{ fontSize: 12, fill: "rgb(var(--color-on-surface-variant))" }}
                tickFormatter={(value) => formatCurrency(value)}
              />
              <YAxis
                dataKey="balance"
                name="Balance"
                tick={{ fontSize: 12, fill: "rgb(var(--color-on-surface-variant))" }}
                tickFormatter={(value) => formatCurrency(value)}
              />
              <Tooltip
                contentStyle={{
                  backgroundColor: "rgb(var(--color-surface-container-lowest))",
                  border: "1px solid rgb(var(--color-outline-variant))",
                  color: "rgb(var(--color-on-surface))",
                  borderRadius: "0.5rem",
                }}
                formatter={(value) => formatCurrency(Number(value))}
              />
              <Scatter
                name="Members"
                data={chartData}
                fill="rgb(var(--color-tertiary))"
                line
                shape="circle"
              />
            </ScatterChart>
          </ResponsiveContainer>
        </CardContent>
      </Card>

      {/* Leaderboard Table */}
      <Card className="bg-surface-container-lowest border border-outline-variant rounded shadow-none">
        <CardHeader>
          <CardTitle className="text-lg text-on-surface flex items-center gap-2">
            <Trophy className="w-5 h-5 text-warning" />
            Leaderboard
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="space-y-2">
            {sortedData.map((user, idx) => {
              const rank = idx + 1;
              const diff = user.totalExpense - stats.avgExpense;
              const isAboveAvg = diff > 0;

              return (
                <div
                  key={user.userId}
                  className={cn(
                    "flex items-center justify-between p-4 rounded-sm border transition-colors",
                    rank === 1 && "bg-warning-container/60 border-outline-variant",
                    rank === 2 && "bg-surface-container-low border-outline-variant",
                    rank === 3 && "bg-primary-container/50 border-outline-variant",
                    rank > 3 && "border-transparent hover:bg-surface-container-low"
                  )}
                >
                  <div className="flex items-center gap-3 flex-1 min-w-0">
                    <div className={cn(
                      "text-xl font-bold w-10 flex justify-center",
                      getMedalColor(rank)
                    )}>
                      {getMedalIcon(rank)}
                    </div>
                    <Avatar className="h-10 w-10">
                      <AvatarImage
                        src={user.user.avatar_url ?? undefined}
                        alt={user.user.name}
                      />
                      <AvatarFallback>
                        {user.user.name.substring(0, 2).toUpperCase()}
                      </AvatarFallback>
                    </Avatar>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold text-on-surface truncate">
                        {user.user.name}
                      </p>
                      <p className="text-xs text-on-surface-variant truncate">
                        {user.user.email}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-4 ml-2 flex-shrink-0">
                    <div className="text-right">
                      <p className="font-mono text-sm font-semibold text-on-surface tabular-nums">
                        {formatCurrency(user.totalExpense)}
                      </p>
                      <Badge
                        variant={isAboveAvg ? "destructive" : "default"}
                        className="text-xs mt-1"
                      >
                        {isAboveAvg ? "+" : "-"}
                        {formatCurrency(Math.abs(diff))}
                      </Badge>
                    </div>
                    {user.balance > 0 && (
                      <div className="text-right">
                        <p className="text-xs text-on-surface-variant">Balance</p>
                        <p className="font-mono text-sm font-semibold text-secondary tabular-nums">
                          +{formatCurrency(user.balance)}
                        </p>
                      </div>
                    )}
                    {user.balance < 0 && (
                      <div className="text-right">
                        <p className="text-xs text-on-surface-variant">Owes</p>
                        <p className="font-mono text-sm font-semibold text-error tabular-nums">
                          {formatCurrency(Math.abs(user.balance))}
                        </p>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </CardContent>
      </Card>

      {/* Insights */}
      <Card className="bg-tertiary-container/50 border border-outline-variant rounded shadow-none">
        <CardHeader>
          <CardTitle className="text-lg text-on-surface flex items-center gap-2">
            <Zap className="w-5 h-5 text-tertiary" />
            Insights
          </CardTitle>
        </CardHeader>
        <CardContent>
          <ul className="space-y-2 text-sm text-on-surface">
            <li className="flex items-start gap-2">
              <span className="text-tertiary font-bold">•</span>
              <span>
                {stats.lowestSpender.user.name} is the champion this month with
                only {formatCurrency(stats.lowestSpender.totalExpense)} spent!
                🎉
              </span>
            </li>
            <li className="flex items-start gap-2">
              <span className="text-tertiary font-bold">•</span>
              <span>
                Average spending per person is{" "}
                {formatCurrency(stats.avgExpense)}.
              </span>
            </li>
            <li className="flex items-start gap-2">
              <span className="text-tertiary font-bold">•</span>
              <span>
                {
                  sortedData.filter((u) => u.totalExpense < stats.avgExpense)
                    .length
                }{" "}
                member
                {sortedData.filter((u) => u.totalExpense < stats.avgExpense)
                  .length !== 1
                  ? "s are"
                  : " is"}{" "}
                below average.
              </span>
            </li>
          </ul>
        </CardContent>
      </Card>
    </div>
  );
}
