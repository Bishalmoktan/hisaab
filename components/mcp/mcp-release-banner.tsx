'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Info,
  KeyRound,
  Plug,
  Terminal,
  X,
} from 'lucide-react';
import {
  HoverCard,
  HoverCardContent,
  HoverCardTrigger,
} from '@/components/ui/hover-card';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { toast } from 'sonner';

const PROD_APP_URL = 'https://heesaab.vercel.app';
const PROD_MCP_URL = `${PROD_APP_URL}/api/mcp`;
const DISMISS_STORAGE_KEY = 'hisaab-mcp-banner-dismissed-v1';

type ClientTab = 'claude-code' | 'claude-desktop' | 'antigravity' | 'gemini-cli';

const CLIENT_TABS: { id: ClientTab; label: string }[] = [
  { id: 'claude-code', label: 'Claude Code' },
  { id: 'claude-desktop', label: 'Claude Desktop' },
  { id: 'antigravity', label: 'Antigravity' },
  { id: 'gemini-cli', label: 'Gemini CLI' },
];

export function McpReleaseBanner() {
  const [dismissed, setDismissed] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<ClientTab>('claude-code');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [loadingToken, setLoadingToken] = useState(false);
  const [sessionToken, setSessionToken] = useState<string | null>(null);

  useEffect(() => {
    try {
      if (window.localStorage.getItem(DISMISS_STORAGE_KEY) === '1') {
        setDismissed(true);
      }
    } catch {
      // Ignore storage access errors
    }
  }, []);

  const tokenPlaceholder = sessionToken || '<YOUR_ACCESS_TOKEN>';

  const snippet = useMemo(() => {
    switch (activeTab) {
      case 'claude-code':
        return {
          hint: 'Run in terminal (replace URL with http://localhost:3000/api/mcp for local dev):',
          code: `claude mcp add --transport http hisaab ${PROD_MCP_URL} \\\n  --header "Authorization: Bearer ${tokenPlaceholder}"`,
        };
      case 'claude-desktop':
        return {
          hint: 'Add to ~/Library/Application Support/Claude/claude_desktop_config.json:',
          code: JSON.stringify(
            {
              mcpServers: {
                hisaab: {
                  command: 'npx',
                  args: [
                    '-y',
                    'mcp-remote',
                    PROD_MCP_URL,
                    '--header',
                    'Authorization: Bearer ${HISAAB_MCP_TOKEN}',
                  ],
                  env: {
                    HISAAB_MCP_TOKEN: tokenPlaceholder,
                  },
                },
              },
            },
            null,
            2,
          ),
        };
      case 'antigravity':
        return {
          hint: 'Add to ~/.gemini/config/mcp_config.json:',
          code: JSON.stringify(
            {
              mcpServers: {
                hisaab: {
                  command: 'npx',
                  args: [
                    '-y',
                    'mcp-remote',
                    PROD_MCP_URL,
                    '--header',
                    'Authorization: Bearer ${HISAAB_MCP_TOKEN}',
                  ],
                  env: {
                    HISAAB_MCP_TOKEN: tokenPlaceholder,
                  },
                },
              },
            },
            null,
            2,
          ),
        };
      case 'gemini-cli':
        return {
          hint: 'Run in terminal or add to ~/.gemini/settings.json:',
          code: `gemini mcp add --scope user --transport http \\\n  --header "Authorization: Bearer ${tokenPlaceholder}" \\\n  hisaab ${PROD_MCP_URL}`,
        };
    }
  }, [activeTab, tokenPlaceholder]);

  const copyText = async (value: string, key: string, successLabel: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      toast.success(successLabel);
      setTimeout(() => {
        setCopiedKey((prev) => (prev === key ? null : prev));
      }, 1800);
    } catch {
      toast.error('Could not copy to clipboard');
    }
  };

  const handleFetchAndCopyToken = async () => {
    if (sessionToken) {
      await copyText(sessionToken, 'token', 'Bearer token copied');
      return;
    }

    setLoadingToken(true);
    try {
      const res = await fetch('/api/mcp/session', { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok || !data.accessToken) {
        throw new Error(data.error || 'Could not retrieve active session token');
      }
      setSessionToken(data.accessToken);
      await copyText(data.accessToken, 'token', 'Bearer token copied (also inserted into snippet)');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to fetch token');
    } finally {
      setLoadingToken(false);
    }
  };

  const handleDismiss = () => {
    setDismissed(true);
    try {
      window.localStorage.setItem(DISMISS_STORAGE_KEY, '1');
    } catch {
      // Ignore storage access errors
    }
  };

  if (dismissed) return null;

  return (
    <div
      role="region"
      aria-label="Hisaab MCP Server announcement"
      className="bg-surface-container-lowest border border-outline-variant rounded p-3.5 sm:px-4 sm:py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
    >
      <div className="flex items-start sm:items-center gap-3 min-w-0">
        <span className="w-8 h-8 rounded-sm bg-primary-container text-on-primary-container flex items-center justify-center shrink-0 mt-0.5 sm:mt-0">
          <Plug className="w-4 h-4" />
        </span>
        <div className="min-w-0 space-y-0.5">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase tracking-[0.06em] bg-primary text-on-primary">
              New Release
            </span>
            <p className="text-sm font-semibold text-on-surface">
              Hisaab MCP Server is now live
            </p>
          </div>
          <p className="text-xs text-on-surface-variant leading-relaxed">
            Connect Claude Code, Claude Desktop, Antigravity, or Gemini CLI to{' '}
            <code className="px-1.5 py-0.5 rounded bg-surface-container font-mono text-[11px] text-on-surface">
              {PROD_MCP_URL}
            </code>
          </p>
        </div>
      </div>

      <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
        <HoverCard
          open={guideOpen}
          onOpenChange={setGuideOpen}
          openDelay={100}
          closeDelay={200}
        >
          <HoverCardTrigger asChild>
            <button
              type="button"
              onClick={() => setGuideOpen((prev) => !prev)}
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-sm border border-outline-variant bg-surface-container-low hover:bg-surface-container hover:border-outline text-xs font-medium text-on-surface transition-colors duration-state-change ease-state-change"
            >
              <Info className="w-3.5 h-3.5 text-primary shrink-0" />
              <span>More info</span>
            </button>
          </HoverCardTrigger>
          <HoverCardContent
            align="end"
            sideOffset={8}
            className="w-[min(92vw,460px)] p-4 bg-surface-container-lowest border border-outline-variant text-on-surface rounded shadow-xl space-y-3.5"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="space-y-0.5">
                <div className="flex items-center gap-1.5 text-sm font-semibold text-on-surface">
                  <Terminal className="w-4 h-4 text-primary shrink-0" />
                  <span>Integrate Hisaab MCP</span>
                </div>
                <p className="text-xs text-on-surface-variant">
                  Streamable HTTP endpoint with RLS-scoped balances, expenses, QR payments &amp; write previews.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setGuideOpen(false)}
                aria-label="Close integration guide"
                className="p-1 rounded-sm text-on-surface-variant hover:text-on-surface hover:bg-surface-container sm:hidden"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* Step 1: Endpoint + Token */}
            <div className="p-2.5 rounded-sm bg-surface-container-low border border-outline-variant space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-on-surface-variant">
                  1. Endpoint &amp; Auth Token
                </span>
                <div className="flex items-center gap-1.5">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      void copyText(PROD_MCP_URL, 'url', 'Production MCP URL copied')
                    }
                    className="h-6 px-2 text-[11px] rounded-sm border-outline-variant bg-surface-container-lowest hover:bg-surface-container"
                  >
                    {copiedKey === 'url' ? (
                      <Check className="w-3 h-3 mr-1 text-secondary" />
                    ) : (
                      <Copy className="w-3 h-3 mr-1" />
                    )}
                    Copy URL
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => void handleFetchAndCopyToken()}
                    disabled={loadingToken}
                    className="h-6 px-2 text-[11px] rounded-sm bg-primary text-on-primary hover:opacity-90"
                  >
                    <KeyRound className="w-3 h-3 mr-1" />
                    {loadingToken
                      ? 'Loading...'
                      : copiedKey === 'token'
                        ? 'Copied Token'
                        : 'Copy Bearer Token'}
                  </Button>
                </div>
              </div>
              <div className="font-mono text-[11px] text-on-surface truncate">
                {PROD_MCP_URL}
              </div>
              <p className="text-[11px] text-on-surface-variant leading-snug">
                Or open{' '}
                <a
                  href="/api/mcp/session"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-primary underline underline-offset-2 font-medium"
                >
                  /api/mcp/session
                </a>{' '}
                anytime while signed in to refresh your JWT (~1h expiry).
              </p>
            </div>

            {/* Step 2: Client Tabs */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-on-surface-variant">
                  2. Connect Your Client
                </span>
              </div>

              <div className="flex flex-wrap gap-1">
                {CLIENT_TABS.map((tab) => {
                  const active = activeTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setActiveTab(tab.id)}
                      className={cn(
                        'px-2 py-1 rounded-sm text-[11px] font-medium border transition-colors duration-state-change ease-state-change',
                        active
                          ? 'bg-primary-container border-primary/40 text-on-primary-container'
                          : 'bg-surface-container-low border-outline-variant text-on-surface-variant hover:text-on-surface',
                      )}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>

              <p className="text-[11px] text-on-surface-variant">{snippet.hint}</p>

              <div className="relative rounded-sm border border-outline-variant bg-surface-container-low">
                <button
                  type="button"
                  onClick={() =>
                    void copyText(snippet.code, 'snippet', 'Config snippet copied')
                  }
                  className="absolute top-1.5 right-1.5 inline-flex items-center gap-1 px-2 py-1 rounded-sm border border-outline-variant bg-surface-container-lowest hover:bg-surface-container text-[10px] font-medium text-on-surface"
                >
                  {copiedKey === 'snippet' ? (
                    <>
                      <Check className="w-3 h-3 text-secondary" />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy className="w-3 h-3" />
                      Copy
                    </>
                  )}
                </button>
                <pre className="p-2.5 pr-16 text-[11px] font-mono text-on-surface overflow-x-auto max-h-44 leading-relaxed">
                  {snippet.code}
                </pre>
              </div>
            </div>

            <div className="text-[11px] text-on-surface-variant border-t border-outline-variant pt-2 leading-snug">
              Test interactively with{' '}
              <code className="px-1 py-0.5 rounded bg-surface-container font-mono text-[10px] text-on-surface">
                npx @modelcontextprotocol/inspector
              </code>
              . Write actions require <code className="font-mono text-[10px]">confirm: true</code>.
            </div>
          </HoverCardContent>
        </HoverCard>

        <button
          type="button"
          onClick={handleDismiss}
          aria-label="Dismiss MCP banner"
          title="Dismiss"
          className="p-1.5 rounded-sm text-on-surface-variant hover:text-on-surface hover:bg-surface-container-low transition-colors"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
}
