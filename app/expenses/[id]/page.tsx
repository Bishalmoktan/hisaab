import { notFound, redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { getExpenseById } from '@/lib/services/expenses';
import { ExpenseDetailClient } from '@/components/expenses/expense-detail-client';
import { ArrowLeft } from 'lucide-react';
import Link from 'next/link';

export default async function ExpenseDetailPage({ params }: { params: { id: string } }) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect('/login');

  const expense = await getExpenseById(params.id);
  if (!expense) notFound();

  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-3xl mx-auto">
      <div className="mb-4 sm:mb-6">
        <Link
          href={`/groups/${expense.group_id}`}
          className="inline-flex items-center gap-2 text-xs sm:text-sm text-on-surface-variant hover:text-on-surface transition-colors mb-4"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to Group
        </Link>
      </div>

      <ExpenseDetailClient expense={expense} currentUserId={user.id} />
    </div>
  );
}
