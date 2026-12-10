import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

/**
 * Helper endpoint for a signed-in user to copy their active MCP endpoint and Bearer token
 * for local MCP Inspector or desktop/IDE MCP client testing.
 */
export async function GET(req: NextRequest) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const {
    data: { session },
  } = await supabase.auth.getSession();

  const origin = req.nextUrl.origin;
  const mcpUrl = `${origin}/api/mcp`;

  return NextResponse.json(
    {
      mcpUrl,
      expiresAt: session?.expires_at
        ? new Date(session.expires_at * 1000).toISOString()
        : null,
      accessToken: session?.access_token ?? null,
      mcpConfigExample: {
        mcpServers: {
          hisaab: {
            url: mcpUrl,
            headers: {
              Authorization: `Bearer ${session?.access_token ?? '<YOUR_SUPABASE_ACCESS_TOKEN>'}`,
            },
          },
        },
      },
    },
    {
      headers: {
        'Cache-Control': 'no-store',
      },
    },
  );
}
