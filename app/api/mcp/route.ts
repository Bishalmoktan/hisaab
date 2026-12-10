import { NextRequest, NextResponse } from 'next/server';
import { createClient as createSupabaseClient, type SupabaseClient } from '@supabase/supabase-js';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { createClient as createServerCookieClient } from '@/lib/supabase/server';
import { createHisaabMcpServer } from '@/lib/mcp/server';
import type { LedgerUserIdentity } from '@/lib/ledger-core/ledger-tools';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

function buildCorsHeaders(req: NextRequest): Record<string, string> {
  const origin = req.headers.get('origin') || '*';
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
    'Access-Control-Allow-Headers':
      'Content-Type, Authorization, Accept, mcp-session-id, mcp-protocol-version',
    'Access-Control-Expose-Headers': 'mcp-session-id, mcp-protocol-version',
    Vary: 'Origin',
  };
}

function withCors(res: Response, corsHeaders: Record<string, string>): Response {
  const headers = new Headers(res.headers);
  Object.entries(corsHeaders).forEach(([k, v]) => headers.set(k, v));
  return new Response(res.body, {
    status: res.status,
    statusText: res.statusText,
    headers,
  });
}

async function resolveAuthenticatedContext(req: NextRequest): Promise<{
  supabase: SupabaseClient;
  user: LedgerUserIdentity;
} | null> {
  const authHeader = req.headers.get('authorization');
  let supabase: SupabaseClient;
  let authUser: {
    id: string;
    email?: string;
    user_metadata?: Record<string, unknown>;
  } | null = null;

  if (authHeader?.toLowerCase().startsWith('bearer ')) {
    const token = authHeader.slice(7).trim();
    if (!token) return null;

    supabase = createSupabaseClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      {
        auth: {
          persistSession: false,
          autoRefreshToken: false,
        },
        global: {
          headers: {
            Authorization: `Bearer ${token}`,
          },
        },
      },
    );

    const { data, error } = await supabase.auth.getUser(token);
    if (error || !data.user) return null;
    authUser = data.user;
  } else {
    // Fallback to browser cookie session when called from same-origin browser/dev session
    supabase = await createServerCookieClient();
    const { data, error } = await supabase.auth.getUser();
    if (error || !data.user) return null;
    authUser = data.user;
  }

  const { data: profile } = await supabase
    .from('users')
    .select('id, name, email')
    .eq('id', authUser.id)
    .maybeSingle();

  const metaName =
    typeof authUser.user_metadata?.full_name === 'string'
      ? authUser.user_metadata.full_name
      : undefined;

  return {
    supabase,
    user: {
      id: authUser.id,
      name:
        (profile as { name?: string } | null)?.name ??
        metaName ??
        authUser.email?.split('@')[0] ??
        'User',
      email:
        (profile as { email?: string } | null)?.email ??
        authUser.email ??
        '',
    },
  };
}

async function handleMcp(req: NextRequest): Promise<Response> {
  const corsHeaders = buildCorsHeaders(req);

  try {
    const auth = await resolveAuthenticatedContext(req);
    if (!auth) {
      return NextResponse.json(
        {
          error:
            'Unauthorized. Provide Authorization: Bearer <supabase_access_token> or an active Hisaab session.',
        },
        {
          status: 401,
          headers: {
            ...corsHeaders,
            'WWW-Authenticate': 'Bearer realm="hisaab-mcp"',
          },
        },
      );
    }

    let parsedBody: unknown = undefined;
    if (req.method === 'POST') {
      try {
        parsedBody = await req.json();
      } catch {
        return NextResponse.json(
          {
            jsonrpc: '2.0',
            error: { code: -32700, message: 'Parse error: Invalid JSON body' },
            id: null,
          },
          { status: 400, headers: corsHeaders },
        );
      }
    }

    const server = createHisaabMcpServer(auth.supabase, auth.user);
    const transport = new WebStandardStreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });

    await server.connect(transport);
    try {
      const mcpResponse = await transport.handleRequest(
        req,
        parsedBody !== undefined ? { parsedBody } : undefined,
      );
      return withCors(mcpResponse, corsHeaders);
    } finally {
      await server.close().catch(() => {});
    }
  } catch (error) {
    console.error('MCP route error:', error);
    return NextResponse.json(
      {
        jsonrpc: '2.0',
        error: { code: -32603, message: 'Internal MCP server error' },
        id: null,
      },
      { status: 500, headers: corsHeaders },
    );
  }
}

export async function OPTIONS(req: NextRequest) {
  return new NextResponse(null, {
    status: 204,
    headers: buildCorsHeaders(req),
  });
}

export async function POST(req: NextRequest) {
  return handleMcp(req);
}

export async function GET(req: NextRequest) {
  return handleMcp(req);
}

export async function DELETE(req: NextRequest) {
  return handleMcp(req);
}
