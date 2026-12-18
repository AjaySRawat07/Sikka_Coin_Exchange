const PROHIBITED_ADVICE_PATTERNS: RegExp[] = [
  /\bguaranteed\b/i,
  /\bwill\s+(reach|hit|pump|dump|moon|crash|soar|rally|double|triple)\b/i,
  /\b(buy|sell)\s+now\b/i,
  /\bstrong\s+(buy|sell)\b/i,
  /\bprice\s+target\b/i,
  /\b(short|long)\s+it\b/i,
  /\byou\s+(should|must)\s+(buy|sell)\b/i,
  /\bauto[-\s]?trade\b/i,
];

// Timeframe / benign unit tokens stripped before extracting cited metrics
const BENIGN_TIMEFRAME_REGEX = /\b(24h|12h|4h|1h|30m|15m|5m|1m|7d|30d|1d)\b/gi;

export interface GuardrailValidationResult {
  valid: boolean;
  reason?: string;
}

function collectAllowedNumbers(source: unknown, out: number[]): void {
  if (source === null || source === undefined) return;
  if (typeof source === "number") {
    if (Number.isFinite(source)) out.push(Math.abs(source));
    return;
  }
  if (typeof source === "string") {
    const cleaned = source.replace(/,/g, "").trim();
    if (/^-?\d+(\.\d+)?$/.test(cleaned)) {
      const n = Number(cleaned);
      if (Number.isFinite(n)) out.push(Math.abs(n));
    }
    return;
  }
  if (Array.isArray(source)) {
    for (const item of source) {
      collectAllowedNumbers(item, out);
    }
    return;
  }
  if (typeof source === "object") {
    for (const val of Object.values(source as Record<string, unknown>)) {
      collectAllowedNumbers(val, out);
    }
  }
}

function matchesAnyAllowed(candidate: number, allowed: number[]): boolean {
  // Allow trivial small bullet/list ordinals (1, 2, 3)
  if (candidate === 1 || candidate === 2 || candidate === 3) {
    return true;
  }

  for (const ref of allowed) {
    const diff = Math.abs(candidate - ref);
    // Allow exact or display-precision rounding up to 0.05 (or 0.1 for whole-percent rounding)
    const tol = Number.isInteger(candidate) && !Number.isInteger(ref) ? 0.51 : 0.05;
    if (diff <= tol) {
      return true;
    }
  }
  return false;
}

export function validateAiTextGuardrails(params: {
  text: string;
  maxChars?: number;
  allowedNumbersSource?: unknown;
  enforceNumericTraceability?: boolean;
}): GuardrailValidationResult {
  const trimmed = params.text.trim();
  if (!trimmed) {
    return { valid: false, reason: "EMPTY_RESPONSE" };
  }

  if (params.maxChars && trimmed.length > params.maxChars) {
    return { valid: false, reason: "EXCEEDS_MAX_LENGTH" };
  }

  for (const pattern of PROHIBITED_ADVICE_PATTERNS) {
    if (pattern.test(trimmed)) {
      return { valid: false, reason: "PROHIBITED_DIRECTIVE_OR_PREDICTION" };
    }
  }

  if (params.enforceNumericTraceability && params.allowedNumbersSource !== undefined) {
    const allowed: number[] = [];
    collectAllowedNumbers(params.allowedNumbersSource, allowed);

    const scrubbed = trimmed.replace(BENIGN_TIMEFRAME_REGEX, " ");
    const matches = scrubbed.match(/(?<![A-Za-z])\d[\d,]*(?:\.\d+)?/g) ?? [];

    for (const rawToken of matches) {
      const normalized = rawToken.replace(/,/g, "");
      const num = Number(normalized);
      if (!Number.isFinite(num)) continue;

      if (!matchesAnyAllowed(Math.abs(num), allowed)) {
        return {
          valid: false,
          reason: `UNTRACED_NUMBER:${normalized}`,
        };
      }
    }
  }

  return { valid: true };
}
