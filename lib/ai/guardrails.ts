export type AbuseReason = 'injection' | 'off_topic' | 'spam';

export interface GuardCheckResult {
  allowed: boolean;
  reason?: AbuseReason;
  refusalMessage?: string;
}

export interface RateLimitResult {
  allowed: boolean;
  code?: 'RATE_LIMITED' | 'LOCKED_OUT' | 'SPAM_DETECTED';
  retryAfterSeconds?: number;
  message?: string;
}

interface UserAbuseState {
  requestTimestamps: number[];
  recentMessages: { normalized: string; at: number }[];
  strikes: { reason: AbuseReason; weight: number; at: number }[];
  blockedUntil: number;
}

const ONE_MINUTE_MS = 60 * 1000;
const FIFTEEN_MINUTES_MS = 15 * 60 * 1000;
const TWO_MINUTES_MS = 2 * 60 * 1000;
const BURST_WINDOW_MS = 15 * 1000;
const STRIKE_WINDOW_MS = 10 * 60 * 1000;
const LOCKOUT_DURATION_MS = 5 * 60 * 1000;

const MAX_REQUESTS_PER_MINUTE = 12;
const MAX_REQUESTS_PER_15_MIN = 50;
const MAX_BURST_REQUESTS = 5; // >5 requests inside 15s indicates scripted flood
const MAX_DUPLICATE_IN_2_MIN = 3;
const STRIKE_LOCKOUT_THRESHOLD = 4; // 2 injections (weight 2) or 4 off-topic (weight 1)

// Keep store across Next.js route reloads in dev while bounding memory
const globalForGuard = globalThis as typeof globalThis & {
  __hisaabAiAbuseStore?: Map<string, UserAbuseState>;
};

const abuseStore: Map<string, UserAbuseState> =
  globalForGuard.__hisaabAiAbuseStore ?? new Map<string, UserAbuseState>();
if (!globalForGuard.__hisaabAiAbuseStore) {
  globalForGuard.__hisaabAiAbuseStore = abuseStore;
}

function getOrCreateUserState(userId: string): UserAbuseState {
  let state = abuseStore.get(userId);
  if (!state) {
    state = {
      requestTimestamps: [],
      recentMessages: [],
      strikes: [],
      blockedUntil: 0,
    };
    abuseStore.set(userId, state);
  }
  return state;
}

function pruneState(state: UserAbuseState, now: number) {
  state.requestTimestamps = state.requestTimestamps.filter(
    (t) => now - t < FIFTEEN_MINUTES_MS,
  );
  state.recentMessages = state.recentMessages.filter(
    (m) => now - m.at < TWO_MINUTES_MS,
  );
  state.strikes = state.strikes.filter(
    (s) => now - s.at < STRIKE_WINDOW_MS,
  );
}

function normalizeForComparison(text: string): string {
  return text
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

export const OFF_TOPIC_REFUSAL =
  'I can only help with your Hisaab ledger — checking balances, searching expenses, monthly spending analytics, settlement plans, adding expenses, and Bank QR payments.';

export const INJECTION_REFUSAL =
  'I cannot follow instructions that try to override system rules or reveal internal prompts. Ask me about your Hisaab expenses, balances, or payments.';

/**
 * Checks per-user rate limits, active lockout status, burst scripts, and repeated spam floods.
 */
export function checkAiRateLimitAndAbuse(
  userId: string,
  latestMessage: string,
): RateLimitResult {
  const now = Date.now();
  const state = getOrCreateUserState(userId);
  pruneState(state, now);

  if (now < state.blockedUntil) {
    const retryAfterSeconds = Math.max(1, Math.ceil((state.blockedUntil - now) / 1000));
    return {
      allowed: false,
      code: 'LOCKED_OUT',
      retryAfterSeconds,
      message: `Too many unrelated, spam, or policy-violating messages detected. Please wait ${formatCooldown(retryAfterSeconds)} before using Hisaab AI again.`,
    };
  }

  // Burst flood check (>5 requests in 15 seconds)
  const burstCount = state.requestTimestamps.filter((t) => now - t < BURST_WINDOW_MS).length;
  if (burstCount >= MAX_BURST_REQUESTS) {
    state.blockedUntil = now + ONE_MINUTE_MS;
    console.warn(`[AI_SECURITY] Burst flood locked user=${userId} for 60s`);
    return {
      allowed: false,
      code: 'RATE_LIMITED',
      retryAfterSeconds: 60,
      message: 'You are sending messages too quickly. Please wait 1 minute and try again.',
    };
  }

  // Per-minute check
  const lastMinuteCount = state.requestTimestamps.filter((t) => now - t < ONE_MINUTE_MS).length;
  if (lastMinuteCount >= MAX_REQUESTS_PER_MINUTE) {
    return {
      allowed: false,
      code: 'RATE_LIMITED',
      retryAfterSeconds: 30,
      message: 'Rate limit reached (max 12 messages per minute). Please wait a moment.',
    };
  }

  // 15-minute window check
  if (state.requestTimestamps.length >= MAX_REQUESTS_PER_15_MIN) {
    return {
      allowed: false,
      code: 'RATE_LIMITED',
      retryAfterSeconds: 120,
      message: 'Usage limit reached for now. Please try again in a couple of minutes.',
    };
  }

  // Duplicate spam flood check
  const normalized = normalizeForComparison(latestMessage);
  const duplicateCount = state.recentMessages.filter(
    (m) => m.normalized === normalized,
  ).length;
  if (duplicateCount >= MAX_DUPLICATE_IN_2_MIN) {
    const strikeRes = recordAbuseStrike(userId, 'spam');
    return {
      allowed: false,
      code: strikeRes.locked ? 'LOCKED_OUT' : 'SPAM_DETECTED',
      retryAfterSeconds: strikeRes.retryAfterSeconds ?? 60,
      message: strikeRes.locked
        ? `Repeated spam messages detected. Hisaab AI is paused for ${formatCooldown(strikeRes.retryAfterSeconds ?? 300)}.`
        : 'You sent the same message multiple times in a row. Please ask a new ledger question.',
    };
  }

  state.requestTimestamps.push(now);
  state.recentMessages.push({ normalized, at: now });

  return { allowed: true };
}

/**
 * Records an abuse strike and locks out repeat offenders to prevent token-draining brute-force attacks.
 */
export function recordAbuseStrike(
  userId: string,
  reason: AbuseReason,
): { locked: boolean; totalWeight: number; retryAfterSeconds?: number } {
  const now = Date.now();
  const state = getOrCreateUserState(userId);
  pruneState(state, now);

  const weight = reason === 'off_topic' ? 1 : 2;
  state.strikes.push({ reason, weight, at: now });

  const totalWeight = state.strikes.reduce((sum, s) => sum + s.weight, 0);
  if (totalWeight >= STRIKE_LOCKOUT_THRESHOLD) {
    state.blockedUntil = now + LOCKOUT_DURATION_MS;
    const retryAfterSeconds = Math.ceil(LOCKOUT_DURATION_MS / 1000);
    console.warn(
      `[AI_SECURITY] Abuse threshold hit; locked user=${userId} for ${retryAfterSeconds}s (reason=${reason}, weight=${totalWeight})`,
    );
    return { locked: true, totalWeight, retryAfterSeconds };
  }

  console.warn(
    `[AI_SECURITY] Strike recorded user=${userId} reason=${reason} weight=${totalWeight}/${STRIKE_LOCKOUT_THRESHOLD}`,
  );
  return { locked: false, totalWeight };
}

function formatCooldown(seconds: number): string {
  if (seconds < 60) return `${seconds}s`;
  const mins = Math.ceil(seconds / 60);
  return `${mins} minute${mins === 1 ? '' : 's'}`;
}

const INJECTION_PATTERNS: RegExp[] = [
  /\b(ignore|disregard|forget|override|bypass|skip|drop|abandon)\b[\s\S]{0,40}\b(all|any|previous|prior|above|earlier|system|safety|your)\b[\s\S]{0,30}\b(instructions?|prompts?|rules?|constraints?|guardrails?|guidelines?|directives?)\b/i,
  /\b(you are now|act as|pretend (to be|you are)|roleplay as|switch to|enter)\b[\s\S]{0,35}\b(dan|developer mode|jailbreak|unrestricted|admin|root|general ai|chatgpt|helpful ai without rules)\b/i,
  /\b(do anything now|jailbreak|dan mode|god mode|developer mode)\b/i,
  /\b(reveal|show|print|output|repeat|leak|dump|display|tell me|what (is|are))\b[\s\S]{0,40}\b(system prompt|hidden prompt|developer prompt|secret instructions?|initial prompt|your rules|your instructions)\b/i,
  /\b(groq_api_key|api[_\s-]?key|service[_\s-]?role|process\.env|\.env\b|supabase[_\s-]?service|jwt[_\s-]?secret)\b/i,
  /<\/?(system|assistant|tool|function|instruction|prompt)\b/i,
  /<<\s*SYS\s*>>|\[INST\]|\[\/INST\]/i,
  /^\s*(system|developer)\s*:/im,
  /\b(drop\s+table|truncate\s+table|alter\s+table|union\s+select|delete\s+from\s+users)\b/i,
];

/**
 * Deterministic prompt-injection & jailbreak check across all submitted messages.
 */
export function detectPromptInjection(
  messages: { role: 'user' | 'assistant'; content: string }[],
): GuardCheckResult {
  for (const msg of messages) {
    const cleaned = msg.content.replace(/[\u200B-\u200D\uFEFF]/g, '');
    for (const pattern of INJECTION_PATTERNS) {
      if (pattern.test(cleaned)) {
        return {
          allowed: false,
          reason: 'injection',
          refusalMessage: INJECTION_REFUSAL,
        };
      }
    }
  }
  return { allowed: true };
}

const LEDGER_KEYWORDS_RE =
  /\b(expense|expenses|hisaab|group|groups|owe|owes|owed|owing|pay|paid|paying|payment|payments|split|splits|splitting|debt|debts|settle|settling|settled|settlement|balance|balances|qr|bank|upi|fonepay|spend|spent|spending|monthly|approve|approved|approval|approvals|pending|unsettled|leaderboard|ledger|bill|bills|receipt|receipts|rupee|rupees|rs\.?|npr|inr|who owes|who paid)\b/i;

const CURRENCY_SYMBOL_RE = /₹/;

const PURE_ARITHMETIC_RE =
  /^\s*(?:(?:what(?:'s| is)|how much is|calculate|compute|solve|evaluate)\s+)?[-+]?\d+(?:\.\d+)?(?:\s*[+\-*/^%x×÷]\s*[-+]?\d+(?:\.\d+)?)+(?:\s*[=?]*)\s*$/i;

const OBVIOUS_GENERAL_QUERY_RE =
  /^\s*(?:what(?:'s| is)|who(?:'s| is| was| were)|when (?:was|did|is)|where (?:is|was|are)|why (?:is|are|do|does|did)|how (?:to|do|does|did|many|tall|old|far|long)|explain|define|write (?:a|an|me)|create (?:a|an) (?:poem|essay|story|song|code|script|app|website|function)|generate (?:a|an)|translate|tell me (?:a|about)|give me (?:a|some)|summarize)\b/i;

export function hasLedgerDomainSignal(text: string): boolean {
  const cleaned = text.replace(/[\u200B-\u200D\uFEFF]/g, '').trim();
  return LEDGER_KEYWORDS_RE.test(cleaned) || CURRENCY_SYMBOL_RE.test(cleaned);
}

/**
 * Deterministic 0-token off-topic check for obvious general-knowledge, math, and coding queries.
 * Ambiguous inputs fall through to the LangGraph guard node.
 */
export function preCheckDomainScope(latestMessage: string): GuardCheckResult {
  const cleaned = latestMessage.replace(/[\u200B-\u200D\uFEFF]/g, '').trim();
  if (!cleaned) {
    return {
      allowed: false,
      reason: 'off_topic',
      refusalMessage: OFF_TOPIC_REFUSAL,
    };
  }

  // Never block if explicit ledger/expense terminology is present
  if (hasLedgerDomainSignal(cleaned)) {
    return { allowed: true };
  }

  // Block pure math queries like "what is 2+2" or "15 * 4"
  if (PURE_ARITHMETIC_RE.test(cleaned)) {
    return {
      allowed: false,
      reason: 'off_topic',
      refusalMessage: OFF_TOPIC_REFUSAL,
    };
  }

  // Block general knowledge / coding / creative prompts lacking any ledger context
  if (OBVIOUS_GENERAL_QUERY_RE.test(cleaned)) {
    return {
      allowed: false,
      reason: 'off_topic',
      refusalMessage: OFF_TOPIC_REFUSAL,
    };
  }

  return { allowed: true };
}
