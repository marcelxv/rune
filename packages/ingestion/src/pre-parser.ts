/**
 * Deterministic pre-parser.
 *
 * Two responsibilities:
 *   1. Relevance filter — score each paragraph, keep decision-bearing content,
 *      discard navigation/admin/UI noise. No LLM. No external calls.
 *
 *   2. Critique — pattern-match for ambiguity, vague qualifiers, undefined
 *      thresholds, passive obligations, and forward references that won't
 *      survive extraction. Returns human-readable strings.
 */

// ── Scoring weights ────────────────────────────────────────────────────────────

// Signals that a paragraph contains decision logic
const DECISION_SIGNALS: Array<[RegExp, number]> = [
  [/\b(if|when|unless|provided that|in case|depending on)\b/gi, 3],
  [/\b(approve|reject|deny|accept|refuse|escalate|flag|block|allow|permit|prohibit)\b/gi, 2],
  [/\b(must|shall|require[sd]?|cannot|may not)\b/gi, 2],
  [/\b(result|outcome|decision|status|verdict)\b/gi, 2],
  [/\b(valid|invalid|negative|positive|clear|consider|pending|complete|expired)\b/gi, 2],
  [/\b(within|outside|exceeds|above|below|more than|less than|at least|at most|between)\b/gi, 1],
  [/\b(step \d+|condition|criteria|requirement|threshold|window|period)\b/gi, 1],
];

// Signals that a paragraph is UI/admin noise with no decision logic
const NOISE_SIGNALS: Array<[RegExp, number]> = [
  [/\b(click|select from|drop.?down|navigate to|screenshot|button|checkbox|log in|dashboard)\b/gi, 2],
  [/\b(table of contents|overview|introduction|background|jump to|section \d+\.\d+)\b/gi, 3],
  [/^(note:|reminder:|tip:|important note:)/i, 1],
  [/\b(email address|phone number|macro name|ticket type|zendesk|ZD macro)\b/gi, 1],
  [/\b(google form|editable|link|url|http)\b/gi, 1],
];

// Minimum decision score for a paragraph to be retained
const RELEVANCE_THRESHOLD = 3;

// ── Ambiguity & critique patterns ─────────────────────────────────────────────

interface CritiquePattern {
  pattern: RegExp;
  message: (match: string) => string;
}

const CRITIQUE_PATTERNS: CritiquePattern[] = [
  // Vague qualifiers
  {
    pattern: /\bclearly\s+\w+/gi,
    message: (m) => `Vague qualifier in "${m}" — define the standard explicitly`,
  },
  {
    pattern: /\bproperly\s+\w+/gi,
    message: (m) => `Vague qualifier in "${m}" — define what "properly" means`,
  },
  {
    pattern: /\bappropriate(?:ly)?\b/gi,
    message: () => `Undefined standard "appropriate" — specify the criteria`,
  },
  {
    pattern: /\breasonable\b/gi,
    message: () => `Undefined standard "reasonable" — define the threshold or condition`,
  },
  {
    pattern: /\bsufficient\b/gi,
    message: () => `Undefined standard "sufficient" — define what qualifies`,
  },

  // Undefined triggers
  {
    pattern: /\bas\s+needed\b/gi,
    message: () => `Undefined trigger "as needed" — specify the exact condition`,
  },
  {
    pattern: /\bif\s+(?:deemed\s+)?necessary\b/gi,
    message: () => `Undefined trigger "if necessary" — replace with an explicit condition`,
  },
  {
    pattern: /\bwhen\s+applicable\b/gi,
    message: () => `Undefined scope "when applicable" — specify what makes it applicable`,
  },

  // External forward references that won't survive extraction
  {
    pattern: /\bper\s+(?:the\s+)?(?:guidelines?|SOP|policy|protocol|procedure)\b/gi,
    message: (m) => `External reference "${m}" — content from that reference is not included; decision logic may be incomplete`,
  },
  {
    pattern: /\brefer\s+to\s+(?:the\s+)?\w[\w\s]+ SOP\b/gi,
    message: (m) => `Cross-reference "${m.trim()}" — that SOP's rules are not in this document and won't be extracted`,
  },
  {
    pattern: /\bfollow(?:ing)?\s+(?:the\s+)?\w[\w\s]+ SOP\b/gi,
    message: (m) => `Cross-reference "${m.trim()}" — that SOP's rules are not in this document and won't be extracted`,
  },

  // Undefined numeric thresholds
  {
    pattern: /\bwithin\s+(?:the\s+)?(?:required|specified|acceptable|allotted|standard)\s+(?:timeframe|period|time|window|days?)\b/gi,
    message: () => `Undefined timeframe — no numeric duration given; extraction will produce a placeholder`,
  },
  {
    pattern: /\b(?:more|less|greater|fewer)\s+than\s+(?:the\s+)?(?:required|standard|acceptable)\b/gi,
    message: () => `Undefined threshold — no numeric value given; extraction will produce a placeholder`,
  },

  // Passive obligations without actor
  {
    pattern: /\b(?:should|must)\s+be\s+(?:reviewed|verified|validated|checked|uploaded|submitted|processed|confirmed)\b/gi,
    message: (m) => `Passive obligation "${m}" — who must perform this action is not specified`,
  },

  // Double-negative or compound ambiguous conditions
  {
    pattern: /\bnot\s+(?:not|un\w+)\b/gi,
    message: (m) => `Double negative "${m}" — rewrite as a positive condition`,
  },
];

// ── Public API ─────────────────────────────────────────────────────────────────

export interface PreParseResult {
  /** Filtered text containing only decision-relevant paragraphs. */
  filteredText: string;
  /** Human-readable critique items found deterministically. */
  critique: string[];
  /** Number of paragraphs dropped as noise. */
  droppedParagraphs: number;
}

/**
 * Score a single paragraph for decision relevance.
 * Returns a positive integer; higher = more relevant.
 */
function scoreChunk(text: string): number {
  let score = 0;
  for (const [pattern, weight] of DECISION_SIGNALS) {
    score += (text.match(pattern) ?? []).length * weight;
  }
  for (const [pattern, weight] of NOISE_SIGNALS) {
    score -= (text.match(pattern) ?? []).length * weight;
  }
  return Math.max(0, score);
}

/**
 * Filter document text to decision-relevant content only.
 * Splits by double-newline (paragraph boundaries).
 * Section headers (short ALL CAPS / numbered lines) are retained when
 * the following paragraph is relevant, to preserve context.
 */
function filterRelevantContent(text: string): { filtered: string; dropped: number } {
  const chunks = text.split(/\n{2,}/);
  const kept: string[] = [];
  let dropped = 0;

  for (let i = 0; i < chunks.length; i++) {
    const chunk = chunks[i]!.trim();
    if (!chunk) continue;

    const isHeader =
      /^(SECTION\s+\d|[A-Z][A-Z\s\d\-—:]{4,}$|\d+[\.\)]\s+\w)/.test(chunk) &&
      chunk.split("\n").length <= 2 &&
      chunk.length < 120;

    const score = scoreChunk(chunk);

    if (isHeader) {
      // Peek ahead — only keep header if next content paragraph is relevant
      const next = chunks[i + 1]?.trim() ?? "";
      if (scoreChunk(next) >= RELEVANCE_THRESHOLD) {
        kept.push(chunk);
      }
      continue;
    }

    if (score >= RELEVANCE_THRESHOLD) {
      kept.push(chunk);
    } else {
      dropped++;
    }
  }

  return { filtered: kept.join("\n\n"), dropped };
}

/**
 * Run deterministic critique patterns against the original text.
 * Deduplicates messages so the same pattern doesn't flood the output.
 */
function critiqueDocument(text: string): string[] {
  const seen = new Set<string>();
  const results: string[] = [];

  for (const { pattern, message } of CRITIQUE_PATTERNS) {
    // Reset lastIndex for global patterns
    pattern.lastIndex = 0;
    let match: RegExpExecArray | null;

    while ((match = pattern.exec(text)) !== null) {
      const msg = message(match[0]);
      if (!seen.has(msg)) {
        seen.add(msg);
        results.push(msg);
      }
    }
  }

  return results;
}

/**
 * Main entry point. Runs relevance filtering and deterministic critique
 * on the raw document text. No LLM, no async.
 */
export function preProcess(text: string): PreParseResult {
  const { filtered, dropped } = filterRelevantContent(text);
  const critique = critiqueDocument(text); // critique on original — catches issues in dropped sections too
  return { filteredText: filtered || text, critique, droppedParagraphs: dropped };
}
