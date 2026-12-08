import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import { runLedgerChatGraph } from '@/lib/ai/ledger-graph';
import {
  checkAiRateLimitAndAbuse,
  detectPromptInjection,
  preCheckDomainScope,
  recordAbuseStrike,
} from '@/lib/ai/guardrails';

const chatRequestSchema = z.object({
  messages: z
    .array(
      z.object({
        role: z.enum(['user', 'assistant']),
        content: z.string().min(1).max(1200),
      }),
    )
    .min(1)
    .max(24),
  context: z
    .object({
      pathname: z.string().max(200).optional(),
      groupId: z.string().max(80).optional(),
      currentDate: z.string().max(20).optional(),
    })
    .optional(),
});

function buildLockoutResponse(retryAfterSeconds: number, message?: string) {
  return NextResponse.json(
    {
      error:
        message ??
        `Too many unrelated or rapid messages detected. Please wait ${retryAfterSeconds}s before trying again.`,
      code: 'LOCKED_OUT',
      retryAfterSeconds,
    },
    {
      status: 429,
      headers: { 'Retry-After': String(retryAfterSeconds) },
    },
  );
}

export async function POST(req: NextRequest) {
  try {
    if (!process.env.GROQ_API_KEY) {
      return NextResponse.json(
        { error: 'GROQ_API_KEY is missing. Please set it in .env and restart the server.' },
        { status: 500 },
      );
    }

    const supabase = await createClient();
    const {
      data: { user: authUser },
    } = await supabase.auth.getUser();

    if (!authUser) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await req.json();
    const parsed = chatRequestSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: 'Message is empty or exceeds the maximum length (1200 characters).',
          details: parsed.error.flatten(),
        },
        { status: 400 },
      );
    }

    const messages = parsed.data.messages;
    const latestMessage = messages[messages.length - 1];
    if (latestMessage.role !== 'user') {
      return NextResponse.json(
        { error: 'Latest message must be from the user.' },
        { status: 400 },
      );
    }

    // 1. Per-user rate limit, burst flood, repeat spam & active lockout check (0 LLM tokens)
    const rateLimit = checkAiRateLimitAndAbuse(authUser.id, latestMessage.content);
    if (!rateLimit.allowed) {
      return NextResponse.json(
        {
          error: rateLimit.message,
          code: rateLimit.code,
          retryAfterSeconds: rateLimit.retryAfterSeconds ?? 60,
        },
        {
          status: 429,
          headers: { 'Retry-After': String(rateLimit.retryAfterSeconds ?? 60) },
        },
      );
    }

    // 2. Deterministic prompt injection / secret extraction check (0 LLM tokens)
    const injectionCheck = detectPromptInjection(messages.slice(-12));
    if (!injectionCheck.allowed) {
      const strike = recordAbuseStrike(authUser.id, 'injection');
      if (strike.locked) {
        return buildLockoutResponse(strike.retryAfterSeconds ?? 300);
      }
      return NextResponse.json({
        reply: injectionCheck.refusalMessage,
        actions: [],
        guardBlocked: true,
        guardReason: 'injection',
      });
    }

    // 3. Deterministic off-topic check for obvious general knowledge / math queries (0 LLM tokens)
    const scopeCheck = preCheckDomainScope(latestMessage.content);
    if (!scopeCheck.allowed) {
      const strike = recordAbuseStrike(authUser.id, 'off_topic');
      if (strike.locked) {
        return buildLockoutResponse(strike.retryAfterSeconds ?? 300);
      }
      return NextResponse.json({
        reply: scopeCheck.refusalMessage,
        actions: [],
        guardBlocked: true,
        guardReason: 'off_topic',
      });
    }

    const { data: profile } = await supabase
      .from('users')
      .select('id, name, email')
      .eq('id', authUser.id)
      .maybeSingle();

    const currentUser = {
      id: authUser.id,
      name:
        (profile as { name?: string } | null)?.name ??
        authUser.user_metadata?.full_name ??
        authUser.email?.split('@')[0] ??
        'User',
      email:
        (profile as { email?: string } | null)?.email ??
        authUser.email ??
        '',
    };

    const result = await runLedgerChatGraph({
      supabase,
      currentUser,
      messages,
      context: parsed.data.context ?? {},
    });

    // 4. Record strike if LangGraph's guard node caught an ambiguous off-topic or injection attempt
    if (result.blockedReason) {
      const strike = recordAbuseStrike(authUser.id, result.blockedReason);
      if (strike.locked) {
        return buildLockoutResponse(strike.retryAfterSeconds ?? 300);
      }
      return NextResponse.json({
        reply: result.reply,
        actions: [],
        guardBlocked: true,
        guardReason: result.blockedReason,
      });
    }

    return NextResponse.json({
      reply: result.reply,
      actions: result.actions,
    });
  } catch (error) {
    console.error('AI chat error:', error);

    const errObj = error as {
      status?: number;
      message?: string;
      error?: { error?: { code?: string }; code?: string };
    } | null;
    const code = errObj?.error?.error?.code ?? errObj?.error?.code ?? '';
    const rawMsg = errObj?.message ?? '';

    const isUpstreamRateLimit =
      errObj?.status === 429 ||
      code === 'rate_limit_exceeded' ||
      rawMsg.includes('rate_limit_exceeded') ||
      rawMsg.includes('429');

    if (isUpstreamRateLimit) {
      return NextResponse.json(
        {
          error: 'Hisaab AI is temporarily busy right now. Please try again in a few seconds.',
          code: 'AI_BUSY',
        },
        { status: 503 },
      );
    }

    return NextResponse.json(
      {
        error: 'Unable to process that request right now. Please try again in a moment.',
        code: 'AI_ERROR',
      },
      { status: 500 },
    );
  }
}
