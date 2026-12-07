import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import {
  getUserAvailableExpenseMonths,
  getUserMonthlyExpenses,
} from '@/lib/services/expenses';
import { UserExpensesClient } from '@/components/expenses/user-expenses-client';

export const metadata = {
  title: 'Your Expenses | Hisaab',
  description: 'View and filter your personal monthly expenses across groups',
};

export default async function YourExpensesPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect('/login');

  const today = new Date();
  const currentYear = today.getFullYear();
  const currentMonth = today.getMonth() + 1;

  const [initialExpenses, availableYearMonths] = await Promise.all([
    getUserMonthlyExpenses(currentYear, currentMonth, user.id),
    getUserAvailableExpenseMonths(user.id),
  ]);

  return (
    <UserExpensesClient
      initialExpenses={initialExpenses}
      initialYear={currentYear}
      initialMonth={currentMonth}
      availableYearMonths={availableYearMonths}
      currentUserId={user.id}
    />
  );
}
