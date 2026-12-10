import type { SupabaseClient } from '@supabase/supabase-js';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import {
  createLedgerService,
  type LedgerUserIdentity,
} from '@/lib/ledger-core/ledger-tools';

function jsonTextResult(payload: unknown, isError = false) {
  return {
    content: [
      {
        type: 'text' as const,
        text: JSON.stringify(payload, null, 2),
      },
    ],
    ...(isError ? { isError: true } : {}),
  };
}

function parseDataUrlImage(dataUrl: string | null | undefined): {
  data: string;
  mimeType: string;
} | null {
  if (!dataUrl || !dataUrl.startsWith('data:image/')) return null;
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx === -1) return null;
  const header = dataUrl.slice(5, commaIdx);
  const base64Part = dataUrl.slice(commaIdx + 1);
  if (!header.includes(';base64') || !base64Part) return null;
  const mimeType = header.split(';')[0];
  return { data: base64Part, mimeType };
}

/**
 * Creates a stateless, RLS-scoped Hisaab MCP server bound to the authenticated user's Supabase client.
 */
export function createHisaabMcpServer(
  supabase: SupabaseClient,
  currentUser: LedgerUserIdentity,
) {
  const server = new McpServer(
    {
      name: 'hisaab-mcp',
      version: '1.0.0',
    },
    {
      capabilities: {
        tools: {},
        resources: {},
      },
    },
  );

  const ledger = createLedgerService(supabase, currentUser);

  // ---------------------------------------------------------------------------
  // Read-Only Ledger & Analytics Tools
  // ---------------------------------------------------------------------------

  server.registerTool(
    'list_my_groups',
    {
      title: 'List My Groups',
      description:
        'List all Hisaab expense groups the authenticated user belongs to, along with members and roles.',
      inputSchema: {},
      annotations: { readOnlyHint: true },
    },
    async () => {
      const result = await ledger.listMyGroups();
      return jsonTextResult(result);
    },
  );

  server.registerTool(
    'get_my_balances',
    {
      title: 'Get My Balances',
      description:
        'Get the current user overall net balance, amounts owed, amounts owed to them, and per-person debts.',
      inputSchema: {
        groupQuery: z
          .string()
          .nullable()
          .optional()
          .describe('Optional group name or UUID to filter to a single group.'),
      },
      annotations: { readOnlyHint: true },
    },
    async ({ groupQuery }) => {
      const result = await ledger.getMyBalances(groupQuery);
      return jsonTextResult(result);
    },
  );

  server.registerTool(
    'get_group_settlement_plan',
    {
      title: 'Get Group Settlement Plan',
      description:
        'Compute member balances, pairwise debts, and the simplified minimum-transfer settlement plan for a group.',
      inputSchema: {
        groupQuery: z.string().describe('Group name or UUID.'),
      },
      annotations: { readOnlyHint: true },
    },
    async ({ groupQuery }) => {
      const result = await ledger.getGroupSettlementPlan(groupQuery);
      return jsonTextResult(result, 'error' in result && Boolean(result.error));
    },
  );

  server.registerTool(
    'search_expenses',
    {
      title: 'Search Expenses',
      description:
        'Search and list expenses across groups or within a specific group by title keyword, date range, payer, or split status.',
      inputSchema: {
        groupQuery: z.string().nullable().optional(),
        searchText: z.string().nullable().optional(),
        paidByQuery: z.string().nullable().optional(),
        statusFilter: z
          .string()
          .nullable()
          .optional()
          .describe('One of: all, unsettled, my_pending, pending, paid, approved'),
        startDate: z.string().nullable().optional().describe('YYYY-MM-DD'),
        endDate: z.string().nullable().optional().describe('YYYY-MM-DD'),
        limit: z.number().nullable().optional(),
      },
      annotations: { readOnlyHint: true },
    },
    async (args) => {
      const result = await ledger.searchExpenses(args);
      return jsonTextResult(result);
    },
  );

  server.registerTool(
    'get_monthly_spending_summary',
    {
      title: 'Get Monthly Spending Summary',
      description:
        'Analyze monthly spending including user share, total paid, month-over-month comparison, peak day, per-group breakdown, and member leaderboard.',
      inputSchema: {
        year: z.number().nullable().optional(),
        month: z.number().nullable().optional().describe('1-12'),
        groupQuery: z.string().nullable().optional(),
      },
      annotations: { readOnlyHint: true },
    },
    async (args) => {
      const result = await ledger.getMonthlySpendingSummary(args);
      return jsonTextResult(result);
    },
  );

  server.registerTool(
    'get_pending_actions',
    {
      title: 'Get Pending Actions',
      description:
        'List pending splits the user needs to pay (grouped by recipient and group) and paid splits awaiting the user approval.',
      inputSchema: {},
      annotations: { readOnlyHint: true },
    },
    async () => {
      const result = await ledger.getPendingActions();
      return jsonTextResult(result);
    },
  );

  server.registerTool(
    'get_payee_bank_qr',
    {
      title: 'Get Payee Bank QR & Pending Splits',
      description:
        'Fetch a group member Bank QR code (as an image or URL) and any pending splits owed to them.',
      inputSchema: {
        payeeQuery: z.string().describe('Name or email of the group member to pay.'),
        groupQuery: z.string().nullable().optional(),
        expenseId: z.string().nullable().optional(),
      },
      annotations: { readOnlyHint: true },
    },
    async (args) => {
      const result = await ledger.preparePaymentWithQr(args);
      if (result.error) {
        return jsonTextResult(result, true);
      }

      const content: (
        | { type: 'text'; text: string }
        | { type: 'image'; data: string; mimeType: string }
      )[] = [
        {
          type: 'text',
          text: JSON.stringify(
            {
              summaries: result.summaries,
              cards: result.cards.map((c) => ({
                ...c,
                payeeBankQr: c.payeeBankQr
                  ? c.payeeBankQr.startsWith('data:image/')
                    ? '[Attached as MCP image block]'
                    : c.payeeBankQr
                  : null,
              })),
            },
            null,
            2,
          ),
        },
      ];

      // Attach base64 QR images natively as MCP image blocks; avoid duplicating identical QRs
      const seenQr = new Set<string>();
      for (const card of result.cards) {
        if (!card.payeeBankQr || seenQr.has(card.payeeBankQr)) continue;
        seenQr.add(card.payeeBankQr);
        const parsedImg = parseDataUrlImage(card.payeeBankQr);
        if (parsedImg) {
          content.push({
            type: 'image',
            data: parsedImg.data,
            mimeType: parsedImg.mimeType,
          });
        }
      }

      return { content };
    },
  );

  // ---------------------------------------------------------------------------
  // Confirmation-Gated Write Tools (confirm=false returns preview by default)
  // ---------------------------------------------------------------------------

  server.registerTool(
    'create_expense',
    {
      title: 'Create Expense',
      description:
        'Preview or create an expense paid by the current user. Defaults to confirm=false (returns split preview); pass confirm=true only after user confirmation.',
      inputSchema: {
        groupQuery: z.string().nullable().optional().describe('Group name or UUID.'),
        title: z.string().describe('Short expense title.'),
        totalAmount: z.number().describe('Total bill amount (> 0).'),
        date: z.string().nullable().optional().describe('YYYY-MM-DD (defaults to today).'),
        notes: z.string().nullable().optional(),
        participantQueries: z.array(z.string()).nullable().optional(),
        customSplits: z
          .array(
            z.object({
              memberQuery: z.string(),
              amount: z.number(),
            }),
          )
          .nullable()
          .optional(),
        confirm: z.boolean().optional().describe('Set true only after user confirms the draft.'),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
    },
    async (args) => {
      const result = await ledger.createExpenseWithConfirmation(args);
      return jsonTextResult(result, 'error' in result && Boolean(result.error));
    },
  );

  server.registerTool(
    'mark_payment_paid',
    {
      title: 'Mark Payment Paid',
      description:
        'Preview payee Bank QR & pending splits (confirm=false) or mark pending splits owed to the payee as paid (confirm=true).',
      inputSchema: {
        payeeQuery: z.string().describe('Name or email of the recipient.'),
        groupQuery: z.string().nullable().optional(),
        expenseId: z.string().nullable().optional(),
        confirm: z.boolean().optional().describe('Set true only after user confirms payment.'),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
    },
    async (args) => {
      const result = await ledger.markPaymentWithConfirmation(args);
      return jsonTextResult(result, 'error' in result && Boolean(result.error));
    },
  );

  server.registerTool(
    'approve_payment',
    {
      title: 'Approve Received Payment',
      description:
        'Preview paid splits awaiting approval (confirm=false) or approve them (confirm=true).',
      inputSchema: {
        fromUserQuery: z.string().describe('Name or email of member who paid you.'),
        groupQuery: z.string().nullable().optional(),
        confirm: z.boolean().optional().describe('Set true only after user confirms approval.'),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
    },
    async (args) => {
      const result = await ledger.approvePaymentWithConfirmation(args);
      return jsonTextResult(result, 'error' in result && Boolean(result.error));
    },
  );

  // ---------------------------------------------------------------------------
  // Read-Only MCP Resources
  // ---------------------------------------------------------------------------

  server.registerResource(
    'hisaab-groups',
    'hisaab://groups',
    {
      title: 'Hisaab Groups',
      description: 'All groups and member rosters for the authenticated user.',
      mimeType: 'application/json',
    },
    async (uri) => {
      const data = await ledger.listMyGroups();
      return {
        contents: [
          {
            uri: uri.href,
            mimeType: 'application/json',
            text: JSON.stringify(data, null, 2),
          },
        ],
      };
    },
  );

  server.registerResource(
    'hisaab-balances',
    'hisaab://balances',
    {
      title: 'Hisaab Balances',
      description: 'Overall net balance and per-group unsettled debts.',
      mimeType: 'application/json',
    },
    async (uri) => {
      const data = await ledger.getMyBalances();
      return {
        contents: [
          {
            uri: uri.href,
            mimeType: 'application/json',
            text: JSON.stringify(data, null, 2),
          },
        ],
      };
    },
  );

  server.registerResource(
    'hisaab-pending',
    'hisaab://pending',
    {
      title: 'Hisaab Pending Actions',
      description: 'Pending payments to make and payments awaiting approval.',
      mimeType: 'application/json',
    },
    async (uri) => {
      const data = await ledger.getPendingActions();
      return {
        contents: [
          {
            uri: uri.href,
            mimeType: 'application/json',
            text: JSON.stringify(data, null, 2),
          },
        ],
      };
    },
  );

  return server;
}
