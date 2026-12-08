import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import {
  getMonthlyExpensesData,
  getUserExpenseMonths,
  getUserGroupIds,
} from "@/lib/services/expenses";
import { MonthlyExpensesClient } from "@/components/expenses/monthly-expenses-client";

export const metadata = {
  title: "Monthly Expenses | Hisaab",
  description: "View your monthly expense analytics and trends",
};

export default async function MonthlyExpensesPage() {
  const supabase = await createClient();
  const {
    data: { user: authUser },
  } = await supabase.auth.getUser();

  if (!authUser) redirect("/login");

  const today = new Date();
  const currentMonth = today.getMonth() + 1;
  const currentYear = today.getFullYear();

  // Fetch group IDs once, then fetch monthly data and available months in parallel
  const groupIds = await getUserGroupIds(authUser.id);
  const [rawData, availableMonths] = await Promise.all([
    getMonthlyExpensesData(currentYear, currentMonth, authUser.id, groupIds),
    getUserExpenseMonths(currentYear, authUser.id, groupIds),
  ]);

  const expenses = rawData?.expenses ?? [];
  const dayMap = new Map<
    string,
    { date: string; totalAmount: number; count: number }
  >();
  for (const expense of expenses) {
    const existing = dayMap.get(expense.date) ?? {
      date: expense.date,
      totalAmount: 0,
      count: 0,
    };
    dayMap.set(expense.date, {
      date: expense.date,
      totalAmount: existing.totalAmount + Number(expense.total_amount),
      count: existing.count + 1,
    });
  }
  const monthlyData = Array.from(dayMap.values()).sort((a, b) =>
    a.date.localeCompare(b.date),
  );

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 to-slate-100">
      <div className="container mx-auto px-4 py-6 lg:py-8">
        <MonthlyExpensesClient
          monthlyData={monthlyData}
          rawExpenses={expenses}
          month={currentMonth}
          year={currentYear}
          availableMonths={availableMonths}
        />
      </div>
    </div>
  );
}
