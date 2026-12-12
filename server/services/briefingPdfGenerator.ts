/**
 * Zero-DOM, pure Node.js PDF 1.4 Board Briefing Generator.
 * Produces a valid, standards-compliant PDF Buffer with executive metrics,
 * grounded narrative summary, and Cryptographic Audit Certificate metadata
 * for attachment to scheduled CFO emails.
 */

export interface BriefingPdfInput {
  title: string;
  datasetTable: string;
  generatedAt: string;
  pipelineUsed: string;
  certificateId: string;
  sha256Hash: string;
  verifyPath: string;
  summary: string;
  metrics: Array<{ label: string; value: string | number; unit?: string }>;
  insights?: string[];
  recommendations?: string[];
}

function escapePdfText(input: string): string {
  // Strip non-ASCII printable characters safely for standard Helvetica WinAnsi encoding
  const ascii = String(input || "")
    .replace(/[\r\t]+/g, " ")
    .replace(/[^\x20-\x7E]/g, " ")
    .trim();
  return ascii.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
}

function wrapText(text: string, maxChars: number): string[] {
  const paragraphs = String(text || "").split(/\n+/);
  const out: string[] = [];
  for (const para of paragraphs) {
    const words = para.trim().split(/\s+/).filter(Boolean);
    if (words.length === 0) continue;
    let line = "";
    for (const w of words) {
      if (!line) {
        line = w;
      } else if (line.length + 1 + w.length <= maxChars) {
        line += ` ${w}`;
      } else {
        out.push(line);
        line = w;
      }
    }
    if (line) out.push(line);
  }
  return out;
}

export function buildBriefingPdfBuffer(input: BriefingPdfInput): Buffer {
  const ops: string[] = [];
  let y = 760;

  const pushText = (text: string, size: number, bold = false, x = 50) => {
    if (y < 55) return;
    const font = bold ? "/F2" : "/F1";
    ops.push(`BT ${font} ${size} Tf ${x} ${y} Td (${escapePdfText(text)}) Tj ET`);
    y -= size + 5;
  };

  const pushRule = () => {
    if (y < 60) return;
    ops.push(`0.85 w 50 ${y + 4} m 562 ${y + 4} l S`);
    y -= 10;
  };

  // Header
  pushText("VIVEXA — SIGNED EXECUTIVE BOARD BRIEFING", 11, true);
  pushText(input.title.slice(0, 90), 17, true);
  pushText(`Dataset Table: ${input.datasetTable}  |  Generated: ${input.generatedAt}`, 9, false);
  pushText(`Pipeline: ${input.pipelineUsed}  |  Audit Certificate: ${input.certificateId}`, 9, false);
  pushRule();

  // Verified Metrics Table
  pushText("VERIFIED QUANTITATIVE METRICS", 11, true);
  const topMetrics = (input.metrics || []).slice(0, 12);
  if (topMetrics.length === 0) {
    pushText("No numerical metrics recorded for this run.", 9, false);
  } else {
    for (const m of topMetrics) {
      const valStr = m.unit ? `${m.value} ${m.unit}` : String(m.value);
      pushText(`- ${m.label}: ${valStr}`, 9.5, false, 58);
    }
  }
  y -= 6;
  pushRule();

  // Executive Summary
  pushText("EXECUTIVE SUMMARY (GROUNDED IN PYTHON + SQL FACTS)", 11, true);
  const summaryLines = wrapText(input.summary, 92).slice(0, 22);
  for (const line of summaryLines) {
    pushText(line, 9.5, false);
  }
  y -= 6;

  // Insights & Recommendations if space allows
  if (input.insights && input.insights.length > 0 && y > 180) {
    pushRule();
    pushText("KEY VERIFIED FINDINGS", 11, true);
    for (const ins of input.insights.slice(0, 5)) {
      for (const l of wrapText(`• ${ins}`, 88).slice(0, 2)) {
        pushText(l, 9, false, 56);
      }
    }
  }

  if (input.recommendations && input.recommendations.length > 0 && y > 140) {
    y -= 4;
    pushText("RECOMMENDED ACTIONS", 11, true);
    for (const rec of input.recommendations.slice(0, 4)) {
      for (const l of wrapText(`• ${rec}`, 88).slice(0, 2)) {
        pushText(l, 9, false, 56);
      }
    }
  }

  // Cryptographic Lineage Footer
  y = Math.min(y, 115);
  pushRule();
  pushText("CRYPTOGRAPHIC AUDIT LINEAGE", 10, true);
  pushText(`Certificate ID: ${input.certificateId}`, 8.5, false);
  pushText(`SHA-256 Digest: ${input.sha256Hash}`, 8.5, false);
  pushText(`Public Verify Path: ${input.verifyPath}`, 8.5, false);

  const streamContent = ops.join("\n");
  const streamBytes = Buffer.byteLength(streamContent, "utf8");

  const objects: string[] = [
    "1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n",
    "2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n",
    "3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>\nendobj\n",
    "4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n",
    "5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj\n",
    `6 0 obj\n<< /Length ${streamBytes} >>\nstream\n${streamContent}\nendstream\nendobj\n`,
  ];

  let pdf = "%PDF-1.4\n";
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(pdf, "utf8"));
    pdf += obj;
  }

  const xrefStart = Buffer.byteLength(pdf, "utf8");
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += "0000000000 65535 f \n";
  for (let i = 1; i <= objects.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`;

  return Buffer.from(pdf, "utf8");
}
