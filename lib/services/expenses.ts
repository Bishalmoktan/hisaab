"use server";

import { createClient } from "@/lib/supabase/server";
import type {
  ExpenseWithDetails,
  GroupExpensesFilter,
  GroupUnsettledExpense,
  PaginatedExpensesResult,
  SplitInput,
  UserMonthlyExpense,
  UserNetBalance,
  User,
} from "@/lib/types";
import { revalidatePath } from "next/cache";
import { sendNotificationToUser } from "../actions/notify";

const EXPENSE_LITE_SELECT = `
  *,
  payer:users!expenses_paid_by_fkey(id, name, email, avatar_url, created_at),
  splits:expense_splits(*)
`;

export async function getGroupExpenses(
  groupId: string,
): Promise<ExpenseWithDetails[]> {
  const supabase = await createClient();

  const { data, error } = await supabase
    .from("expenses")
    .select(EXPENSE_LITE_SELECT)
    .eq("group_id", groupId)
    .order("date", { ascending: false })
    .order("created_at", { ascending: false });

  if (error) {
    console.error("getGroupExpenses error:", error);
    return [];
  }

  return (data as ExpenseWithDetails[]) ?? [];
}

/**
 * Fetch paginated & filtered expenses for a group (20 per page by default).
 * Omits `bank_qr` from nested user objects to keep payloads small;
 * QR codes are resolved from `group.members`.
 */
export async function getGroupExpensesPaginated(
  groupId: string,
  filter: GroupExpensesFilter = {},
): Promise<PaginatedExpensesResult> {
  const supabase = await createClient();
  const page = Math.max(1, filter.page ?? 1);
  const pageSize = Math.min(50, Math.max(1, filter.pageSize ?? 20));
  const search = filter.search?.trim() ?? "";
  const paidBy = filter.paidBy && filter.paidBy !== "all" ? filter.paidBy : null;
  const status = filter.status ?? "all";

  const from = (page - 1) * pageSize;
  const to = from + pageSize - 1;

  // Fast single-query path when no split-status filter is active
  if (status === "all") {
    let query = supabase
      .from("expenses")
      .select(EXPENSE_LITE_SELECT, { count: "exact" })
      .eq("group_id", groupId);

    if (search) {
      query = query.ilike("title", `%${search}%`);
    }
    if (paidBy) {
      query = query.eq("paid_by", paidBy);
    }

    const { data, count, error } = await query
      .order("date", { ascending: false })
      .order("created_at", { ascending: false })
      .range(from, to);

    if (error) {
      console.error("getGroupExpensesPaginated error:", error);
      return { expenses: [], totalCount: 0, page, pageSize, totalPages: 1 };
    }

    const totalCount = count ?? 0;
    return {
      expenses: (data as ExpenseWithDetails[]) ?? [],
      totalCount,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(totalCount / pageSize)),
    };
  }

  // Status-filtered path: fetch lightweight IDs + split statuses first
  let currentUserId: string | null = null;
  if (status === "my_pending") {
    const {
      data: { user },
    } = await supabase.auth.getUser();
    currentUserId = user?.id ?? null;
  }

  let idQuery = supabase
    .from("expenses")
    .select("id, paid_by, splits:expense_splits(user_id, status)")
    .eq("group_id", groupId);

  if (search) {
    idQuery = idQuery.ilike("title", `%${search}%`);
  }
  if (paidBy) {
    idQuery = idQuery.eq("paid_by", paidBy);
  }

  const { data: candidateRows, error: idError } = await idQuery
    .order("date", { ascending: false })
    .order("created_at", { ascending: false });

  if (idError || !candidateRows) {
    console.error("getGroupExpensesPaginated status query error:", idError);
    return { expenses: [], totalCount: 0, page, pageSize, totalPages: 1 };
  }

  const matchingIds = (
    candidateRows as {
      id: string;
      paid_by: string;
      splits: { user_id: string; status: "pending" | "paid" | "approved" }[];
    }[]
  )
    .filter((row) => {
      const splits = row.splits ?? [];
      if (status === "unsettled") {
        return splits.some((s) => s.status !== "approved");
      }
      if (status === "my_pending") {
        return (
          currentUserId !== null &&
          row.paid_by !== currentUserId &&
          splits.some((s) => s.user_id === currentUserId && s.status === "pending")
        );
      }
      if (status === "paid") {
        return splits.some((s) => s.status === "paid");
      }
      if (status === "approved") {
        return splits.length > 0 && splits.every((s) => s.status === "approved");
      }
      return true;
    })
    .map((r) => r.id);

  const totalCount = matchingIds.length;
  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
  const pageIds = matchingIds.slice(from, to + 1);

  if (pageIds.length === 0) {
    return { expenses: [], totalCount, page, pageSize, totalPages };
  }

  const { data, error } = await supabase
    .from("expenses")
    .select(EXPENSE_LITE_SELECT)
    .in("id", pageIds)
    .order("date", { ascending: false })
    .order("created_at", { ascending: false });

  if (error) {
    console.error("getGroupExpensesPaginated fetch page error:", error);
    return { expenses: [], totalCount: 0, page, pageSize, totalPages: 1 };
  }

  return {
    expenses: (data as ExpenseWithDetails[]) ?? [],
    totalCount,
    page,
    pageSize,
    totalPages,
  };
}

/**
 * Fetch lightweight unsettled expenses for a group (only non-approved splits, no user joins).
 * Used to compute exact group balances, pairwise debts, and per-user breakdown fast.
 */
export async function getGroupUnsettledSummary(
  groupId: string,
): Promise<GroupUnsettledExpense[]> {
  const supabase = await createClient();

  const { data, error } = await supabase
    .from("expenses")
    .select(
      `
      id,
      title,
      date,
      total_amount,
      paid_by,
      splits:expense_splits!inner(
        user_id,
        amount_owed,
        status
      )
    `,
    )
    .eq("group_id", groupId)
    .neq("splits.status", "approved")
    .order("date", { ascending: false })
    .order("created_at", { ascending: false });

  if (error) {
    console.error("getGroupUnsettledSummary error:", error);
    return [];
  }

  return (data as GroupUnsettledExpense[]) ?? [];
}

/**
 * Fetch settled expenses between the current user and another user on demand
 * when inspecting the per-user breakdown dialog.
 */
export async function getPairwiseSettledExpenses(
  groupId: string,
  otherUserId: string,
): Promise<GroupUnsettledExpense[]> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return [];

  const { data, error } = await supabase
    .from("expenses")
    .select(
      `
      id,
      title,
      date,
      total_amount,
      paid_by,
      splits:expense_splits!inner(
        user_id,
        amount_owed,
        status
      )
    `,
    )
    .eq("group_id", groupId)
    .in("paid_by", [user.id, otherUserId])
    .eq("splits.status", "approved")
    .in("splits.user_id", [user.id, otherUserId])
    .order("date", { ascending: false })
    .limit(50);

  if (error) {
    console.error("getPairwiseSettledExpenses error:", error);
    return [];
  }

  return ((data as GroupUnsettledExpense[]) ?? []).filter((exp) =>
    exp.paid_by === otherUserId
      ? exp.splits.some((s) => s.user_id === user.id)
      : exp.splits.some((s) => s.user_id === otherUserId),
  );
}

export async function getExpenseById(
  expenseId: string,
): Promise<ExpenseWithDetails | null> {
  const supabase = await createClient();

  const { data, error } = await supabase
    .from("expenses")
    .select(
      `
      *,
      payer:users!expenses_paid_by_fkey(*),
      splits:expense_splits(
        *,
        user:users(*)
      )
    `,
    )
    .eq("id", expenseId)
    .maybeSingle();

  if (error || !data) return null;
  return data as ExpenseWithDetails;
}

export async function getRecentExpenses(
  limit = 10,
  knownUserId?: string,
  knownGroupIds?: string[],
): Promise<ExpenseWithDetails[]> {
  const supabase = await createClient();
  let groupIds = knownGroupIds;

  if (!groupIds) {
    let userId = knownUserId;
    if (!userId) {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) return [];
      userId = user.id;
    }

    const { data: memberships } = await supabase
      .from("group_members")
      .select("group_id")
      .eq("user_id", userId);

    if (!memberships?.length) return [];
    groupIds = (memberships as { group_id: string }[]).map(
      (m) => m.group_id,
    );
  }

  if (groupIds.length === 0) return [];

  const { data, error } = await supabase
    .from("expenses")
    .select(EXPENSE_LITE_SELECT)
    .in("group_id", groupIds)
    .order("date", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(limit);

  if (error) return [];
  return (data as ExpenseWithDetails[]) ?? [];
}

/**
 * Compute overall net balance for a user using only unsettled splits
 * (avoids loading thousands of historical expenses & user profiles on the dashboard).
 */
export async function getMyDashboardBalance(
  user: User,
  groupIds: string[],
): Promise<UserNetBalance | null> {
  if (groupIds.length === 0) return null;
  const supabase = await createClient();

  const { data, error } = await supabase
    .from("expenses")
    .select(
      `
      paid_by,
      splits:expense_splits!inner(
        user_id,
        amount_owed,
        status
      )
    `,
    )
    .in("group_id", groupIds)
    .neq("splits.status", "approved");

  if (error || !data) return null;

  let totalOwed = 0;
  let totalToReceive = 0;

  for (const exp of data as {
    paid_by: string;
    splits: { user_id: string; amount_owed: number; status: string }[];
  }[]) {
    for (const split of exp.splits) {
      if (split.status === "approved" || split.user_id === exp.paid_by) continue;
      const amt = Number(split.amount_owed);
      if (split.user_id === user.id) {
        totalOwed += amt;
      } else if (exp.paid_by === user.id) {
        totalToReceive += amt;
      }
    }
  }

  return {
    userId: user.id,
    user,
    totalOwed,
    totalToReceive,
    netBalance: totalToReceive - totalOwed,
  };
}

export async function createExpense(
  groupId: string,
  title: string,
  totalAmount: number,
  date: string,
  notes: string,
  splits: SplitInput[],
): Promise<{ success: boolean; message?: string; expense?: any }> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return { success: false, message: "Not authenticated" };
  }

  // Validate splits sum
  const splitsTotal = splits.reduce((sum, s) => sum + Number(s.amountOwed), 0);
  const diff = Math.abs(splitsTotal - totalAmount);
  if (diff > 0.01) {
    return {
      success: false,
      message: `Split amounts (${splitsTotal.toFixed(2)}) must equal total amount (${totalAmount.toFixed(2)})`,
    };
  }

  if (splits.length === 0) {
    return { success: false, message: "At least one participant is required" };
  }
  if (splits.some((s) => s.amountOwed < 0)) {
    return { success: false, message: "Amounts must be >= 0" };
  }

  const { data: expense, error: expenseError } = await supabase
    .from("expenses")
    .insert({
      group_id: groupId,
      paid_by: user.id,
      title: title.trim(),
      total_amount: totalAmount,
      date,
      description: notes.trim(),
    })
    .select()
    .single();

  if (expenseError || !expense) {
    return {
      success: false,
      message: expenseError?.message ?? "Failed to create expense",
    };
  }

  const { error: splitsError } = await supabase.from("expense_splits").insert(
    splits.map((s) => ({
      expense_id: expense.id,
      user_id: s.userId,
      amount_owed: s.amountOwed,
      status:
        s.userId === user.id ? ("approved" as const) : ("pending" as const),
    })),
  );

  if (splitsError) {
    await supabase.from("expenses").delete().eq("id", expense.id);
    return { success: false, message: splitsError.message };
  }

  revalidatePath(`/groups/${groupId}`);
  revalidatePath("/dashboard");

  supabase.functions
    .invoke("send-email", {
      body: {
        expenseId: expense.id,
      },
      headers: {
        Authorization: `Bearer ${process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY}`,
      },
    })
    .then(() => console.log("Email function triggered"))
    .catch((error) => console.error("Error invoking send-email:", error));

  return { success: true, expense };
}

export async function markSplitAsPaid(
  splitId: string,
  expenseId: string,
): Promise<{ success: boolean; message?: string }> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return { success: false, message: "Not authenticated" };
  }

  const { error } = await supabase
    .from("expense_splits")
    .update({ status: "paid", paid_at: new Date().toISOString() })
    .eq("id", splitId)
    .eq("user_id", user.id)
    .eq("status", "pending");

  if (error) {
    return { success: false, message: error.message };
  }

  const { data: expense } = await supabase
    .from("expenses")
    .select("group_id")
    .eq("id", expenseId)
    .single();

  if (expense) {
    revalidatePath(`/groups/${expense.group_id}`);
    revalidatePath(`/expenses/${expenseId}`);
    revalidatePath("/dashboard");

    const { data: expenseDetails } = await supabase
      .from("expenses")
      .select("title, paid_by, payer:users!expenses_paid_by_fkey(name)")
      .eq("id", expenseId)
      .single();

    if (expenseDetails) {
      try {
        await sendNotificationToUser(expenseDetails.paid_by, {
          title: "Payment Update",
          body: `${
            user.user_metadata?.name || "Someone"
          } marked their share as paid for "${expenseDetails.title}"`,
          url: `/expenses/${expenseId}`,
        });
      } catch (err) {
        console.error("Push notification failed:", err);
      }
    }
  }

  return { success: true };
}

export async function approveSplit(
  splitId: string,
  expenseId: string,
): Promise<{ success: boolean; message?: string }> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return { success: false, message: "Not authenticated" };
  }

  // Verify current user is the payer
  const { data: expense } = await supabase
    .from("expenses")
    .select("group_id, paid_by, title")
    .eq("id", expenseId)
    .eq("paid_by", user.id)
    .maybeSingle();

  if (!expense) {
    return {
      success: false,
      message: "Not authorized to approve this payment",
    };
  }

  const { data: updatedSplit, error } = await supabase
    .from("expense_splits")
    .update({ status: "approved", approved_at: new Date().toISOString() })
    .eq("id", splitId)
    .eq("status", "paid")
    .select("user_id, amount_owed")
    .maybeSingle();

  if (error) {
    return { success: false, message: error.message };
  }

  if (updatedSplit) {
    try {
      await sendNotificationToUser(updatedSplit.user_id, {
        title: "Payment Approved",
        body: `Your payment of Rs.${updatedSplit.amount_owed} for "${expense.title}" has been approved ✅`,
        url: `/expenses/${expenseId}`,
      });
    } catch (err) {
      console.error("Push failed:", err);
    }
  }

  revalidatePath(`/groups/${expense.group_id}`);
  revalidatePath(`/expenses/${expenseId}`);
  revalidatePath("/dashboard");
  return { success: true };
}

export async function rejectSplit(
  splitId: string,
  expenseId: string,
): Promise<{ success: boolean; message?: string }> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return { success: false, message: "Not authenticated" };
  }

  const { data: expense } = await supabase
    .from("expenses")
    .select("group_id, paid_by, title")
    .eq("id", expenseId)
    .eq("paid_by", user.id)
    .maybeSingle();

  if (!expense) {
    return { success: false, message: "Not authorized" };
  }

  const { data: rejectedSplit, error } = await supabase
    .from("expense_splits")
    .update({ status: "pending", paid_at: null })
    .eq("id", splitId)
    .eq("status", "paid")
    .select("user_id, amount_owed")
    .maybeSingle();

  if (error) {
    return { success: false, message: error.message };
  }

  if (rejectedSplit) {
    try {
      await sendNotificationToUser(rejectedSplit.user_id, {
        title: "Payment Rejected",
        body: `Your payment of Rs.${rejectedSplit.amount_owed} for "${expense.title}" has been rejected ❌`,
        url: `/expenses/${expenseId}`,
      });
    } catch (err) {
      console.error("Push failed:", err);
    }
  }

  revalidatePath(`/groups/${expense.group_id}`);
  revalidatePath(`/expenses/${expenseId}`);
  return { success: true };
}

export async function deleteExpense(
  expenseId: string,
  groupId: string,
): Promise<{ success: boolean; message?: string }> {
  const supabase = await createClient();

  const { error } = await supabase
    .from("expenses")
    .delete()
    .eq("id", expenseId);
  if (error) {
    return { success: false, message: error.message };
  }

  revalidatePath(`/groups/${groupId}`);
  revalidatePath("/dashboard");
  return { success: true };
}

export async function markDebtAsPaidForUser(
  groupId: string,
  toUserId: string,
): Promise<{ success: boolean; message?: string; count?: number }> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return { success: false, message: "Not authenticated" };
  }

  // Get all expenses paid by the toUserId in the group
  const { data: expenses, error: expensesError } = await supabase
    .from("expenses")
    .select("id")
    .eq("group_id", groupId)
    .eq("paid_by", toUserId);

  if (expensesError || !expenses) {
    return { success: false, message: "Failed to fetch expenses" };
  }

  const expenseIds = expenses.map((e) => e.id);

  if (expenseIds.length === 0) {
    return { success: true, count: 0 };
  }

  // Get all pending splits for the current user in these expenses
  const { data: splits, error: splitsError } = await supabase
    .from("expense_splits")
    .select("id, expense_id")
    .in("expense_id", expenseIds)
    .eq("user_id", user.id)
    .eq("status", "pending");

  if (splitsError || !splits) {
    return { success: false, message: "Failed to fetch splits" };
  }

  if (splits.length === 0) {
    return { success: true, count: 0 };
  }

  // Mark all as paid
  const { error: updateError } = await supabase
    .from("expense_splits")
    .update({ status: "paid", paid_at: new Date().toISOString() })
    .in(
      "id",
      splits.map((s) => s.id),
    )
    .eq("user_id", user.id)
    .eq("status", "pending");

  if (updateError) {
    return { success: false, message: updateError.message };
  }

  revalidatePath(`/groups/${groupId}`);
  revalidatePath("/dashboard");

  return { success: true, count: splits.length };
}

export async function approveDebtPaymentsFromUser(
  groupId: string,
  fromUserId: string,
): Promise<{ success: boolean; message?: string; count?: number }> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return { success: false, message: "Not authenticated" };
  }

  // Get all expenses owned by current user in the group
  const { data: expenses, error: expensesError } = await supabase
    .from("expenses")
    .select("id")
    .eq("group_id", groupId)
    .eq("paid_by", user.id);

  if (expensesError || !expenses) {
    return { success: false, message: "Failed to fetch expenses" };
  }

  const expenseIds = expenses.map((e) => e.id);

  if (expenseIds.length === 0) {
    return { success: true, count: 0 };
  }

  // Get all paid splits from the specific user for these expenses
  const { data: splits, error: splitsError } = await supabase
    .from("expense_splits")
    .select("id, user_id, amount_owed, expense_id")
    .in("expense_id", expenseIds)
    .eq("user_id", fromUserId)
    .eq("status", "paid");

  if (splitsError || !splits) {
    return { success: false, message: "Failed to fetch splits" };
  }

  if (splits.length === 0) {
    return { success: true, count: 0 };
  }

  // Mark all as approved
  const { error: updateError } = await supabase
    .from("expense_splits")
    .update({ status: "approved", approved_at: new Date().toISOString() })
    .in(
      "id",
      splits.map((s) => s.id),
    )
    .eq("user_id", fromUserId)
    .eq("status", "paid");

  if (updateError) {
    return { success: false, message: updateError.message };
  }

  // Send notification to user whose payments were approved
  for (const split of splits) {
    try {
      const { data: expense } = await supabase
        .from("expenses")
        .select("title")
        .eq("id", split.expense_id)
        .single();

      if (expense) {
        await sendNotificationToUser(split.user_id, {
          title: "Payment Approved",
          body: `Your payment of Rs.${split.amount_owed} for "${expense.title}" has been approved ✅`,
          url: `/expenses/${split.expense_id}`,
        });
      }
    } catch (err) {
      console.error("Push notification failed for split:", err);
    }
  }

  revalidatePath(`/groups/${groupId}`);
  revalidatePath("/dashboard");

  return { success: true, count: splits.length };
}

function getMonthDateRange(year: number, month: number) {
  const lastDay = new Date(year, month, 0).getDate();
  const mm = String(month).padStart(2, "0");
  return {
    startDate: `${year}-${mm}-01`,
    endDate: `${year}-${mm}-${String(lastDay).padStart(2, "0")}`,
  };
}

export async function getUserGroupIds(knownUserId?: string): Promise<string[]> {
  const supabase = await createClient();
  let userId = knownUserId;
  if (!userId) {
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return [];
    userId = user.id;
  }

  const { data: memberships } = await supabase
    .from("group_members")
    .select("group_id")
    .eq("user_id", userId);

  if (!memberships?.length) return [];
  return (memberships as { group_id: string }[]).map((m) => m.group_id);
}

// Get monthly expenses for dashboard charts
export async function getMonthlyExpensesData(
  year: number,
  month: number,
  knownUserId?: string,
  knownGroupIds?: string[],
) {
  const supabase = await createClient();
  let groupIds = knownGroupIds;

  if (!groupIds) {
    let userId = knownUserId;
    if (!userId) {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) return null;
      userId = user.id;
    }

    const { data: memberships } = await supabase
      .from("group_members")
      .select("group_id")
      .eq("user_id", userId);

    if (!memberships?.length) return null;
    groupIds = (memberships as { group_id: string }[]).map(
      (m) => m.group_id,
    );
  }

  if (groupIds.length === 0) return null;

  const { startDate, endDate } = getMonthDateRange(year, month);

  const { data: expenses, error } = await supabase
    .from("expenses")
    .select(
      `
      id,
      date,
      title,
      total_amount,
      paid_by,
      splits:expense_splits(
        user_id,
        amount_owed
      )
    `,
    )
    .in("group_id", groupIds)
    .gte("date", startDate)
    .lte("date", endDate)
    .order("date", { ascending: true });

  if (error) {
    console.error("getMonthlyExpensesData error:", error);
    return null;
  }

  return {
    expenses: expenses ?? [],
    month,
    year,
  };
}

// Get daily expense breakdown for a month
export async function getMonthlyExpensesByDay(year: number, month: number) {
  const data = await getMonthlyExpensesData(year, month);
  if (!data) return [];

  const dayMap = new Map<
    string,
    { date: string; totalAmount: number; count: number }
  >();

  data.expenses.forEach((expense) => {
    const date = expense.date;
    const existing = dayMap.get(date) ?? {
      date,
      totalAmount: 0,
      count: 0,
    };
    dayMap.set(date, {
      date,
      totalAmount: existing.totalAmount + Number(expense.total_amount),
      count: existing.count + 1,
    });
  });

  return Array.from(dayMap.values()).sort((a, b) =>
    a.date.localeCompare(b.date),
  );
}

// Get all months with expenses for a year
export async function getUserExpenseMonths(
  year?: number,
  knownUserId?: string,
  knownGroupIds?: string[],
) {
  const supabase = await createClient();
  let groupIds = knownGroupIds;

  if (!groupIds) {
    let userId = knownUserId;
    if (!userId) {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) return [];
      userId = user.id;
    }

    const { data: memberships } = await supabase
      .from("group_members")
      .select("group_id")
      .eq("user_id", userId);

    if (!memberships?.length) return [];
    groupIds = (memberships as { group_id: string }[]).map(
      (m) => m.group_id,
    );
  }

  if (groupIds.length === 0) return [];

  const targetYear = year ?? new Date().getFullYear();
  const startDate = `${targetYear}-01-01`;
  const endDate = `${targetYear}-12-31`;

  const { data: expenses } = await supabase
    .from("expenses")
    .select("date")
    .in("group_id", groupIds)
    .gte("date", startDate)
    .lte("date", endDate);

  if (!expenses) return [];

  const months = new Set<number>();
  expenses.forEach((expense) => {
    const monthNum = Number(expense.date.slice(5, 7));
    if (monthNum >= 1 && monthNum <= 12) {
      months.add(monthNum);
    }
  });

  return Array.from(months).sort((a, b) => a - b);
}

// Get group members expense summary for leaderboard
export async function getGroupMembersExpenseSummary(
  groupId: string,
  year: number,
  month: number,
) {
  const supabase = await createClient();

  const { startDate, endDate } = getMonthDateRange(year, month);

  // Get group members
  const { data: members } = await supabase
    .from("group_members")
    .select("user_id, user:users(*)")
    .eq("group_id", groupId);

  if (!members?.length) return [];

  // Get all expenses for the month in this group
  const { data: expenses } = await supabase
    .from("expenses")
    .select(
      `
      id,
      paid_by,
      total_amount,
      splits:expense_splits(
        user_id,
        amount_owed
      )
    `,
    )
    .eq("group_id", groupId)
    .gte("date", startDate)
    .lte("date", endDate);

  // Calculate expenses for each member
  const memberExpenses = new Map<string, { total: number; paid: number }>();

  members.forEach((member) => {
    memberExpenses.set(member.user_id, { total: 0, paid: 0 });
  });

  expenses?.forEach((expense) => {
    // Add amount paid
    const existing = memberExpenses.get(expense.paid_by) ?? {
      total: 0,
      paid: 0,
    };
    existing.paid += Number(expense.total_amount);
    memberExpenses.set(expense.paid_by, existing);

    // Add amount owed
    expense.splits.forEach((split) => {
      const existing2 = memberExpenses.get(split.user_id) ?? {
        total: 0,
        paid: 0,
      };
      existing2.total += Number(split.amount_owed);
      memberExpenses.set(split.user_id, existing2);
    });
  });

  // Convert to leaderboard format
  const leaderboard = (members as any[])
    .map((member) => {
      const exp = memberExpenses.get(member.user_id) ?? { total: 0, paid: 0 };
      return {
        userId: member.user_id,
        user: member.user,
        totalExpense: exp.total,
        amountPaid: exp.paid,
        balance: exp.paid - exp.total,
      };
    })
    .sort((a, b) => a.totalExpense - b.totalExpense);

  return leaderboard;
}

// Get daily leaderboard for a specific day
export async function getGroupMembersExpenseSummaryByDay(
  groupId: string,
  date: string,
) {
  const supabase = await createClient();

  // Get group members
  const { data: members } = await supabase
    .from("group_members")
    .select("user_id, user:users(*)")
    .eq("group_id", groupId);

  if (!members?.length) return [];

  // Get all expenses for the day in this group
  const { data: expenses } = await supabase
    .from("expenses")
    .select(
      `
      id,
      paid_by,
      total_amount,
      splits:expense_splits(
        user_id,
        amount_owed
      )
    `,
    )
    .eq("group_id", groupId)
    .eq("date", date);

  // Calculate expenses for each member
  const memberExpenses = new Map<string, { total: number; paid: number }>();

  members.forEach((member) => {
    memberExpenses.set(member.user_id, { total: 0, paid: 0 });
  });

  expenses?.forEach((expense) => {
    // Add amount paid
    const existing = memberExpenses.get(expense.paid_by) ?? {
      total: 0,
      paid: 0,
    };
    existing.paid += Number(expense.total_amount);
    memberExpenses.set(expense.paid_by, existing);

    // Add amount owed
    expense.splits.forEach((split) => {
      const existing2 = memberExpenses.get(split.user_id) ?? {
        total: 0,
        paid: 0,
      };
      existing2.total += Number(split.amount_owed);
      memberExpenses.set(split.user_id, existing2);
    });
  });

  // Convert to leaderboard format
  const leaderboard = (members as any[])
    .map((member) => {
      const exp = memberExpenses.get(member.user_id) ?? { total: 0, paid: 0 };
      return {
        userId: member.user_id,
        user: member.user,
        totalExpense: exp.total,
        amountPaid: exp.paid,
        balance: exp.paid - exp.total,
      };
    })
    .sort((a, b) => a.totalExpense - b.totalExpense);

  return leaderboard;
}

/**
 * Get all expenses involving the current user (either as payer or in splits)
 * for a specific year and month (1-12), across all their groups.
 */
export async function getUserMonthlyExpenses(
  year: number,
  month: number,
  knownUserId?: string,
  knownGroupIds?: string[],
): Promise<UserMonthlyExpense[]> {
  const supabase = await createClient();
  let userId = knownUserId;
  if (!userId) {
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return [];
    userId = user.id;
  }

  let groupIds = knownGroupIds;
  if (!groupIds) {
    const { data: memberships } = await supabase
      .from("group_members")
      .select("group_id")
      .eq("user_id", userId);

    if (!memberships?.length) return [];
    groupIds = (memberships as { group_id: string }[]).map(
      (m) => m.group_id,
    );
  }

  if (groupIds.length === 0) return [];

  const { startDate, endDate } = getMonthDateRange(year, month);

  const { data, error } = await supabase
    .from("expenses")
    .select(
      `
      *,
      group:groups(id, name),
      payer:users!expenses_paid_by_fkey(id, name, email, avatar_url, bank_qr, created_at),
      splits:expense_splits(
        id,
        expense_id,
        user_id,
        amount_owed,
        status,
        paid_at,
        approved_at
      )
    `,
    )
    .in("group_id", groupIds)
    .gte("date", startDate)
    .lte("date", endDate)
    .order("date", { ascending: false })
    .order("created_at", { ascending: false });

  if (error || !data) {
    console.error("getUserMonthlyExpenses error:", error);
    return [];
  }

  // Keep expenses where current user paid or is included in splits
  return (data as unknown as UserMonthlyExpense[]).filter(
    (exp) =>
      exp.paid_by === userId ||
      exp.splits.some((s) => s.user_id === userId),
  );
}

/**
 * Get distinct YYYY-MM strings where the user's groups have recorded expenses,
 * sorted descending (newest month first).
 */
export async function getUserAvailableExpenseMonths(
  knownUserId?: string,
  knownGroupIds?: string[],
): Promise<string[]> {
  const supabase = await createClient();
  let groupIds = knownGroupIds;

  if (!groupIds) {
    let userId = knownUserId;
    if (!userId) {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) return [];
      userId = user.id;
    }

    const { data: memberships } = await supabase
      .from("group_members")
      .select("group_id")
      .eq("user_id", userId);

    if (!memberships?.length) return [];
    groupIds = (memberships as { group_id: string }[]).map(
      (m) => m.group_id,
    );
  }

  if (groupIds.length === 0) return [];

  const { data, error } = await supabase
    .from("expenses")
    .select("date")
    .in("group_id", groupIds)
    .order("date", { ascending: false });

  if (error || !data) return [];

  const yearMonths = new Set<string>();
  for (const row of data as { date: string }[]) {
    if (row.date && row.date.length >= 7) {
      yearMonths.add(row.date.slice(0, 7));
    }
  }

  return Array.from(yearMonths).sort((a, b) => b.localeCompare(a));
}
