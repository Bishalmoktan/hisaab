import { notFound, redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { getGroupById } from '@/lib/services/groups';
import {
  getGroupExpensesPaginated,
  getGroupUnsettledSummary,
} from '@/lib/services/expenses';
import { calculateUserBalances, calculatePairwiseDebts } from '@/lib/services/balances';
import { GroupDetailClient } from '@/components/groups/group-detail-client';

export default async function GroupPage({ params }: { params: { id: string } }) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect('/login');

  const [group, initialExpensesPage, unsettledExpenses] = await Promise.all([
    getGroupById(params.id),
    getGroupExpensesPaginated(params.id, { page: 1, pageSize: 20 }),
    getGroupUnsettledSummary(params.id),
  ]);

  if (!group) notFound();

  const isMember = group.members.some((m) => m.user_id === user.id);
  if (!isMember) redirect('/dashboard');

  const allUsers = group.members.map((m) => m.user);
  const balances = calculateUserBalances(unsettledExpenses, allUsers);
  const pairwiseDebts = calculatePairwiseDebts(unsettledExpenses);

  return (
    <GroupDetailClient
      group={group}
      initialExpensesPage={initialExpensesPage}
      unsettledExpenses={unsettledExpenses}
      balances={balances}
      pairwiseDebts={pairwiseDebts}
      currentUserId={user.id}
    />
  );
}
