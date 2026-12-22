import { randomUUID } from 'crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  calculatePairwiseDebts,
  calculateUserBalances,
  getSplitRemainingAmount,
  simplifyDebts,
} from '@/lib/services/balances';
import type { GroupWithMembers, User } from '@/lib/types';
import type {
  ApprovePaymentCardAction,
  CreateExpenseCardAction,
  PaymentCardAction,
} from '@/lib/ai/types';

export interface LedgerContext {
  pathname?: string;
  groupId?: string;
  currentDate?: string;
}

export interface LedgerUserIdentity {
  id: string;
  name: string;
  email: string;
}

export type SplitStatus = 'pending' | 'paid' | 'approved';

export interface RawExpenseRow {
  id: string;
  group_id: string;
  paid_by: string;
  title: string;
  total_amount: number;
  date: string;
  created_at: string;
  splits: {
    id: string;
    user_id: string;
    amount_owed: number;
    amount_paid?: number;
    status: SplitStatus;
  }[];
}

export function getMonthRange(year: number, month: number) {
  const lastDay = new Date(year, month, 0).getDate();
  const mm = String(month).padStart(2, '0');
  return {
    startDate: `${year}-${mm}-01`,
    endDate: `${year}-${mm}-${String(lastDay).padStart(2, '0')}`,
  };
}

export function roundCurrency(amount: number): number {
  return Math.round(amount * 100) / 100;
}

export async function fetchUserGroups(
  supabase: SupabaseClient,
  userId: string,
): Promise<GroupWithMembers[]> {
  const { data: memberships } = await supabase
    .from('group_members')
    .select('group_id')
    .eq('user_id', userId);

  const groupIds = ((memberships as { group_id: string }[]) ?? []).map(
    (m) => m.group_id,
  );
  if (groupIds.length === 0) return [];

  const { data } = await supabase
    .from('groups')
    .select(
      `
      *,
      members:group_members(
        *,
        user:users(id, name, email, avatar_url, created_at)
      )
    `,
    )
    .in('id', groupIds)
    .order('created_at', { ascending: false });

  return (data as GroupWithMembers[]) ?? [];
}

export function findMatchingGroup(
  groups: GroupWithMembers[],
  groupQuery?: string | null,
  fallbackGroupId?: string,
): GroupWithMembers | undefined {
  const q = groupQuery?.trim();
  if (q) {
    const byId = groups.find((g) => g.id === q);
    if (byId) return byId;

    const lower = q.toLowerCase();
    const exact = groups.find((g) => g.name.trim().toLowerCase() === lower);
    if (exact) return exact;

    const partial = groups.find((g) => g.name.toLowerCase().includes(lower));
    if (partial) return partial;
  }

  if (fallbackGroupId) {
    return groups.find((g) => g.id === fallbackGroupId);
  }
  return undefined;
}

export function findMatchingMembers<T extends { user_id: string; user: User }>(
  members: T[],
  query: string,
): T[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];

  const exactId = members.filter((m) => m.user_id === query.trim());
  if (exactId.length > 0) return exactId;

  const exactEmail = members.filter(
    (m) => m.user.email.toLowerCase() === q,
  );
  if (exactEmail.length > 0) return exactEmail;

  const exactName = members.filter(
    (m) => m.user.name.trim().toLowerCase() === q,
  );
  if (exactName.length > 0) return exactName;

  return members.filter(
    (m) =>
      m.user.name.toLowerCase().includes(q) ||
      m.user.email.toLowerCase().includes(q),
  );
}

/**
 * Shared RLS-scoped ledger operations used by both LangGraph and the HTTP MCP server.
 */
export function createLedgerService(
  supabase: SupabaseClient,
  currentUser: LedgerUserIdentity,
  context: LedgerContext = {},
) {
  let cachedGroupsPromise: Promise<GroupWithMembers[]> | null = null;
  const getGroups = () => {
    if (!cachedGroupsPromise) {
      cachedGroupsPromise = fetchUserGroups(supabase, currentUser.id);
    }
    return cachedGroupsPromise;
  };

  async function listMyGroups() {
    const groups = await getGroups();
    if (groups.length === 0) {
      return { groups: [], note: 'User has not joined any groups yet.' };
    }
    return {
      currentContextGroupId: context.groupId ?? null,
      groups: groups.map((g) => ({
        id: g.id,
        name: g.name,
        description: g.description,
        memberCount: g.members.length,
        members: g.members.map((m) => ({
          userId: m.user_id,
          name: m.user.name,
          email: m.user.email,
          role: m.role,
          isCurrentUser: m.user_id === currentUser.id,
        })),
      })),
    };
  }

  async function getMyBalances(groupQuery?: string | null) {
    const groups = await getGroups();
    if (groups.length === 0) {
      return {
        overall: { totalOwed: 0, totalToReceive: 0, netBalance: 0 },
        groups: [],
      };
    }

    const targetGroups = groupQuery?.trim()
      ? (() => {
          const matched = findMatchingGroup(groups, groupQuery, context.groupId);
          return matched ? [matched] : groups;
        })()
      : groups;

    const groupIds = targetGroups.map((g) => g.id);

    const { data: unsettledRows } = await supabase
      .from('expenses')
      .select(
        `
        id,
        group_id,
        title,
        date,
        total_amount,
        paid_by,
        splits:expense_splits!inner(
          id,
          user_id,
          amount_owed,
          amount_paid,
          status
        )
      `,
      )
      .in('group_id', groupIds)
      .neq('splits.status', 'approved');

    const rows = (unsettledRows as RawExpenseRow[]) ?? [];
    let totalOwed = 0;
    let totalToReceive = 0;

    const perGroup = targetGroups.map((group) => {
      const groupExpenses = rows.filter((r) => r.group_id === group.id);
      const memberUsers = group.members.map((m) => m.user);
      const userById = new Map(memberUsers.map((u) => [u.id, u]));

      const balances = calculateUserBalances(groupExpenses, memberUsers);
      const myBal = balances.find((b) => b.userId === currentUser.id);
      const pairwise = calculatePairwiseDebts(groupExpenses);

      const owed = roundCurrency(myBal?.totalOwed ?? 0);
      const toReceive = roundCurrency(myBal?.totalToReceive ?? 0);
      totalOwed += owed;
      totalToReceive += toReceive;

      const youOweMembers = pairwise
        .filter((d) => d.fromUserId === currentUser.id)
        .map((d) => ({
          toUserId: d.toUserId,
          toName: userById.get(d.toUserId)?.name ?? 'Member',
          amount: roundCurrency(d.amount),
        }));

      const owedToYouByMembers = pairwise
        .filter((d) => d.toUserId === currentUser.id)
        .map((d) => ({
          fromUserId: d.fromUserId,
          fromName: userById.get(d.fromUserId)?.name ?? 'Member',
          amount: roundCurrency(d.amount),
        }));

      return {
        groupId: group.id,
        groupName: group.name,
        youOwe: owed,
        owedToYou: toReceive,
        netBalance: roundCurrency(toReceive - owed),
        youOweMembers,
        owedToYouByMembers,
      };
    });

    return {
      overall: {
        totalOwed: roundCurrency(totalOwed),
        totalToReceive: roundCurrency(totalToReceive),
        netBalance: roundCurrency(totalToReceive - totalOwed),
      },
      groups: perGroup,
    };
  }

  async function getGroupSettlementPlan(groupQuery?: string | null) {
    const groups = await getGroups();
    const group = findMatchingGroup(groups, groupQuery, context.groupId);
    if (!group) {
      return {
        error: 'Could not identify which group to inspect. Please specify the group name.',
        availableGroups: groups.map((g) => ({ id: g.id, name: g.name })),
      };
    }

    const { data: unsettledRows } = await supabase
      .from('expenses')
      .select(
        `
        id,
        group_id,
        title,
        date,
        total_amount,
        paid_by,
        splits:expense_splits!inner(
          id,
          user_id,
          amount_owed,
          amount_paid,
          status
        )
      `,
      )
      .eq('group_id', group.id)
      .neq('splits.status', 'approved');

    const rows = (unsettledRows as RawExpenseRow[]) ?? [];
    const memberUsers = group.members.map((m) => m.user);
    const userById = new Map(memberUsers.map((u) => [u.id, u]));

    const memberBalances = calculateUserBalances(rows, memberUsers).map((b) => ({
      userId: b.userId,
      name: b.user.name,
      totalOwed: roundCurrency(b.totalOwed),
      totalToReceive: roundCurrency(b.totalToReceive),
      netBalance: roundCurrency(b.netBalance),
    }));

    const directPairwiseDebts = calculatePairwiseDebts(rows).map((d) => ({
      fromUserId: d.fromUserId,
      fromName: userById.get(d.fromUserId)?.name ?? 'Member',
      toUserId: d.toUserId,
      toName: userById.get(d.toUserId)?.name ?? 'Member',
      amount: roundCurrency(d.amount),
    }));

    const minimumSettlementTransfers = simplifyDebts(calculatePairwiseDebts(rows)).map((d) => ({
      fromUserId: d.fromUserId,
      fromName: userById.get(d.fromUserId)?.name ?? 'Member',
      toUserId: d.toUserId,
      toName: userById.get(d.toUserId)?.name ?? 'Member',
      amount: roundCurrency(d.amount),
    }));

    return {
      groupId: group.id,
      groupName: group.name,
      groupPath: `/groups/${group.id}`,
      memberBalances,
      directPairwiseDebts,
      minimumSettlementTransfers,
    };
  }

  async function searchExpenses(params: {
    groupQuery?: string | null;
    searchText?: string | null;
    paidByQuery?: string | null;
    statusFilter?: string | null;
    startDate?: string | null;
    endDate?: string | null;
    limit?: number | null;
  }) {
    const groups = await getGroups();
    if (groups.length === 0) return { count: 0, expenses: [] };

    let targetGroupIds = groups.map((g) => g.id);
    let matchedGroup: GroupWithMembers | undefined;
    if (params.groupQuery?.trim()) {
      matchedGroup = findMatchingGroup(groups, params.groupQuery, context.groupId);
      if (matchedGroup) {
        targetGroupIds = [matchedGroup.id];
      }
    }

    const memberLookup = new Map<string, User>();
    const groupNameLookup = new Map<string, string>();
    groups.forEach((g) => {
      groupNameLookup.set(g.id, g.name);
      g.members.forEach((m) => memberLookup.set(m.user_id, m.user));
    });

    const cappedLimit = Math.min(30, Math.max(1, params.limit ?? 15));
    let query = supabase
      .from('expenses')
      .select(
        `
        id,
        group_id,
        paid_by,
        title,
        total_amount,
        date,
        created_at,
        splits:expense_splits(id, user_id, amount_owed, status)
      `,
      )
      .in('group_id', targetGroupIds)
      .order('date', { ascending: false })
      .order('created_at', { ascending: false });

    if (params.searchText?.trim()) {
      query = query.ilike('title', `%${params.searchText.trim()}%`);
    }
    if (params.startDate?.trim()) {
      query = query.gte('date', params.startDate.trim());
    }
    if (params.endDate?.trim()) {
      query = query.lte('date', params.endDate.trim());
    }
    if (params.paidByQuery?.trim()) {
      const pool = matchedGroup
        ? matchedGroup.members
        : groups.flatMap((g) => g.members);
      const matches = findMatchingMembers(pool, params.paidByQuery);
      if (matches.length > 0) {
        query = query.in(
          'paid_by',
          Array.from(new Set(matches.map((m) => m.user_id))),
        );
      }
    }

    const statusFilter = params.statusFilter?.trim();
    const { data, error } = await query.limit(statusFilter ? 60 : cappedLimit);
    if (error || !data) {
      return { expenses: [], error: error?.message };
    }

    let rows = data as RawExpenseRow[];
    if (statusFilter && statusFilter !== 'all') {
      rows = rows.filter((exp) => {
        if (statusFilter === 'unsettled') {
          return exp.splits.some((s) => s.status !== 'approved');
        }
        if (statusFilter === 'my_pending') {
          return exp.splits.some(
            (s) => s.user_id === currentUser.id && s.status === 'pending',
          );
        }
        return exp.splits.some((s) => s.status === statusFilter);
      });
    }

    const sliced = rows.slice(0, cappedLimit);
    return {
      count: sliced.length,
      expenses: sliced.map((exp) => {
        const mySplit = exp.splits.find((s) => s.user_id === currentUser.id);
        return {
          expenseId: exp.id,
          expensePath: `/expenses/${exp.id}`,
          groupId: exp.group_id,
          groupName: groupNameLookup.get(exp.group_id) ?? 'Group',
          title: exp.title,
          date: exp.date,
          totalAmount: roundCurrency(Number(exp.total_amount)),
          paidByName: memberLookup.get(exp.paid_by)?.name ?? 'Member',
          paidByMe: exp.paid_by === currentUser.id,
          myShare: mySplit ? roundCurrency(Number(mySplit.amount_owed)) : 0,
          mySplitStatus: mySplit?.status ?? null,
          unsettledCount: exp.splits.filter((s) => s.status !== 'approved').length,
        };
      }),
    };
  }

  async function getMonthlySpendingSummary(params: {
    year?: number | null;
    month?: number | null;
    groupQuery?: string | null;
  }) {
    const groups = await getGroups();
    if (groups.length === 0) return { totalGroupSpending: 0, myShareTotal: 0 };

    const now = new Date();
    const targetYear = Math.min(2050, Math.max(2020, Math.trunc(params.year ?? now.getFullYear())));
    const targetMonth = Math.min(12, Math.max(1, Math.trunc(params.month ?? now.getMonth() + 1)));

    const prevMonth = targetMonth === 1 ? 12 : targetMonth - 1;
    const prevYear = targetMonth === 1 ? targetYear - 1 : targetYear;

    let targetGroups = groups;
    if (params.groupQuery?.trim()) {
      const matched = findMatchingGroup(groups, params.groupQuery, context.groupId);
      if (matched) targetGroups = [matched];
    }

    const groupIds = targetGroups.map((g) => g.id);
    const groupNames = new Map(targetGroups.map((g) => [g.id, g.name]));
    const memberNames = new Map<string, string>();
    targetGroups.forEach((g) =>
      g.members.forEach((m) => memberNames.set(m.user_id, m.user.name)),
    );

    const currentRange = getMonthRange(targetYear, targetMonth);
    const prevRange = getMonthRange(prevYear, prevMonth);

    const [{ data: currRows }, { data: prevRows }] = await Promise.all([
      supabase
        .from('expenses')
        .select(
          'id, group_id, title, date, total_amount, paid_by, splits:expense_splits(user_id, amount_owed)',
        )
        .in('group_id', groupIds)
        .gte('date', currentRange.startDate)
        .lte('date', currentRange.endDate)
        .order('date', { ascending: true }),
      supabase
        .from('expenses')
        .select('id, total_amount, paid_by, splits:expense_splits(user_id, amount_owed)')
        .in('group_id', groupIds)
        .gte('date', prevRange.startDate)
        .lte('date', prevRange.endDate),
    ]);

    const currentExpenses = (currRows as RawExpenseRow[]) ?? [];
    const previousExpenses = (prevRows as RawExpenseRow[]) ?? [];

    let totalGroupSpending = 0;
    let myShareTotal = 0;
    let myPaidTotal = 0;
    const byDay = new Map<string, number>();
    const byGroup = new Map<string, { groupName: string; total: number; myShare: number; count: number }>();
    const byMemberSpend = new Map<string, { name: string; totalShare: number; totalPaid: number }>();

    for (const exp of currentExpenses) {
      const amount = Number(exp.total_amount);
      totalGroupSpending += amount;
      if (exp.paid_by === currentUser.id) myPaidTotal += amount;

      byDay.set(exp.date, (byDay.get(exp.date) ?? 0) + amount);

      const gEntry = byGroup.get(exp.group_id) ?? {
        groupName: groupNames.get(exp.group_id) ?? 'Group',
        total: 0,
        myShare: 0,
        count: 0,
      };
      gEntry.total += amount;
      gEntry.count += 1;

      const payerEntry = byMemberSpend.get(exp.paid_by) ?? {
        name: memberNames.get(exp.paid_by) ?? 'Member',
        totalShare: 0,
        totalPaid: 0,
      };
      payerEntry.totalPaid += amount;
      byMemberSpend.set(exp.paid_by, payerEntry);

      for (const s of exp.splits) {
        const share = Number(s.amount_owed);
        if (s.user_id === currentUser.id) {
          myShareTotal += share;
          gEntry.myShare += share;
        }
        const mEntry = byMemberSpend.get(s.user_id) ?? {
          name: memberNames.get(s.user_id) ?? 'Member',
          totalShare: 0,
          totalPaid: 0,
        };
        mEntry.totalShare += share;
        byMemberSpend.set(s.user_id, mEntry);
      }

      byGroup.set(exp.group_id, gEntry);
    }

    let prevTotalGroupSpending = 0;
    let prevMyShareTotal = 0;
    for (const exp of previousExpenses) {
      prevTotalGroupSpending += Number(exp.total_amount);
      for (const s of exp.splits) {
        if (s.user_id === currentUser.id) prevMyShareTotal += Number(s.amount_owed);
      }
    }

    let peakDay: { date: string; amount: number } | null = null;
    byDay.forEach((amount, date) => {
      if (!peakDay || amount > peakDay.amount) {
        peakDay = { date, amount: roundCurrency(amount) };
      }
    });

    const topExpenses = [...currentExpenses]
      .sort((a, b) => Number(b.total_amount) - Number(a.total_amount))
      .slice(0, 5)
      .map((e) => ({
        expenseId: e.id,
        expensePath: `/expenses/${e.id}`,
        title: e.title,
        date: e.date,
        amount: roundCurrency(Number(e.total_amount)),
        groupName: groupNames.get(e.group_id) ?? 'Group',
      }));

    return {
      period: `${targetYear}-${String(targetMonth).padStart(2, '0')}`,
      transactionCount: currentExpenses.length,
      totalGroupSpending: roundCurrency(totalGroupSpending),
      myShareTotal: roundCurrency(myShareTotal),
      myPaidTotal: roundCurrency(myPaidTotal),
      previousPeriod: `${prevYear}-${String(prevMonth).padStart(2, '0')}`,
      previousTotalGroupSpending: roundCurrency(prevTotalGroupSpending),
      previousMyShareTotal: roundCurrency(prevMyShareTotal),
      peakSpendingDay: peakDay,
      byGroup: Array.from(byGroup.entries()).map(([groupId, v]) => ({
        groupId,
        ...v,
        total: roundCurrency(v.total),
        myShare: roundCurrency(v.myShare),
      })),
      memberLeaderboard: Array.from(byMemberSpend.entries())
        .map(([userId, v]) => ({
          userId,
          name: v.name,
          totalShare: roundCurrency(v.totalShare),
          totalPaid: roundCurrency(v.totalPaid),
        }))
        .sort((a, b) => b.totalShare - a.totalShare),
      topExpenses,
    };
  }

  async function getPendingActions() {
    const groups = await getGroups();
    if (groups.length === 0) {
      return { pendingPaymentsToMake: [], paymentsAwaitingYourApproval: [] };
    }
    const groupIds = groups.map((g) => g.id);
    const groupNames = new Map(groups.map((g) => [g.id, g.name]));
    const userMap = new Map<string, User>();
    groups.forEach((g) => g.members.forEach((m) => userMap.set(m.user_id, m.user)));

    const { data } = await supabase
      .from('expenses')
      .select(
        `
        id,
        group_id,
        title,
        date,
        paid_by,
        splits:expense_splits!inner(id, user_id, amount_owed, amount_paid, status)
      `,
      )
      .in('group_id', groupIds)
      .neq('splits.status', 'approved')
      .order('date', { ascending: false });

    const rows = (data as RawExpenseRow[]) ?? [];
    const toPayMap = new Map<
      string,
      {
        groupId: string;
        groupName: string;
        payeeId: string;
        payeeName: string;
        totalAmount: number;
        splitCount: number;
      }
    >();
    const toApproveMap = new Map<
      string,
      {
        groupId: string;
        groupName: string;
        fromUserId: string;
        fromUserName: string;
        totalAmount: number;
        splitCount: number;
      }
    >();

    for (const exp of rows) {
      const gName = groupNames.get(exp.group_id) ?? 'Group';
      for (const split of exp.splits) {
        if (split.user_id === currentUser.id && exp.paid_by !== currentUser.id && split.status === 'pending') {
          const key = `${exp.group_id}:${exp.paid_by}`;
          const item = toPayMap.get(key) ?? {
            groupId: exp.group_id,
            groupName: gName,
            payeeId: exp.paid_by,
            payeeName: userMap.get(exp.paid_by)?.name ?? 'Member',
            totalAmount: 0,
            splitCount: 0,
          };
          item.totalAmount += getSplitRemainingAmount(split);
          item.splitCount += 1;
          toPayMap.set(key, item);
        }

        if (exp.paid_by === currentUser.id && split.user_id !== currentUser.id && split.status === 'paid') {
          const key = `${exp.group_id}:${split.user_id}`;
          const item = toApproveMap.get(key) ?? {
            groupId: exp.group_id,
            groupName: gName,
            fromUserId: split.user_id,
            fromUserName: userMap.get(split.user_id)?.name ?? 'Member',
            totalAmount: 0,
            splitCount: 0,
          };
          item.totalAmount += getSplitRemainingAmount(split);
          item.splitCount += 1;
          toApproveMap.set(key, item);
        }
      }
    }

    return {
      pendingPaymentsToMake: Array.from(toPayMap.values()).map((x) => ({
        ...x,
        totalAmount: roundCurrency(x.totalAmount),
      })),
      paymentsAwaitingYourApproval: Array.from(toApproveMap.values()).map((x) => ({
        ...x,
        totalAmount: roundCurrency(x.totalAmount),
      })),
    };
  }

  async function preparePaymentWithQr(params: {
    payeeQuery: string;
    groupQuery?: string | null;
    expenseId?: string | null;
  }): Promise<{
    error?: string;
    cards: PaymentCardAction[];
    summaries: {
      groupId: string;
      groupName: string;
      payeeId: string;
      payeeName: string;
      hasBankQr: boolean;
      totalAmountOwed: number;
      pendingSplitCount: number;
    }[];
  }> {
    const groups = await getGroups();
    if (groups.length === 0) {
      return { error: 'You are not a member of any groups yet.', cards: [], summaries: [] };
    }

    const explicitGroup = findMatchingGroup(groups, params.groupQuery, context.groupId);
    const searchGroups =
      params.groupQuery?.trim() && explicitGroup
        ? [explicitGroup]
        : explicitGroup
          ? [explicitGroup, ...groups.filter((g) => g.id !== explicitGroup.id)]
          : groups;

    const candidates: { group: GroupWithMembers; member: User }[] = [];
    for (const g of searchGroups) {
      const matches = findMatchingMembers(
        g.members.filter((m) => m.user_id !== currentUser.id),
        params.payeeQuery,
      );
      matches.forEach((m) => candidates.push({ group: g, member: m.user }));
    }

    if (candidates.length === 0) {
      return {
        error: `Could not find a group member matching "${params.payeeQuery}".`,
        cards: [],
        summaries: [],
      };
    }

    const uniquePayeeIds = Array.from(new Set(candidates.map((c) => c.member.id)));
    const { data: payeeProfiles } = await supabase
      .from('users')
      .select('id, name, email, bank_qr')
      .in('id', uniquePayeeIds);

    const profileById = new Map(
      ((payeeProfiles as { id: string; name: string; email: string; bank_qr: string | null }[]) ?? []).map(
        (u) => [u.id, u],
      ),
    );

    const targetGroupIds = Array.from(new Set(candidates.map((c) => c.group.id)));
    let expQuery = supabase
      .from('expenses')
      .select(
        `
        id,
        group_id,
        title,
        date,
        paid_by,
        splits:expense_splits!inner(id, user_id, amount_owed, amount_paid, status)
      `,
      )
      .in('group_id', targetGroupIds)
      .in('paid_by', uniquePayeeIds)
      .eq('splits.user_id', currentUser.id)
      .eq('splits.status', 'pending')
      .order('date', { ascending: false });

    if (params.expenseId?.trim()) {
      expQuery = expQuery.eq('id', params.expenseId.trim());
    }

    const { data: pendingRows } = await expQuery;
    const rows = (pendingRows as RawExpenseRow[]) ?? [];

    const cards: PaymentCardAction[] = [];
    const summaries: {
      groupId: string;
      groupName: string;
      payeeId: string;
      payeeName: string;
      hasBankQr: boolean;
      totalAmountOwed: number;
      pendingSplitCount: number;
    }[] = [];

    const groupedKeys = new Set<string>();
    for (const row of rows) {
      const key = `${row.group_id}:${row.paid_by}`;
      if (groupedKeys.has(key)) continue;
      groupedKeys.add(key);

      const group = groups.find((g) => g.id === row.group_id);
      const payeeProfile = profileById.get(row.paid_by);
      if (!group || !payeeProfile) continue;

      const matchingExpenses = rows.filter(
        (r) => r.group_id === row.group_id && r.paid_by === row.paid_by,
      );
      const items = matchingExpenses.flatMap((exp) =>
        exp.splits
          .filter((s) => s.user_id === currentUser.id && s.status === 'pending')
          .map((s) => ({
            expenseId: exp.id,
            splitId: s.id,
            title: exp.title,
            date: exp.date,
            amountOwed: roundCurrency(getSplitRemainingAmount(s)),
          })),
      );

      const totalOwed = roundCurrency(
        items.reduce((sum, item) => sum + item.amountOwed, 0),
      );

      cards.push({
        id: randomUUID(),
        type: 'payment',
        groupId: group.id,
        groupName: group.name,
        payeeId: payeeProfile.id,
        payeeName: payeeProfile.name,
        payeeEmail: payeeProfile.email,
        payeeBankQr: payeeProfile.bank_qr ?? null,
        totalAmountOwed: totalOwed,
        pendingSplitCount: items.length,
        expenseId: params.expenseId?.trim() || (items.length === 1 ? items[0].expenseId : undefined),
        splitId: params.expenseId?.trim() && items.length === 1 ? items[0].splitId : undefined,
        expenses: items,
      });

      summaries.push({
        groupId: group.id,
        groupName: group.name,
        payeeId: payeeProfile.id,
        payeeName: payeeProfile.name,
        hasBankQr: Boolean(payeeProfile.bank_qr),
        totalAmountOwed: totalOwed,
        pendingSplitCount: items.length,
      });
    }

    if (cards.length === 0) {
      const primary = candidates[0];
      const payeeProfile = profileById.get(primary.member.id);
      if (payeeProfile) {
        cards.push({
          id: randomUUID(),
          type: 'payment',
          groupId: primary.group.id,
          groupName: primary.group.name,
          payeeId: payeeProfile.id,
          payeeName: payeeProfile.name,
          payeeEmail: payeeProfile.email,
          payeeBankQr: payeeProfile.bank_qr ?? null,
          totalAmountOwed: 0,
          pendingSplitCount: 0,
          expenses: [],
        });
        summaries.push({
          groupId: primary.group.id,
          groupName: primary.group.name,
          payeeId: payeeProfile.id,
          payeeName: payeeProfile.name,
          hasBankQr: Boolean(payeeProfile.bank_qr),
          totalAmountOwed: 0,
          pendingSplitCount: 0,
        });
      }
    }

    return { cards, summaries };
  }

  async function prepareExpenseDraft(params: {
    groupQuery?: string | null;
    title?: string | null;
    totalAmount?: number | null;
    date?: string | null;
    notes?: string | null;
    participantQueries?: string[] | null;
    customSplits?: { memberQuery: string; amount: number }[] | null;
  }): Promise<{ error?: string; availableGroups?: { id: string; name: string }[]; members?: string[]; card?: CreateExpenseCardAction }> {
    const cleanTitle = params.title?.trim() ?? '';
    const numericTotal = Number(params.totalAmount ?? 0);
    if (!cleanTitle || !Number.isFinite(numericTotal) || numericTotal <= 0) {
      return {
        error:
          'Missing required expense details. Provide BOTH a non-empty expense title/description and a total amount greater than 0.',
      };
    }

    const groups = await getGroups();
    const group = findMatchingGroup(groups, params.groupQuery, context.groupId);
    if (!group) {
      return {
        error: 'Could not determine which group to add the expense to. Please specify the group.',
        availableGroups: groups.map((g) => ({ id: g.id, name: g.name })),
      };
    }

    let resolvedSplits: { userId: string; name: string; amountOwed: number }[] = [];

    if (params.customSplits && params.customSplits.length > 0) {
      for (const item of params.customSplits) {
        if (!Number.isFinite(item.amount) || item.amount < 0) {
          return { error: `Invalid split amount for "${item.memberQuery}".` };
        }
        const matches =
          item.memberQuery.toLowerCase() === 'me' ||
          item.memberQuery.toLowerCase() === 'self'
            ? group.members.filter((m) => m.user_id === currentUser.id)
            : findMatchingMembers(group.members, item.memberQuery);

        if (matches.length === 0) {
          return {
            error: `Member "${item.memberQuery}" not found in group "${group.name}".`,
            members: group.members.map((m) => m.user.name),
          };
        }
        resolvedSplits.push({
          userId: matches[0].user_id,
          name: matches[0].user.name,
          amountOwed: roundCurrency(item.amount),
        });
      }
    } else {
      let selectedMembers = group.members;
      if (params.participantQueries && params.participantQueries.length > 0) {
        const pickedMap = new Map<string, (typeof group.members)[number]>();
        for (const pq of params.participantQueries) {
          const matches =
            pq.toLowerCase() === 'me' || pq.toLowerCase() === 'self'
              ? group.members.filter((m) => m.user_id === currentUser.id)
              : findMatchingMembers(group.members, pq);
          if (matches.length === 0) {
            return {
              error: `Member "${pq}" not found in group "${group.name}".`,
              members: group.members.map((m) => m.user.name),
            };
          }
          pickedMap.set(matches[0].user_id, matches[0]);
        }
        selectedMembers = Array.from(pickedMap.values());
      }

      if (selectedMembers.length === 0) {
        return { error: 'No valid participants found.' };
      }

      const count = selectedMembers.length;
      const baseShare = Math.floor((numericTotal / count) * 100) / 100;
      const remainder = roundCurrency(numericTotal - baseShare * count);

      resolvedSplits = selectedMembers.map((m, idx) => ({
        userId: m.user_id,
        name: m.user.name,
        amountOwed: idx === 0 ? roundCurrency(baseShare + remainder) : baseShare,
      }));
    }

    const splitSum = roundCurrency(
      resolvedSplits.reduce((acc, s) => acc + s.amountOwed, 0),
    );
    if (Math.abs(splitSum - numericTotal) > 0.02) {
      return {
        error: `Custom split amounts sum to ${splitSum}, which does not match total ${numericTotal}.`,
      };
    }

    const targetDate =
      params.date?.trim() || context.currentDate || new Date().toISOString().slice(0, 10);

    const card: CreateExpenseCardAction = {
      id: randomUUID(),
      type: 'create_expense',
      groupId: group.id,
      groupName: group.name,
      title: cleanTitle,
      totalAmount: roundCurrency(numericTotal),
      date: targetDate,
      notes: params.notes?.trim() ?? '',
      splits: resolvedSplits,
    };

    return { card };
  }

  async function prepareApprovePayment(params: {
    fromUserQuery: string;
    groupQuery?: string | null;
  }): Promise<{
    error?: string;
    cards: ApprovePaymentCardAction[];
    summaries: { groupId: string; groupName: string; fromUserId: string; fromUserName: string; totalAmount: number; count: number }[];
  }> {
    const groups = await getGroups();
    const group = findMatchingGroup(groups, params.groupQuery, context.groupId);
    const searchGroups = group ? [group] : groups;

    const candidates: { group: GroupWithMembers; member: User }[] = [];
    for (const g of searchGroups) {
      const matches = findMatchingMembers(
        g.members.filter((m) => m.user_id !== currentUser.id),
        params.fromUserQuery,
      );
      matches.forEach((m) => candidates.push({ group: g, member: m.user }));
    }

    if (candidates.length === 0) {
      return {
        error: `No group member found matching "${params.fromUserQuery}".`,
        cards: [],
        summaries: [],
      };
    }

    const targetGroupIds = Array.from(new Set(candidates.map((c) => c.group.id)));
    const targetUserIds = Array.from(new Set(candidates.map((c) => c.member.id)));

    const { data: paidRows } = await supabase
      .from('expenses')
      .select(
        `
        id,
        group_id,
        title,
        date,
        paid_by,
        splits:expense_splits!inner(id, user_id, amount_owed, amount_paid, status)
      `,
      )
      .in('group_id', targetGroupIds)
      .eq('paid_by', currentUser.id)
      .in('splits.user_id', targetUserIds)
      .eq('splits.status', 'paid');

    const rows = (paidRows as RawExpenseRow[]) ?? [];
    if (rows.length === 0) {
      return { cards: [], summaries: [] };
    }

    const cards: ApprovePaymentCardAction[] = [];
    const summaries: {
      groupId: string;
      groupName: string;
      fromUserId: string;
      fromUserName: string;
      totalAmount: number;
      count: number;
    }[] = [];
    const seenKeys = new Set<string>();

    for (const row of rows) {
      for (const split of row.splits) {
        const key = `${row.group_id}:${split.user_id}`;
        if (seenKeys.has(key)) continue;
        seenKeys.add(key);

        const matchedGroup = groups.find((g) => g.id === row.group_id);
        const matchedMember = matchedGroup?.members.find((m) => m.user_id === split.user_id)?.user;
        if (!matchedGroup || !matchedMember) continue;

        const items = rows
          .filter((r) => r.group_id === row.group_id)
          .flatMap((exp) =>
            exp.splits
              .filter((s) => s.user_id === split.user_id && s.status === 'paid')
              .map((s) => ({
                expenseId: exp.id,
                splitId: s.id,
                title: exp.title,
                date: exp.date,
                amountOwed: roundCurrency(getSplitRemainingAmount(s)),
              })),
          );

        const total = roundCurrency(items.reduce((acc, i) => acc + i.amountOwed, 0));
        cards.push({
          id: randomUUID(),
          type: 'approve_payment',
          groupId: matchedGroup.id,
          groupName: matchedGroup.name,
          fromUserId: matchedMember.id,
          fromUserName: matchedMember.name,
          totalAmount: total,
          paidSplitCount: items.length,
          expenses: items,
        });
        summaries.push({
          groupId: matchedGroup.id,
          groupName: matchedGroup.name,
          fromUserId: matchedMember.id,
          fromUserName: matchedMember.name,
          totalAmount: total,
          count: items.length,
        });
      }
    }

    return { cards, summaries };
  }

  /**
   * Executes expense creation when confirm=true (used by MCP write tool).
   */
  async function createExpenseWithConfirmation(params: {
    groupQuery?: string | null;
    title?: string | null;
    totalAmount?: number | null;
    date?: string | null;
    notes?: string | null;
    participantQueries?: string[] | null;
    customSplits?: { memberQuery: string; amount: number }[] | null;
    confirm?: boolean;
  }) {
    const draft = await prepareExpenseDraft(params);
    if (draft.error || !draft.card) {
      return draft;
    }

    if (!params.confirm) {
      return {
        preview: true,
        message: 'Dry-run preview created. Re-call with confirm=true after user confirms.',
        draft: draft.card,
      };
    }

    const { card } = draft;
    const { data: expense, error: expenseError } = await supabase
      .from('expenses')
      .insert({
        group_id: card.groupId,
        paid_by: currentUser.id,
        title: card.title,
        total_amount: card.totalAmount,
        date: card.date,
        description: card.notes,
      })
      .select()
      .single();

    if (expenseError || !expense) {
      return { error: expenseError?.message ?? 'Failed to create expense' };
    }

    const { error: splitsError } = await supabase.from('expense_splits').insert(
      card.splits.map((s) => ({
        expense_id: expense.id,
        user_id: s.userId,
        amount_owed: s.amountOwed,
        status: s.userId === currentUser.id ? ('approved' as const) : ('pending' as const),
      })),
    );

    if (splitsError) {
      await supabase.from('expenses').delete().eq('id', expense.id);
      return { error: splitsError.message };
    }

    return {
      saved: true,
      expenseId: expense.id,
      expensePath: `/expenses/${expense.id}`,
      groupId: card.groupId,
      groupName: card.groupName,
      title: card.title,
      totalAmount: card.totalAmount,
      date: card.date,
      splits: card.splits,
    };
  }

  /**
   * Executes marking pending splits paid when confirm=true (used by MCP write tool).
   */
  async function markPaymentWithConfirmation(params: {
    payeeQuery: string;
    groupQuery?: string | null;
    expenseId?: string | null;
    confirm?: boolean;
  }) {
    const prep = await preparePaymentWithQr(params);
    if (prep.error) return prep;

    if (!params.confirm) {
      return {
        preview: true,
        message: 'Payment preview & payee QR loaded. Re-call with confirm=true after user confirms payment.',
        payments: prep.summaries,
        cards: prep.cards,
      };
    }

    const actionableCards = prep.cards.filter((c) => c.pendingSplitCount > 0);
    if (actionableCards.length === 0) {
      return {
        markedCount: 0,
        message: 'No pending splits found to mark as paid.',
        cards: prep.cards,
      };
    }

    const splitIds = actionableCards.flatMap((c) => c.expenses.map((e) => e.splitId));
    const { error } = await supabase
      .from('expense_splits')
      .update({ status: 'paid', paid_at: new Date().toISOString() })
      .in('id', splitIds)
      .eq('user_id', currentUser.id)
      .eq('status', 'pending');

    if (error) {
      return { error: error.message };
    }

    return {
      paid: true,
      markedCount: splitIds.length,
      payments: prep.summaries,
    };
  }

  /**
   * Executes approving paid splits when confirm=true (used by MCP write tool).
   */
  async function approvePaymentWithConfirmation(params: {
    fromUserQuery: string;
    groupQuery?: string | null;
    confirm?: boolean;
  }) {
    const prep = await prepareApprovePayment(params);
    if (prep.error) return prep;

    if (prep.cards.length === 0) {
      return {
        approvedCount: 0,
        message: `No payments marked as paid by "${params.fromUserQuery}" are awaiting your approval.`,
      };
    }

    if (!params.confirm) {
      return {
        preview: true,
        message: 'Payments awaiting approval found. Re-call with confirm=true after user confirms.',
        approvals: prep.summaries,
      };
    }

    const splitIds = prep.cards.flatMap((c) => c.expenses.map((e) => e.splitId));
    const { error } = await supabase
      .from('expense_splits')
      .update({ status: 'approved', approved_at: new Date().toISOString() })
      .in('id', splitIds)
      .eq('status', 'paid');

    if (error) {
      return { error: error.message };
    }

    return {
      approved: true,
      approvedCount: splitIds.length,
      approvals: prep.summaries,
    };
  }

  return {
    listMyGroups,
    getMyBalances,
    getGroupSettlementPlan,
    searchExpenses,
    getMonthlySpendingSummary,
    getPendingActions,
    preparePaymentWithQr,
    prepareExpenseDraft,
    prepareApprovePayment,
    createExpenseWithConfirmation,
    markPaymentWithConfirmation,
    approvePaymentWithConfirmation,
  };
}
