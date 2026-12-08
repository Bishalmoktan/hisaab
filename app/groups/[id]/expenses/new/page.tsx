import { notFound, redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { getGroupById } from '@/lib/services/groups';
import { ExpenseForm } from '@/components/expenses/expense-form';
import { ArrowLeft } from 'lucide-react';
import Link from 'next/link';

export default async function NewExpensePage({ params }: { params: { id: string } }) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect('/login');

  const group = await getGroupById(params.id);
  if (!group) notFound();

  const isMember = group.members.some((m) => m.user_id === user.id);
  if (!isMember) redirect('/dashboard');

  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-2xl">
      <div className="mb-4 sm:mb-6">
        <Link
          href={`/groups/${group.id}`}
          className="inline-flex items-center gap-2 text-xs sm:text-sm text-on-surface-variant hover:text-on-surface transition-colors mb-3 sm:mb-4"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to {group.name}
        </Link>
        <h1 className="font-headline text-xl sm:text-2xl font-bold text-on-surface">Add Expense</h1>
        <p className="text-xs sm:text-base text-on-surface-variant mt-0.5">
          Manually assign each person&apos;s share of the bill
        </p>
      </div>

      <ExpenseForm
        groupId={group.id}
        groupName={group.name}
        members={group.members.map((m) => m.user)}
        currentUserId={user.id}
      />
    </div>
  );
}
