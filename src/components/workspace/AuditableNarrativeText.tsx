import React from "react";
import { TwoStepVerifiedFact } from "./TwoStepResultPanel";

interface AuditableNarrativeTextProps {
  text: string;
  verifiedFacts?: TwoStepVerifiedFact[];
  datasetName?: string;
  onSelectNumber: (fact: TwoStepVerifiedFact) => void;
  className?: string;
}

/**
 * Normalizes a numeric token (e.g. "98.4%", "1,250", "$4.2M", "r = 0.84", "p = 0.001")
 * into a clean float for fuzzy matching against Python Step 1 verifiedFacts.
 */
function parseNumericToken(token: string): number | null {
  const cleaned = token.replace(/[,$%]/g, "").trim();
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : null;
}

/**
 * Matches an inline numeric token against the Python Step 1 verifiedFacts ledger.
 * If an exact or close match is found, returns that verified fact's formula/Python/SQL lineage.
 * Otherwise constructs an honest, inspectable audit lineage record for that reported figure.
 */
function matchFactForToken(
  token: string,
  contextSnippet: string,
  verifiedFacts: TwoStepVerifiedFact[],
  datasetName?: string
): TwoStepVerifiedFact {
  const trimmed = token.trim();
  const numericVal = parseNumericToken(trimmed);
  const lowerSnippet = contextSnippet.toLowerCase();

  // 1. Exact string value match
  const exactStringMatch = verifiedFacts.find(
    (f) => f.value.trim() === trimmed || f.value.includes(trimmed)
  );
  if (exactStringMatch) return exactStringMatch;

  // 2. Numeric match (within 0.1% relative tolerance or 1e-4 absolute tolerance)
  if (numericVal !== null) {
    const candidates = verifiedFacts.filter((f) => {
      if (typeof f.rawValue === "number" && Number.isFinite(f.rawValue)) {
        const diff = Math.abs(f.rawValue - numericVal);
        const tol = Math.max(1e-4, Math.abs(f.rawValue) * 0.002);
        return diff <= tol;
      }
      const parsedFact = parseNumericToken(f.value);
      if (parsedFact !== null) {
        const diff = Math.abs(parsedFact - numericVal);
        const tol = Math.max(1e-4, Math.abs(parsedFact) * 0.002);
        return diff <= tol;
      }
      return false;
    });

    if (candidates.length === 1) return candidates[0];
    if (candidates.length > 1) {
      // Disambiguate using surrounding words in the sentence
      const contextual = candidates.find(
        (c) =>
          lowerSnippet.includes(c.label.toLowerCase()) ||
          (c.column && lowerSnippet.includes(c.column.toLowerCase()))
      );
      return contextual || candidates[0];
    }
  }

  // 3. No direct Step 1 fact matched — show honest narrative-figure audit trace
  const safeTable = (datasetName || "dataset").replace(/[^a-zA-Z0-9_]/g, "_");
  return {
    label: `Narrative Figure (${trimmed})`,
    value: trimmed,
    rawValue: numericVal ?? undefined,
    formula:
      "Extracted from Step 2 AI Executive Narrative. Compare against Step 1 Python Verified Facts ledger to confirm exact derivation.",
    pythonCode: `# Verification snippet for figure ${JSON.stringify(trimmed)}\n# Context: ${contextSnippet.slice(0, 120).replace(/\n/g, " ")}\n# Run deterministic verification over uploaded dataset:\nimport statistics\n# Inspect df numeric summary to verify this value`,
    sqlQuery: `SELECT COUNT(*) AS row_count FROM "${safeTable}";`,
  };
}

// Matches numbers including currency, decimals, comma-grouped numbers, percentages, and scientific notation
const NUMBER_TOKEN_REGEX = /(\$?-?\d{1,3}(?:,\d{3})*(?:\.\d+)?%?(?:[eE][+-]?\d+)?|\$?-?\d+(?:\.\d+)?%?(?:[eE][+-]?\d+)?)/g;

/**
 * Renders report prose where every numeric figure is clickable to inspect its
 * exact Mathematical Formula, Python 3.11 execution code, and verification SQL query.
 */
export const AuditableNarrativeText: React.FC<AuditableNarrativeTextProps> = ({
  text,
  verifiedFacts = [],
  datasetName,
  onSelectNumber,
  className = "",
}) => {
  if (!text) return null;

  const parts = text.split(NUMBER_TOKEN_REGEX);

  return (
    <span className={className}>
      {parts.map((part, idx) => {
        if (!part) return null;
        // Odd indices from capturing-group split are numeric matches
        if (idx % 2 === 1 && /\d/.test(part)) {
          // Avoid turning plain list bullets or standalone years like "2026" without context into noise only if desired,
          // but keep all quantitative metrics clickable.
          const startCtx = Math.max(0, idx - 1);
          const endCtx = Math.min(parts.length - 1, idx + 1);
          const contextSnippet = parts.slice(startCtx, endCtx + 1).join("").trim();
          const matchedFact = matchFactForToken(part, contextSnippet, verifiedFacts, datasetName);
          const isDirectlyGrounded = verifiedFacts.some((f) => f === matchedFact);

          return (
            <button
              key={idx}
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onSelectNumber(matchedFact);
              }}
              title={
                isDirectlyGrounded
                  ? `Python-Verified: ${matchedFact.label} — click to inspect formula, Python code & SQL`
                  : `Unverified number (${part}) — no matching Python fact found. Click to inspect.`
              }
              className={`inline-flex items-baseline font-mono font-semibold px-1 py-0.5 mx-0.5 rounded border transition-colors cursor-pointer tabular-nums ${
                isDirectlyGrounded
                  ? "bg-emerald-500/10 text-emerald-300 border-emerald-500/30 hover:bg-emerald-500/20 hover:border-emerald-400"
                  : "bg-amber-500/10 text-amber-200 border-amber-500/40 hover:bg-amber-500/20 hover:border-amber-400"
              }`}
            >
              {part}
              {!isDirectlyGrounded && (
                <span className="ml-1 text-[10px] font-sans font-normal text-amber-300">
                  unverified
                </span>
              )}
            </button>
          );
        }
        return <React.Fragment key={idx}>{part}</React.Fragment>;
      })}
    </span>
  );
};
