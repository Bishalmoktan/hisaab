import { randomUUID } from 'crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { ChatGroq } from '@langchain/groq';
import { tool } from '@langchain/core/tools';
import {
  AIMessage,
  BaseMessage,
  HumanMessage,
  SystemMessage,
} from '@langchain/core/messages';
import { END, MessagesAnnotation, START, StateGraph } from '@langchain/langgraph';
import { ToolNode, toolsCondition } from '@langchain/langgraph/prebuilt';
import { z } from 'zod';
import {
  calculatePairwiseDebts,
  calculateUserBalances,
  simplifyDebts,
} from '@/lib/services/balances';
import type { GroupWithMembers, User } from '@/lib/types';
import type { AiCardAction } from '@/lib/ai/types';

export interface LedgerChatContext {
  pathname?: string;
  groupId?: string;
  currentDate?: string;
}

export interface LedgerUserIdentity {
  id: string;
  name: string;
  email: string;
}

type SplitStatus = 'pending' | 'paid' | 'approved';

interface RawExpenseRow {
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
    status: SplitStatus;
  }[];
}

function getMonthRange(year: number, month: number) {
  const lastDay = new Date(year, month, 0).getDate();
  const mm = String(month).padStart(2, '0');
  return {
    startDate: `${year}-${mm}-01`,
    endDate: `${year}-${mm}-${String(lastDay).padStart(2, '0')}`,
  };
}

function roundCurrency(amount: number): number {
  return Math.round(amount * 100) / 100;
}

async function fetchUserGroups(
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

function findMatchingGroup(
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

function findMatchingMembers<T extends { user_id: string; user: User }>(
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

function createLedgerTools(
  supabase: SupabaseClient,
  currentUser: LedgerUserIdentity,
  context: LedgerChatContext,
  collectedActions: AiCardAction[],
) {
  let cachedGroupsPromise: Promise<GroupWithMembers[]> | null = null;
  const getGroups = () => {
    if (!cachedGroupsPromise) {
      cachedGroupsPromise = fetchUserGroups(supabase, currentUser.id);
    }
    return cachedGroupsPromise;
  };

  const listMyGroups = tool(
    async () => {
      const groups = await getGroups();
      if (groups.length === 0) {
        return JSON.stringify({ groups: [], note: 'User has not joined any groups yet.' });
      }
      return JSON.stringify({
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
      });
    },
    {
      name: 'list_my_groups',
      description:
        'List all expense groups the current user belongs to along with every member name, userId, email, and role.',
      schema: z.object({}),
    },
  );

  const getMyBalances = tool(
    async ({ groupQuery }) => {
      const groups = await getGroups();
      if (groups.length === 0) {
        return JSON.stringify({ totalOwed: 0, totalToReceive: 0, netBalance: 0, groups: [] });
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

        const youOweList = pairwise
          .filter((d) => d.fromUserId === currentUser.id)
          .map((d) => ({
            toUserId: d.toUserId,
            toName: userById.get(d.toUserId)?.name ?? 'Member',
            amount: roundCurrency(d.amount),
          }));

        const owedToYouList = pairwise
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
          youOweMembers: youOweList,
          owedToYouByMembers: owedToYouList,
        };
      });

      return JSON.stringify({
        overall: {
          totalOwed: roundCurrency(totalOwed),
          totalToReceive: roundCurrency(totalToReceive),
          netBalance: roundCurrency(totalToReceive - totalOwed),
        },
        groups: perGroup,
      });
    },
    {
      name: 'get_my_balances',
      description:
        'Get the current user overall net balance, how much they owe, how much is owed to them, and per-person debts across all groups or a specific group.',
      schema: z.object({
        groupQuery: z
          .string()
          .nullable()
          .optional()
          .describe('Optional group name or ID to filter to one group.'),
      }),
    },
  );

  const getGroupSettlementPlan = tool(
    async ({ groupQuery }) => {
      const groups = await getGroups();
      const group = findMatchingGroup(groups, groupQuery, context.groupId);
      if (!group) {
        return JSON.stringify({
          error: 'Could not identify which group to inspect. Please specify the group name.',
          availableGroups: groups.map((g) => ({ id: g.id, name: g.name })),
        });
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
            status
          )
        `,
        )
        .eq('group_id', group.id)
        .neq('splits.status', 'approved');

      const rows = (unsettledRows as RawExpenseRow[]) ?? [];
      const memberUsers = group.members.map((m) => m.user);
      const userById = new Map(memberUsers.map((u) => [u.id, u]));

      const userBalances = calculateUserBalances(rows, memberUsers).map((b) => ({
        userId: b.userId,
        name: b.user.name,
        totalOwed: roundCurrency(b.totalOwed),
        totalToReceive: roundCurrency(b.totalToReceive),
        netBalance: roundCurrency(b.netBalance),
      }));

      const pairwiseDebts = calculatePairwiseDebts(rows).map((d) => ({
        fromUserId: d.fromUserId,
        fromName: userById.get(d.fromUserId)?.name ?? 'Member',
        toUserId: d.toUserId,
        toName: userById.get(d.toUserId)?.name ?? 'Member',
        amount: roundCurrency(d.amount),
      }));

      const simplifiedTransfers = simplifyDebts(calculatePairwiseDebts(rows)).map((d) => ({
        fromUserId: d.fromUserId,
        fromName: userById.get(d.fromUserId)?.name ?? 'Member',
        toUserId: d.toUserId,
        toName: userById.get(d.toUserId)?.name ?? 'Member',
        amount: roundCurrency(d.amount),
      }));

      return JSON.stringify({
        groupId: group.id,
        groupName: group.name,
        groupPath: `/groups/${group.id}`,
        memberBalances: userBalances,
        directPairwiseDebts: pairwiseDebts,
        minimumSettlementTransfers: simplifiedTransfers,
      });
    },
    {
      name: 'get_group_settlement_plan',
      description:
        'Compute exact member balances, pairwise debts, and the simplified minimum-transfer settlement plan for a group.',
      schema: z.object({
        groupQuery: z
          .string()
          .nullable()
          .optional()
          .describe('Group name or ID. Defaults to the currently viewed group if applicable.'),
      }),
    },
  );

  const searchExpenses = tool(
    async ({ groupQuery, searchText, paidByQuery, statusFilter, startDate, endDate, limit }) => {
      const groups = await getGroups();
      if (groups.length === 0) return JSON.stringify({ expenses: [] });

      let targetGroupIds = groups.map((g) => g.id);
      let matchedGroup: GroupWithMembers | undefined;
      if (groupQuery?.trim()) {
        matchedGroup = findMatchingGroup(groups, groupQuery, context.groupId);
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

      const cappedLimit = Math.min(30, Math.max(1, limit ?? 15));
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

      if (searchText?.trim()) {
        query = query.ilike('title', `%${searchText.trim()}%`);
      }
      if (startDate?.trim()) {
        query = query.gte('date', startDate.trim());
      }
      if (endDate?.trim()) {
        query = query.lte('date', endDate.trim());
      }
      if (paidByQuery?.trim()) {
        const pool = matchedGroup
          ? matchedGroup.members
          : groups.flatMap((g) => g.members);
        const matches = findMatchingMembers(pool, paidByQuery);
        if (matches.length > 0) {
          query = query.in(
            'paid_by',
            Array.from(new Set(matches.map((m) => m.user_id))),
          );
        }
      }

      const { data, error } = await query.limit(statusFilter ? 60 : cappedLimit);
      if (error || !data) {
        return JSON.stringify({ expenses: [], error: error?.message });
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
      return JSON.stringify({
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
      });
    },
    {
      name: 'search_expenses',
      description:
        'Search and list expenses across groups or within a specific group by title keyword, date range, payer, or split status.',
      schema: z.object({
        groupQuery: z.string().nullable().optional(),
        searchText: z.string().nullable().optional().describe('Keyword in expense title'),
        paidByQuery: z.string().nullable().optional().describe('Payer name or email'),
        statusFilter: z
          .enum(['all', 'unsettled', 'my_pending', 'pending', 'paid', 'approved'])
          .nullable()
          .optional(),
        startDate: z.string().nullable().optional().describe('YYYY-MM-DD'),
        endDate: z.string().nullable().optional().describe('YYYY-MM-DD'),
        limit: z.number().int().min(1).max(30).nullable().optional(),
      }),
    },
  );

  const getMonthlySpendingSummary = tool(
    async ({ year, month, groupQuery }) => {
      const groups = await getGroups();
      if (groups.length === 0) return JSON.stringify({ totalGroupSpending: 0, myShareTotal: 0 });

      const now = new Date();
      const targetYear = year ?? now.getFullYear();
      const targetMonth = month ?? now.getMonth() + 1;

      const prevMonth = targetMonth === 1 ? 12 : targetMonth - 1;
      const prevYear = targetMonth === 1 ? targetYear - 1 : targetYear;

      let targetGroups = groups;
      if (groupQuery?.trim()) {
        const matched = findMatchingGroup(groups, groupQuery, context.groupId);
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

      return JSON.stringify({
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
      });
    },
    {
      name: 'get_monthly_spending_summary',
      description:
        'Analyze spending for a given month and year, including user personal share, total paid, month-over-month comparison, peak day, per-group breakdown, and member leaderboard.',
      schema: z.object({
        year: z.number().int().min(2020).max(2050).nullable().optional(),
        month: z.number().int().min(1).max(12).nullable().optional(),
        groupQuery: z.string().nullable().optional(),
      }),
    },
  );

  const getPendingActions = tool(
    async () => {
      const groups = await getGroups();
      if (groups.length === 0) {
        return JSON.stringify({ toPay: [], toApprove: [] });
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
          splits:expense_splits!inner(id, user_id, amount_owed, status)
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
            item.totalAmount += Number(split.amount_owed);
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
            item.totalAmount += Number(split.amount_owed);
            item.splitCount += 1;
            toApproveMap.set(key, item);
          }
        }
      }

      return JSON.stringify({
        pendingPaymentsToMake: Array.from(toPayMap.values()).map((x) => ({
          ...x,
          totalAmount: roundCurrency(x.totalAmount),
        })),
        paymentsAwaitingYourApproval: Array.from(toApproveMap.values()).map((x) => ({
          ...x,
          totalAmount: roundCurrency(x.totalAmount),
        })),
      });
    },
    {
      name: 'get_pending_actions',
      description:
        'List all pending expenses the user needs to pay (grouped by payee & group) AND all payments marked paid by others waiting for the user to approve.',
      schema: z.object({}),
    },
  );

  const preparePaymentWithQr = tool(
    async ({ payeeQuery, groupQuery, expenseId }) => {
      const groups = await getGroups();
      if (groups.length === 0) {
        return JSON.stringify({ error: 'You are not a member of any groups yet.' });
      }

      const explicitGroup = findMatchingGroup(groups, groupQuery, context.groupId);
      const searchGroups = groupQuery?.trim() && explicitGroup
        ? [explicitGroup]
        : explicitGroup
          ? [explicitGroup, ...groups.filter((g) => g.id !== explicitGroup.id)]
          : groups;

      // Collect candidate matches across groups
      const candidates: { group: GroupWithMembers; member: User }[] = [];
      for (const g of searchGroups) {
        const matches = findMatchingMembers(
          g.members.filter((m) => m.user_id !== currentUser.id),
          payeeQuery,
        );
        matches.forEach((m) => candidates.push({ group: g, member: m.user }));
      }

      if (candidates.length === 0) {
        return JSON.stringify({
          error: `Could not find a group member matching "${payeeQuery}".`,
        });
      }

      // Fetch full bank_qr for unique matched payee IDs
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

      // Query pending splits for current user owed to these payees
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
          splits:expense_splits!inner(id, user_id, amount_owed, status)
        `,
        )
        .in('group_id', targetGroupIds)
        .in('paid_by', uniquePayeeIds)
        .eq('splits.user_id', currentUser.id)
        .eq('splits.status', 'pending')
        .order('date', { ascending: false });

      if (expenseId?.trim()) {
        expQuery = expQuery.eq('id', expenseId.trim());
      }

      const { data: pendingRows } = await expQuery;
      const rows = (pendingRows as RawExpenseRow[]) ?? [];

      const emittedSummaries: {
        groupId: string;
        groupName: string;
        payeeName: string;
        hasBankQr: boolean;
        totalAmountOwed: number;
        pendingSplitCount: number;
      }[] = [];

      // Group pending rows by (groupId, payeeId)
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
              amountOwed: roundCurrency(Number(s.amount_owed)),
            })),
        );

        const totalOwed = roundCurrency(
          items.reduce((sum, item) => sum + item.amountOwed, 0),
        );

        const actionCard: AiCardAction = {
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
          expenseId: expenseId?.trim() || (items.length === 1 ? items[0].expenseId : undefined),
          splitId: expenseId?.trim() && items.length === 1 ? items[0].splitId : undefined,
          expenses: items,
        };
        collectedActions.push(actionCard);
        emittedSummaries.push({
          groupId: group.id,
          groupName: group.name,
          payeeName: payeeProfile.name,
          hasBankQr: Boolean(payeeProfile.bank_qr),
          totalAmountOwed: totalOwed,
          pendingSplitCount: items.length,
        });
      }

      // If no pending splits exist, still show QR card for the primary matched candidate so the user can view/scan their Bank QR
      if (emittedSummaries.length === 0) {
        const primary = candidates[0];
        const payeeProfile = profileById.get(primary.member.id);
        if (payeeProfile) {
          collectedActions.push({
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
          emittedSummaries.push({
            groupId: primary.group.id,
            groupName: primary.group.name,
            payeeName: payeeProfile.name,
            hasBankQr: Boolean(payeeProfile.bank_qr),
            totalAmountOwed: 0,
            pendingSplitCount: 0,
          });
        }
      }

      return JSON.stringify({
        paymentCardsShownInUi: emittedSummaries,
        note: 'Interactive payment card(s) with the payee Bank QR (if uploaded) and Confirm & Mark Paid button have been attached to the chat response.',
      });
    },
    {
      name: 'prepare_payment_with_qr',
      description:
        'Fetch the recipient Bank QR code and pending splits owed by the user to that person, and attach an interactive Payment + QR confirmation card in the chat UI. Use this whenever the user asks to pay, settle up with someone, or see someone Bank QR.',
      schema: z.object({
        payeeQuery: z.string().describe('Name or email of the person to pay.'),
        groupQuery: z.string().nullable().optional().describe('Optional group name or ID.'),
        expenseId: z.string().nullable().optional().describe('Optional specific expense UUID.'),
      }),
    },
  );

  const prepareExpenseDraft = tool(
    async ({ groupQuery, title, totalAmount, date, notes, participantQueries, customSplits }) => {
      const groups = await getGroups();
      const group = findMatchingGroup(groups, groupQuery, context.groupId);
      if (!group) {
        return JSON.stringify({
          error: 'Could not determine which group to add the expense to. Please ask the user which group.',
          availableGroups: groups.map((g) => ({ id: g.id, name: g.name })),
        });
      }

      if (totalAmount <= 0) {
        return JSON.stringify({ error: 'Total amount must be greater than 0.' });
      }

      let resolvedSplits: { userId: string; name: string; amountOwed: number }[] = [];

      if (customSplits && customSplits.length > 0) {
        for (const item of customSplits) {
          const matches =
            item.memberQuery.toLowerCase() === 'me' ||
            item.memberQuery.toLowerCase() === 'self'
              ? group.members.filter((m) => m.user_id === currentUser.id)
              : findMatchingMembers(group.members, item.memberQuery);

          if (matches.length === 0) {
            return JSON.stringify({
              error: `Member "${item.memberQuery}" not found in group "${group.name}".`,
              members: group.members.map((m) => m.user.name),
            });
          }
          resolvedSplits.push({
            userId: matches[0].user_id,
            name: matches[0].user.name,
            amountOwed: roundCurrency(item.amount),
          });
        }
      } else {
        let selectedMembers = group.members;
        if (participantQueries && participantQueries.length > 0) {
          const pickedMap = new Map<string, (typeof group.members)[number]>();
          for (const pq of participantQueries) {
            const matches =
              pq.toLowerCase() === 'me' || pq.toLowerCase() === 'self'
                ? group.members.filter((m) => m.user_id === currentUser.id)
                : findMatchingMembers(group.members, pq);
            if (matches.length === 0) {
              return JSON.stringify({
                error: `Member "${pq}" not found in group "${group.name}".`,
                members: group.members.map((m) => m.user.name),
              });
            }
            pickedMap.set(matches[0].user_id, matches[0]);
          }
          // Always ensure current user is included if they said "split with X" unless specified otherwise? Wait: if user listed explicit names without "me", include what was requested, or let LLM include "me" in participantQueries!
          selectedMembers = Array.from(pickedMap.values());
        }

        if (selectedMembers.length === 0) {
          return JSON.stringify({ error: 'No valid participants found.' });
        }

        const count = selectedMembers.length;
        const baseShare = Math.floor((totalAmount / count) * 100) / 100;
        const remainder = roundCurrency(totalAmount - baseShare * count);

        resolvedSplits = selectedMembers.map((m, idx) => ({
          userId: m.user_id,
          name: m.user.name,
          amountOwed: idx === 0 ? roundCurrency(baseShare + remainder) : baseShare,
        }));
      }

      const splitSum = roundCurrency(
        resolvedSplits.reduce((acc, s) => acc + s.amountOwed, 0),
      );
      if (Math.abs(splitSum - totalAmount) > 0.02) {
        return JSON.stringify({
          error: `Custom split amounts sum to ${splitSum}, which does not match total ${totalAmount}.`,
        });
      }

      const targetDate = date?.trim() || context.currentDate || new Date().toISOString().slice(0, 10);

      collectedActions.push({
        id: randomUUID(),
        type: 'create_expense',
        groupId: group.id,
        groupName: group.name,
        title: title.trim(),
        totalAmount: roundCurrency(totalAmount),
        date: targetDate,
        notes: notes?.trim() ?? '',
        splits: resolvedSplits,
      });

      return JSON.stringify({
        draftCreated: true,
        groupName: group.name,
        title: title.trim(),
        totalAmount: roundCurrency(totalAmount),
        date: targetDate,
        splits: resolvedSplits,
        note: 'Interactive expense draft card has been attached so the user can review and click Confirm & Add Expense.',
      });
    },
    {
      name: 'prepare_expense_draft',
      description:
        'Prepare a new expense draft (paid by the current user) with equal or custom splits across group members, and attach an interactive confirmation card in the UI. Nothing is saved until the user clicks Confirm.',
      schema: z.object({
        groupQuery: z.string().nullable().optional().describe('Group name or ID.'),
        title: z.string().describe('Short description/title of the expense.'),
        totalAmount: z.number().positive().describe('Total bill amount.'),
        date: z.string().nullable().optional().describe('Expense date YYYY-MM-DD (defaults to today).'),
        notes: z.string().nullable().optional(),
        participantQueries: z
          .array(z.string())
          .nullable()
          .optional()
          .describe('Names/emails (or "me") to split equally among. Omit or pass empty to split among all group members.'),
        customSplits: z
          .array(
            z.object({
              memberQuery: z.string(),
              amount: z.number().nonnegative(),
            }),
          )
          .nullable()
          .optional()
          .describe('Exact per-person split amounts if not split evenly.'),
      }),
    },
  );

  const prepareApprovePayment = tool(
    async ({ fromUserQuery, groupQuery }) => {
      const groups = await getGroups();
      const group = findMatchingGroup(groups, groupQuery, context.groupId);
      const searchGroups = group ? [group] : groups;

      const candidates: { group: GroupWithMembers; member: User }[] = [];
      for (const g of searchGroups) {
        const matches = findMatchingMembers(
          g.members.filter((m) => m.user_id !== currentUser.id),
          fromUserQuery,
        );
        matches.forEach((m) => candidates.push({ group: g, member: m.user }));
      }

      if (candidates.length === 0) {
        return JSON.stringify({ error: `No group member found matching "${fromUserQuery}".` });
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
          splits:expense_splits!inner(id, user_id, amount_owed, status)
        `,
        )
        .in('group_id', targetGroupIds)
        .eq('paid_by', currentUser.id)
        .in('splits.user_id', targetUserIds)
        .eq('splits.status', 'paid');

      const rows = (paidRows as RawExpenseRow[]) ?? [];
      if (rows.length === 0) {
        return JSON.stringify({
          found: 0,
          note: `No payments marked as paid by "${fromUserQuery}" are currently awaiting your approval.`,
        });
      }

      const emitted: { groupName: string; fromUserName: string; totalAmount: number; count: number }[] = [];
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
                  amountOwed: roundCurrency(Number(s.amount_owed)),
                })),
            );

          const total = roundCurrency(items.reduce((acc, i) => acc + i.amountOwed, 0));
          collectedActions.push({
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
          emitted.push({
            groupName: matchedGroup.name,
            fromUserName: matchedMember.name,
            totalAmount: total,
            count: items.length,
          });
        }
      }

      return JSON.stringify({
        approvalCardsShownInUi: emitted,
        note: 'Interactive approval card(s) attached so the user can confirm.',
      });
    },
    {
      name: 'prepare_approve_payment',
      description:
        'Find payments marked as paid by another member that are awaiting the current user approval, and attach an interactive approval confirmation card.',
      schema: z.object({
        fromUserQuery: z.string().describe('Name or email of the member who paid you.'),
        groupQuery: z.string().nullable().optional(),
      }),
    },
  );

  return [
    listMyGroups,
    getMyBalances,
    getGroupSettlementPlan,
    searchExpenses,
    getMonthlySpendingSummary,
    getPendingActions,
    preparePaymentWithQr,
    prepareExpenseDraft,
    prepareApprovePayment,
  ];
}

export async function runLedgerChatGraph(params: {
  supabase: SupabaseClient;
  currentUser: LedgerUserIdentity;
  messages: { role: 'user' | 'assistant'; content: string }[];
  context: LedgerChatContext;
}): Promise<{ reply: string; actions: AiCardAction[] }> {
  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) {
    throw new Error('GROQ_API_KEY is not configured in environment variables.');
  }

  const { supabase, currentUser, messages, context } = params;
  const collectedActions: AiCardAction[] = [];
  const tools = createLedgerTools(supabase, currentUser, context, collectedActions);

  let currentGroupName: string | null = null;
  if (context.groupId) {
    const { data: g } = await supabase
      .from('groups')
      .select('name')
      .eq('id', context.groupId)
      .maybeSingle();
    currentGroupName = (g as { name: string } | null)?.name ?? null;
  }

  const model = new ChatGroq({
    apiKey,
    model: 'qwen/qwen3.8-27b',
    temperature: 0.1,
    maxTokens: 1024,
  }).bindTools(tools);

  const today = context.currentDate || new Date().toISOString().slice(0, 10);
  const systemPrompt = new SystemMessage(
    [
      `You are Hisaab AI, a crisp, helpful expense-ledger assistant inside the Hisaab app.`,
      `Current user: ${currentUser.name} (${currentUser.email}, userId: ${currentUser.id}).`,
      `Today's date: ${today}. Currency: INR/NPR formatted with ₹ (Rs.).`,
      context.groupId
        ? `Active page context: User is currently viewing group "${currentGroupName ?? context.groupId}" (groupId: ${context.groupId}). When the user says "this group" or "here" or omits the group name for group actions/queries, default to this group.`
        : `Active page context: ${context.pathname || '/dashboard'}.`,
      `Strict rules:`,
      `- Always use the provided tools to fetch real ledger data before answering numbers, balances, expenses, or settlements. Never guess amounts.`,
      `- If the user wants to pay someone, settle a debt, or see a recipient's QR code, ALWAYS call \`prepare_payment_with_qr\` so their Bank QR card & confirmation button appear in the UI.`,
      `- If the user asks to add/log an expense, call \`list_my_groups\` if needed to verify members, then call \`prepare_expense_draft\` (remember to include "me" in participantQueries when the user says "split evenly with X" and expects to share the bill!).`,
      `- If the user asks to approve a payment received from someone, call \`prepare_approve_payment\`.`,
      `- Keep answers concise, structured, and easy to scan. When referencing an expense or group, you may include markdown links using the exact \`expensePath\` (/expenses/...) or \`groupPath\` (/groups/...) returned by tools.`,
    ].join('\n'),
  );

  const toolNode = new ToolNode(tools);

  const callModel = async (state: typeof MessagesAnnotation.State) => {
    const response = await model.invoke([systemPrompt, ...state.messages]);
    return { messages: [response] };
  };

  const graph = new StateGraph(MessagesAnnotation)
    .addNode('agent', callModel)
    .addNode('tools', toolNode)
    .addEdge(START, 'agent')
    .addConditionalEdges('agent', toolsCondition, {
      tools: 'tools',
      [END]: END,
    })
    .addEdge('tools', 'agent')
    .compile();

  const recentMessages: BaseMessage[] = messages
    .slice(-12)
    .map((m) =>
      m.role === 'user'
        ? new HumanMessage(m.content)
        : new AIMessage(m.content),
    );

  const result = await graph.invoke(
    { messages: recentMessages },
    { recursionLimit: 12 },
  );

  const lastMessage = result.messages[result.messages.length - 1];
  const rawContent = lastMessage?.content;
  const reply =
    typeof rawContent === 'string'
      ? rawContent
      : Array.isArray(rawContent)
        ? rawContent
            .map((part) => (typeof part === 'string' ? part : 'text' in part ? part.text : ''))
            .join('')
        : 'I could not generate a response.';

  return {
    reply: reply.trim(),
    actions: collectedActions,
  };
}
