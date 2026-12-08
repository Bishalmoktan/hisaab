"use server";

import { revalidatePath } from "next/cache";
import {
  approveDebtPaymentsFromUser,
  createExpense,
  markDebtAsPaidForUser,
  markSplitAsPaid,
} from "@/lib/services/expenses";
import type { SplitInput } from "@/lib/types";

export async function confirmAiExpenseCreation(input: {
  groupId: string;
  title: string;
  totalAmount: number;
  date: string;
  notes: string;
  splits: SplitInput[];
}) {
  const result = await createExpense(
    input.groupId,
    input.title,
    input.totalAmount,
    input.date,
    input.notes,
    input.splits,
  );

  if (result.success) {
    revalidatePath("/expenses");
    revalidatePath("/dashboard/expenses");
  }

  return result;
}

export async function confirmAiPayment(input: {
  groupId: string;
  payeeId: string;
  expenseId?: string;
  splitId?: string;
}) {
  if (input.splitId && input.expenseId) {
    const res = await markSplitAsPaid(input.splitId, input.expenseId);
    if (res.success) {
      revalidatePath("/expenses");
      revalidatePath("/dashboard/expenses");
    }
    return { ...res, count: res.success ? 1 : 0 };
  }

  const res = await markDebtAsPaidForUser(input.groupId, input.payeeId);
  if (res.success) {
    revalidatePath("/expenses");
    revalidatePath("/dashboard/expenses");
  }
  return res;
}

export async function confirmAiApprovePayment(input: {
  groupId: string;
  fromUserId: string;
}) {
  const res = await approveDebtPaymentsFromUser(input.groupId, input.fromUserId);
  if (res.success) {
    revalidatePath("/expenses");
    revalidatePath("/dashboard/expenses");
  }
  return res;
}
