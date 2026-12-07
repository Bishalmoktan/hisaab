import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { getUserGroups } from '@/lib/services/groups';
import { getMyDashboardBalance, getRecentExpenses } from '@/lib/services/expenses';
import { DashboardClient } from '@/components/dashboard/dashboard-client';
import type { User } from '@/lib/types';

export default async function DashboardPage() {
  const supabase = await createClient();
  const { data: { user: authUser } } = await supabase.auth.getUser();
  if (!authUser) redirect('/login');

  const [{ data: profile }, groups] = await Promise.all([
    supabase
      .from('users')
      .select('id, name, email, avatar_url, created_at')
      .eq('id', authUser.id)
      .maybeSingle(),
    getUserGroups(authUser.id),
  ]);

  const user: User = profile ?? {
    id: authUser.id,
    name: authUser.user_metadata?.full_name ?? 'User',
    email: authUser.email ?? '',
    avatar_url: authUser.user_metadata?.avatar_url ?? null,
    created_at: new Date().toISOString(),
  };

  const groupIds = groups.map((g) => g.id);

  const [recentExpenses, myBalance] = await Promise.all([
    getRecentExpenses(8, user.id, groupIds),
    getMyDashboardBalance(user, groupIds),
  ]);

  return (
    <DashboardClient
      user={user}
      groups={groups}
      recentExpenses={recentExpenses}
      myBalance={myBalance}
    />
  );
}
