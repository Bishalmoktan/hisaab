import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import { runLedgerChatGraph } from '@/lib/ai/ledger-graph';

const chatRequestSchema = z.object({
  messages: z
    .array(
      z.object({
        role: z.enum(['user', 'assistant']),
        content: z.string().min(1).max(4000),
      }),
    )
    .min(1)
    .max(30),
  context: z
    .object({
      pathname: z.string().optional(),
      groupId: z.string().optional(),
      currentDate: z.string().optional(),
    })
    .optional(),
});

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
        { error: 'Invalid request payload', details: parsed.error.flatten() },
        { status: 400 },
      );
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
      messages: parsed.data.messages,
      context: parsed.data.context ?? {},
    });

    return NextResponse.json(result);
  } catch (error) {
    console.error('AI chat error:', error);
    const message =
      error instanceof Error ? error.message : 'Something went wrong while contacting Hisaab AI.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
