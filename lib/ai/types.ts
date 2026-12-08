export interface PaymentExpenseItem {
  expenseId: string;
  splitId: string;
  title: string;
  date: string;
  amountOwed: number;
}

export interface PaymentCardAction {
  id: string;
  type: 'payment';
  groupId: string;
  groupName: string;
  payeeId: string;
  payeeName: string;
  payeeEmail: string;
  payeeBankQr: string | null;
  totalAmountOwed: number;
  pendingSplitCount: number;
  expenseId?: string;
  splitId?: string;
  expenses: PaymentExpenseItem[];
}

export interface ExpenseSplitDraft {
  userId: string;
  name: string;
  amountOwed: number;
}

export interface CreateExpenseCardAction {
  id: string;
  type: 'create_expense';
  groupId: string;
  groupName: string;
  title: string;
  totalAmount: number;
  date: string;
  notes: string;
  splits: ExpenseSplitDraft[];
}

export interface ApprovePaymentCardAction {
  id: string;
  type: 'approve_payment';
  groupId: string;
  groupName: string;
  fromUserId: string;
  fromUserName: string;
  totalAmount: number;
  paidSplitCount: number;
  expenses: PaymentExpenseItem[];
}

export type AiCardAction =
  | PaymentCardAction
  | CreateExpenseCardAction
  | ApprovePaymentCardAction;

export interface AiChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  actions?: AiCardAction[];
  blocked?: boolean;
}
