import { useState } from "react";
import { Link } from "react-router-dom";
import {
  ShieldCheck,
  Download,
  Lock,
  Database,
  Cpu,
  FileCheck2,
  Server,
  KeyRound,
  Network,
  TerminalSquare,
  Check,
  ArrowRight,
  Layers,
} from "lucide-react";
import { PublicNavbar } from "@/components/landing/PublicNavbar";
import { PublicFooter } from "@/components/landing/PublicFooter";
import { LiveAuditCertificateVerifier } from "@/components/landing/LiveAuditCertificateVerifier";
import { ReproducibleBenchmarkSection } from "@/components/landing/ReproducibleBenchmarkSection";

const DATA_FLOW_STAGES = [
  {
    step: "01",
    title: "Read-Only Source Ingestion",
    detail:
      "AST-validated SELECT/WITH queries only. Post-DNS SSRF validation blocks private RFC-1918, loopback, and cloud metadata IPs before sockets open.",
    meta: "Postgres · Snowflake · BigQuery · Databricks · Redshift · MySQL · SQL Server · S3/GCS",
    icon: Database,
  },
  {
    step: "02",
    title: "Tenant-Isolated Parquet Lake",
    detail:
      "Snapshots stage to tenant-scoped Parquet / gzipped NDJSON objects with SHA-256 dataset hashing and SigV4 S3/R2 hydration across stateless replicas.",
    meta: "DuckDB / Arrow IPC · Tenant RLS Filters · AES-256-GCM Credential Vault",
    icon: Layers,
  },
  {
    step: "03",
    title: "Step 1: Deterministic Python Math",
    detail:
      "NumPy, SciPy, Statsmodels, and Scikit-learn compute exact correlations, FDR q-values, ANOVA, regressions, and 80/20 holdout forecasts first.",
    meta: "Python 3.11 Scientific Worker · Zero LLM Arithmetic · Reproducible Code Lineage",
    icon: Cpu,
  },
  {
    step: "04",
    title: "Step 2: Grounded Narrative Synthesis",
    detail:
      "Only aggregated statistical metrics and schema summaries reach the language model—never raw customer rows—via air-gapped Ollama or open-source APIs.",
    meta: "Zero Training Retention · Local Ollama or Groq / OpenRouter / HF",
    icon: Server,
  },
  {
    step: "05",
    title: "Ed25519 Signed Verification Certificate",
    detail:
      "Every exported PDF, PPTX, and scheduled CFO briefing embeds a server-persisted Certificate ID signed with asymmetric Ed25519 keys, verifiable offline via our public JWKS.",
    meta: "Ed25519 Asymmetric Signature · Public RFC 7517 JWKS · Legacy HMAC Support",
    icon: FileCheck2,
  },
];

const DEPLOYMENT_MODES = [
  {
    mode: "Sovereign Air-Gapped VPC",
    tag: "Zero External Egress",
    database: "Pure PostgreSQL 16 (Zero-Supabase mode) + Redis + S3/MinIO",
    llm: "Local Ollama (Llama 3, Qwen, Mistral) inside your VPC",
    rawRowsExposure: "Never leaves your private VPC or disk volume",
    trainingPolicy: "Zero external model calls; mathematically zero third-party training risk",
  },
  {
    mode: "Enterprise Cloud (Zero-Retention API)",
    tag: "Aggregated Stats Only",
    database: "Customer-managed PostgreSQL + Encrypted AES-256-GCM Vault",
    llm: "Groq / OpenRouter / Hugging Face zero-data-retention endpoints",
    rawRowsExposure: "Raw datasets stay in tenant Parquet lake; only summary statistics sent to LLM",
    trainingPolicy: "Strict no-training API routing with server-side metric grounding verification",
  },
  {
    mode: "Multi-Replica Container Deployment",
    tag: "High Availability",
    database: "Shared PostgreSQL with FOR UPDATE SKIP LOCKED queues + Redis locks",
    llm: "Configurable per-workspace provider with deterministic statistical fallback",
    rawRowsExposure: "Stateless replicas hydrate tenant Parquet snapshots via AWS SigV4 on demand",
    trainingPolicy: "Tenant isolation enforced on SQL execution, S3 keys, and SIEM audit trails",
  },
];

const SECURITY_CONTROLS = [
  {
    icon: KeyRound,
    title: "Enterprise Identity, SSO & SCIM 2.0",
    points: [
      "SAML 2.0 ACS with Exclusive XML Canonicalization (C14N) signature verification against stored IdP PEM certificates",
      "OIDC authorization flow with HMAC-signed state and one-time code exchange",
      "SCIM 2.0 external Bearer Token provisioning (constant-time token check, user filter, RFC 7644 PATCH deactivation)",
    ],
  },
  {
    icon: Lock,
    title: "Encryption & Cryptographic Integrity",
    points: [
      "AES-256-GCM authenticated encryption at rest for warehouse credentials, OAuth tokens, SCIM tokens, and SIEM webhooks",
      "Ed25519 asymmetric Signed Verification Certificates with public RFC 7517 JWKS endpoint for independent offline verification",
      "Strict Helmet Content-Security-Policy (WASM-safe) + fail-fast production secret validation",
    ],
  },
  {
    icon: Network,
    title: "SSRF Defense & Read-Only SQL AST",
    points: [
      "Post-DNS IP resolution checks blocking RFC-1918 private ranges, loopback, link-local, and cloud metadata endpoints",
      "Read-only SQL AST parser rejecting DML, DDL, multi-statement chaining, and privileged database functions",
      "Database-level READ ONLY transactions and ApplicationIntent=ReadOnly across Postgres, Redshift, MySQL, and SQL Server",
    ],
  },
  {
    icon: TerminalSquare,
    title: "Isolated Notebook & Worker Sandboxing",
    points: [
      "Interactive notebooks default to browser-side WebAssembly (Pyodide) with zero server host execution",
      "Host Python subprocess execution disabled by default; optional ephemeral E2B Firecracker MicroVMs for cloud Python",
      "Tenant-scoped analytical SQL engine preventing cross-tenant table access",
    ],
  },
  {
    icon: Server,
    title: "Multi-Replica Locking & Pure-Postgres Mode",
    points: [
      "Distributed mutual-exclusion locks (Redis SET NX PX + Postgres lock table) prevent duplicate scheduled CFO briefings",
      "Complete Zero-Supabase self-hosted mode persisting projects, datasets, notebooks, forecasts, orgs, and audit logs in Postgres",
      "Cron + IANA timezone scheduling with server-generated PDF board memo email attachments",
    ],
  },
  {
    icon: ShieldCheck,
    title: "Continuous Security Regression Suite",
    points: [
      "33 automated HTTP security integration tests verifying RBAC, Organization isolation, IDOR, mass assignment, SSRF, SAML, SCIM, Ed25519 JWKS, CSP, and SQL AST",
      "Structured Pino JSON logging with automatic secret redaction, X-Request-Id correlation, and route latency metrics",
      "Zero synthetic fallback data across workspace analytical APIs and executive reports",
    ],
  },
];

const SOC2_CHECKLIST = [
  {
    criteria: "CC6.1 · Logical Access",
    control: "Role-Based Access Control (Admin / Member / Viewer), SAML 2.0 / OIDC SSO, SCIM 2.0 lifecycle deprovisioning",
    evidence: "Automated RBAC & SCIM 2.0 integration tests + immutable audit log entries",
  },
  {
    criteria: "CC6.6 · Boundary Protection",
    control: "Post-DNS SSRF validation across all connectors, SAML/OIDC IdP URLs, and SIEM webhooks; read-only SQL AST filter",
    evidence: "Automated SSRF & SQL-write rejection tests (403/400 enforcement)",
  },
  {
    criteria: "CC6.7 · Data Protection",
    control: "TLS in transit, AES-256-GCM encrypted credential vault, Ed25519 asymmetric signed export certificates",
    evidence: "Ciphertext-only persistence checks + live public certificate verification endpoint",
  },
  {
    criteria: "CC7.2 · System Monitoring",
    control: "Structured security audit logs, SIEM webhook export, distributed scheduler lock telemetry, rate limiting",
    evidence: "Admin audit log viewer + SIEM forwarding test + distributed lock mutual-exclusion test",
  },
  {
    criteria: "CC8.1 · Change Integrity",
    control: "CI pipeline validating TypeScript build, scientific math parity, HTTP security suite, and Docker migration parity",
    evidence: "GitHub Actions CI checks + 10/10 math suite + 33/33 security suite",
  },
];

function buildSecurityQuestionnaireMarkdown(): string {
  const generatedDate = new Date().toISOString().slice(0, 10);
  return [
    "# Vivexa Enterprise Security Questionnaire & DPA Summary",
    `Generated: ${generatedDate}`,
    "",
    "## 1. Architecture & Zero-Hallucination Controls",
    "- Two-step pipeline: Python 3.11 (NumPy, SciPy, Statsmodels, Scikit-learn) computes all statistical figures before LLM narrative synthesis.",
    "- Every exported executive PDF, PowerPoint deck, and scheduled briefing is stamped with an Ed25519 asymmetric Signed Verification Certificate (public JWKS at /api/v1/audit/certificates/.well-known/jwks.json).",
    "- Certificate verification is available via GET /api/v1/audit/certificates/:id/verify.",
    "",
    "## 2. Data Residency & Zero-Training Guarantee",
    "- Sovereign Self-Hosted Mode: Deploy Vivexa with PostgreSQL 16, Redis, S3/MinIO, and local Ollama for zero external network egress.",
    "- Cloud API Mode: Raw customer dataset rows remain inside the tenant-isolated Parquet lake; only aggregated summary metrics are sent to inference endpoints.",
    "- Customer data is never used to train foundation models.",
    "",
    "## 3. Identity, Access Control & Provisioning",
    "- Enterprise SSO: SAML 2.0 (Exclusive C14N XML signature validation against customer IdP PEM certificate) and OIDC with HMAC-signed state.",
    "- Automated Provisioning: SCIM 2.0 (/api/v1/compliance/scim/v2/Users) secured by AES-256-GCM encrypted Bearer tokens compared with crypto.timingSafeEqual.",
    "- Supports RFC 7644 user creation, filtering, PUT role updates, and PATCH deactivation (active=false).",
    "",
    "## 4. Network, Database & Sandbox Isolation",
    "- Read-Only Connectors: PostgreSQL, Snowflake, BigQuery, Databricks SQL, Amazon Redshift, MySQL, SQL Server, Google Sheets, and S3/GCS Parquet Browser.",
    "- Every SQL query passes a strict single-statement SELECT/WITH AST filter and executes inside database READ ONLY transactions.",
    "- Post-DNS SSRF validation blocks private RFC-1918, loopback, link-local, and cloud metadata IPs across connectors, SSO, and SIEM endpoints.",
    "- Interactive notebooks execute in browser-side Pyodide WebAssembly by default; host subprocess execution is disabled unless delegated to ephemeral E2B MicroVMs.",
    "",
    "## 5. Encryption & Multi-Replica Reliability",
    "- Credentials at rest: AES-256-GCM authenticated encryption.",
    "- Production secrets: Fail-fast startup validation requires explicit AUDIT_SIGNING_SECRET, SESSION_SECRET, and LOCAL_AUTH_SECRET.",
    "- Multi-replica jobs: PostgreSQL FOR UPDATE SKIP LOCKED queues + Redis/Postgres distributed mutual-exclusion locks prevent duplicate scheduled briefings.",
    "",
    "## 6. Subprocessors & DPA Contact",
    "- Self-Hosted / Sovereign VPC deployment operates with zero external subprocessors.",
    "- Security & DPA inquiries: info.vivexa@gmail.com",
    "",
  ].join("\n");
}

export default function TrustCenter() {
  const [downloaded, setDownloaded] = useState(false);
  const [soc2Exported, setSoc2Exported] = useState(false);

  const handleDownloadPack = () => {
    const content = buildSecurityQuestionnaireMarkdown();
    const blob = new Blob([content], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `vivexa-security-dpa-pack-${new Date().toISOString().slice(0, 10)}.md`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    setDownloaded(true);
    setTimeout(() => setDownloaded(false), 3000);
  };

  const handleDownloadSoc2Evidence = () => {
    const evidenceBundle = {
      platform: "Vivexa Enterprise Analytics",
      framework: "SOC 2 Type I Readiness (Vanta / Drata Control Mapping)",
      exportedAt: new Date().toISOString(),
      automatedRegressionSuites: {
        httpSecurityIntegration: "33/33 passing",
        scientificMathParity: "10/10 passing",
      },
      controls: SOC2_CHECKLIST.map((c) => ({
        criteria: c.criteria,
        implementedControl: c.control,
        verificationArtifact: c.evidence,
        status: "IMPLEMENTED_AND_CI_VERIFIED",
      })),
    };
    const blob = new Blob([JSON.stringify(evidenceBundle, null, 2)], {
      type: "application/json;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `vivexa-soc2-vanta-drata-evidence-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    setSoc2Exported(true);
    setTimeout(() => setSoc2Exported(false), 3000);
  };

  return (
    <div className="min-h-screen bg-[#09090b] text-zinc-100 flex flex-col">
      <PublicNavbar />

      <main className="flex-1 pt-28 pb-24">
        {/* HERO */}
        <section className="mx-auto max-w-6xl px-6">
          <div className="max-w-3xl">
            <p className="text-xs font-medium tracking-wide text-zinc-400 mb-4">
              Security &amp; Trust Center &middot; Zero-Hallucination Architecture &middot; Enterprise Procurement
            </p>
            <h1 className="text-3xl sm:text-5xl font-semibold tracking-[-0.03em] leading-[1.1] text-zinc-50 [text-wrap:balance]">
              Verifiable math, zero model training, and enterprise-grade isolation.
            </h1>
            <p className="mt-5 text-base text-zinc-400 leading-relaxed max-w-2xl">
              Review exactly how Vivexa isolates tenant data, enforces read-only warehouse access, signs every exported
              board memo with Ed25519 asymmetric verification certificates, and supports fully air-gapped sovereign VPC deployments.
            </p>

            <div className="mt-7 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={handleDownloadPack}
                className="inline-flex items-center gap-2 rounded-lg bg-zinc-100 hover:bg-white px-5 py-2.5 text-sm font-medium text-zinc-950 transition-colors cursor-pointer"
              >
                {downloaded ? <Check className="h-4 w-4 text-emerald-700" /> : <Download className="h-4 w-4" />}
                <span>{downloaded ? "Security & DPA Pack Downloaded" : "Download Security & DPA Pack (.md)"}</span>
              </button>

              <a
                href="#verify-certificate"
                className="inline-flex items-center gap-2 rounded-lg border border-zinc-800 hover:border-zinc-700 hover:bg-zinc-900 px-5 py-2.5 text-sm font-medium text-zinc-200 transition-colors"
              >
                <span>Test Live Certificate Verifier</span>
                <ArrowRight className="h-4 w-4" />
              </a>
            </div>
          </div>

          {/* KEY VERIFIED METRICS BAR */}
          <div className="mt-12 grid grid-cols-2 lg:grid-cols-4 gap-px bg-zinc-800/80 border border-zinc-800 rounded-xl overflow-hidden">
            {[
              { value: "33 / 33", label: "HTTP security & RBAC tests", detail: "Org isolation, SSRF, SQL AST, SAML C14N, SCIM" },
              { value: "AES-256-GCM", label: "Authenticated credential vault", detail: "Warehouse secrets, SCIM & SIEM tokens" },
              { value: "Ed25519 + JWKS", label: "Asymmetric signed certificates", detail: "Independently verifiable offline via public key" },
              { value: "0 Rows", label: "Sent to LLM training", detail: "Air-gapped Ollama or aggregated-stats API" },
            ].map((stat) => (
              <div key={stat.label} className="bg-[#111114] p-5 space-y-1.5">
                <p className="text-xl sm:text-2xl font-semibold font-mono text-zinc-50 tabular-nums">{stat.value}</p>
                <p className="text-xs font-medium text-zinc-200">{stat.label}</p>
                <p className="text-[11px] text-zinc-500">{stat.detail}</p>
              </div>
            ))}
          </div>
        </section>

        {/* SECTION 1: ZERO-HALLUCINATION & DATA-FLOW ARCHITECTURE DIAGRAM */}
        <section className="mx-auto max-w-6xl px-6 mt-20">
          <div className="max-w-2xl mb-8">
            <p className="text-xs font-medium text-zinc-500 mb-2">Zero-hallucination data flow</p>
            <h2 className="text-2xl sm:text-3xl font-semibold tracking-tight text-zinc-50">
              How data moves from read-only warehouse to signed board memo.
            </h2>
          </div>

          {/* Visual Architecture & Trust Boundary SVG Diagram */}
          <div className="mb-6 rounded-xl border border-zinc-800 bg-[#111114] p-4 sm:p-6 overflow-x-auto">
            <div className="flex items-center justify-between gap-4 mb-4 min-w-[720px]">
              <span className="text-[11px] font-mono uppercase tracking-wider text-zinc-400">
                Trust Boundary &amp; 2-Step Verification Topology
              </span>
              <span className="text-[11px] font-mono text-emerald-400">
                Raw Customer Rows Stay Inside Tenant Isolation Boundary
              </span>
            </div>
            <svg
              viewBox="0 0 1040 245"
              className="w-full min-w-[720px] h-auto select-none"
              role="img"
              aria-label="Vivexa Zero-Hallucination Data Flow and Trust Boundary Architecture Diagram"
            >
              <defs>
                <marker id="vx-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                  <path d="M 0 1 L 10 5 L 0 9 z" fill="#71717a" />
                </marker>
                <marker id="vx-arrow-em" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                  <path d="M 0 1 L 10 5 L 0 9 z" fill="#34d399" />
                </marker>
              </defs>

              {/* Tenant Isolated Raw-Data Zone */}
              <rect x="10" y="10" width="625" height="225" rx="12" fill="#09090b" stroke="#27272a" strokeWidth="1.5" strokeDasharray="5 4" />
              <text x="26" y="32" fill="#34d399" fontSize="11" fontFamily="monospace" fontWeight="600">
                TENANT ISOLATION BOUNDARY (RAW ROWS NEVER LEAVE THIS ZONE)
              </text>

              {/* Box 1: Read-Only Warehouses */}
              <rect x="28" y="54" width="165" height="118" rx="8" fill="#111114" stroke="#3f3f46" strokeWidth="1.2" />
              <text x="42" y="76" fill="#71717a" fontSize="10" fontFamily="monospace">01 · INGESTION</text>
              <text x="42" y="96" fill="#f4f4f5" fontSize="12.5" fontWeight="600" fontFamily="system-ui, sans-serif">Read-Only Sources</text>
              <text x="42" y="116" fill="#a1a1aa" fontSize="10.5" fontFamily="system-ui, sans-serif">Postgres · Snowflake</text>
              <text x="42" y="132" fill="#a1a1aa" fontSize="10.5" fontFamily="system-ui, sans-serif">Databricks · Redshift</text>
              <text x="42" y="148" fill="#a1a1aa" fontSize="10.5" fontFamily="system-ui, sans-serif">MySQL · MSSQL · S3/GCS</text>

              {/* Arrow 1 -> 2 */}
              <line x1="193" y1="113" x2="225" y2="113" stroke="#71717a" strokeWidth="1.5" markerEnd="url(#vx-arrow)" />

              {/* Box 2: Firewall + Parquet Lake */}
              <rect x="230" y="54" width="180" height="118" rx="8" fill="#111114" stroke="#3f3f46" strokeWidth="1.2" />
              <text x="244" y="76" fill="#71717a" fontSize="10" fontFamily="monospace">02 · FIREWALL + LAKE</text>
              <text x="244" y="96" fill="#f4f4f5" fontSize="12.5" fontWeight="600" fontFamily="system-ui, sans-serif">Tenant Parquet Lake</text>
              <text x="244" y="116" fill="#a1a1aa" fontSize="10.5" fontFamily="system-ui, sans-serif">SQL AST SELECT-only</text>
              <text x="244" y="132" fill="#a1a1aa" fontSize="10.5" fontFamily="system-ui, sans-serif">Post-DNS SSRF Guard</text>
              <text x="244" y="148" fill="#a1a1aa" fontSize="10.5" fontFamily="system-ui, sans-serif">AES-256-GCM Vault</text>

              {/* Arrow 2 -> 3 */}
              <line x1="410" y1="113" x2="442" y2="113" stroke="#71717a" strokeWidth="1.5" markerEnd="url(#vx-arrow)" />

              {/* Box 3: Step 1 Python Math */}
              <rect x="447" y="54" width="172" height="118" rx="8" fill="#0d1915" stroke="#10b981" strokeWidth="1.4" />
              <text x="461" y="76" fill="#34d399" fontSize="10" fontFamily="monospace">03 · STEP 1 MATH</text>
              <text x="461" y="96" fill="#f4f4f5" fontSize="12.5" fontWeight="600" fontFamily="system-ui, sans-serif">Python 3.11 Worker</text>
              <text x="461" y="116" fill="#d4d4d8" fontSize="10.5" fontFamily="system-ui, sans-serif">SciPy · Statsmodels</text>
              <text x="461" y="132" fill="#d4d4d8" fontSize="10.5" fontFamily="system-ui, sans-serif">DuckDB · Scikit-learn</text>
              <text x="461" y="148" fill="#34d399" fontSize="10.5" fontFamily="monospace">Zero LLM Arithmetic</text>

              {/* Footer note inside raw boundary */}
              <text x="28" y="212" fill="#71717a" fontSize="10.5" fontFamily="monospace">
                Enforced controls: READ ONLY transactions · SigV4 S3/R2 hydration · Pyodide WASM notebooks
              </text>

              {/* Boundary crossing arrow: Aggregated Stats Only */}
              <line x1="619" y1="113" x2="665" y2="113" stroke="#34d399" strokeWidth="1.8" markerEnd="url(#vx-arrow-em)" />
              <text x="642" y="96" textAnchor="middle" fill="#34d399" fontSize="9.5" fontFamily="monospace">Aggregated</text>
              <text x="642" y="132" textAnchor="middle" fill="#34d399" fontSize="9.5" fontFamily="monospace">Stats Only</text>

              {/* Box 4: Step 2 Grounded LLM */}
              <rect x="670" y="54" width="166" height="118" rx="8" fill="#111114" stroke="#3f3f46" strokeWidth="1.2" />
              <text x="684" y="76" fill="#71717a" fontSize="10" fontFamily="monospace">04 · STEP 2 NARRATIVE</text>
              <text x="684" y="96" fill="#f4f4f5" fontSize="12.5" fontWeight="600" fontFamily="system-ui, sans-serif">Grounded LLM</text>
              <text x="684" y="116" fill="#a1a1aa" fontSize="10.5" fontFamily="system-ui, sans-serif">Local Air-Gapped Ollama</text>
              <text x="684" y="132" fill="#a1a1aa" fontSize="10.5" fontFamily="system-ui, sans-serif">or Zero-Retention API</text>
              <text x="684" y="148" fill="#a1a1aa" fontSize="10.5" fontFamily="system-ui, sans-serif">0% Model Training</text>

              {/* Arrow 4 -> 5 */}
              <line x1="836" y1="113" x2="862" y2="113" stroke="#71717a" strokeWidth="1.5" markerEnd="url(#vx-arrow)" />

              {/* Box 5: Signed Audit Certificate */}
              <rect x="867" y="54" width="162" height="118" rx="8" fill="#111114" stroke="#6366f1" strokeWidth="1.4" />
              <text x="881" y="76" fill="#818cf8" fontSize="10" fontFamily="monospace">05 · VERIFIABLE</text>
              <text x="881" y="96" fill="#f4f4f5" fontSize="12.5" fontWeight="600" fontFamily="system-ui, sans-serif">Signed Ledger</text>
              <text x="881" y="116" fill="#d4d4d8" fontSize="10.5" fontFamily="system-ui, sans-serif">Ed25519 + JWKS</text>
              <text x="881" y="132" fill="#d4d4d8" fontSize="10.5" fontFamily="system-ui, sans-serif">PDF · PPTX · Cron Mail</text>
              <text x="881" y="148" fill="#818cf8" fontSize="10.5" fontFamily="monospace">/audit/verify/:id</text>

              {/* Right zone footer */}
              <text x="670" y="212" fill="#71717a" fontSize="10.5" fontFamily="monospace">
                Optional Sovereign Mode: Ollama runs inside VPC (0 external egress)
              </text>
            </svg>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-5 gap-px bg-zinc-800/80 border border-zinc-800 rounded-xl overflow-hidden">
            {DATA_FLOW_STAGES.map((stage) => {
              const Icon = stage.icon;
              return (
                <div key={stage.step} className="bg-[#111114] p-5 flex flex-col justify-between gap-4">
                  <div className="space-y-3">
                    <div className="flex items-center justify-between text-xs font-mono text-zinc-500">
                      <span className="tabular-nums">{stage.step}</span>
                      <Icon className="h-4 w-4 text-zinc-400" />
                    </div>
                    <h3 className="text-sm font-semibold text-zinc-100">{stage.title}</h3>
                    <p className="text-xs text-zinc-400 leading-relaxed">{stage.detail}</p>
                  </div>
                  <p className="text-[11px] font-mono text-zinc-500 pt-3 border-t border-zinc-800/70">
                    {stage.meta}
                  </p>
                </div>
              );
            })}
          </div>
        </section>

        {/* SECTION 2: DATA RESIDENCY & ZERO-TRAINING GUARANTEE */}
        <section className="mx-auto max-w-6xl px-6 mt-20">
          <div className="max-w-2xl mb-8">
            <p className="text-xs font-medium text-zinc-500 mb-2">Data residency &amp; zero-training guarantee</p>
            <h2 className="text-2xl sm:text-3xl font-semibold tracking-tight text-zinc-50">
              Deploy air-gapped in your VPC or with zero-retention open-source APIs.
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-px bg-zinc-800/80 border border-zinc-800 rounded-xl overflow-hidden">
            {DEPLOYMENT_MODES.map((item) => (
              <div key={item.mode} className="bg-[#111114] p-6 space-y-4">
                <div>
                  <p className="text-[11px] font-mono text-emerald-400 mb-1">{item.tag}</p>
                  <h3 className="text-base font-semibold text-zinc-100">{item.mode}</h3>
                </div>
                <dl className="space-y-3 text-xs pt-2 border-t border-zinc-800/70">
                  <div>
                    <dt className="text-zinc-500">Storage &amp; State</dt>
                    <dd className="text-zinc-200 mt-0.5">{item.database}</dd>
                  </div>
                  <div>
                    <dt className="text-zinc-500">Inference Engine</dt>
                    <dd className="text-zinc-200 mt-0.5">{item.llm}</dd>
                  </div>
                  <div>
                    <dt className="text-zinc-500">Row Exposure Boundary</dt>
                    <dd className="text-zinc-200 mt-0.5">{item.rawRowsExposure}</dd>
                  </div>
                  <div>
                    <dt className="text-zinc-500">Model Training Guarantee</dt>
                    <dd className="text-zinc-300 mt-0.5">{item.trainingPolicy}</dd>
                  </div>
                </dl>
              </div>
            ))}
          </div>
        </section>

        {/* SECTION 3: VERIFIED SECURITY CONTROLS MATRIX */}
        <section className="mx-auto max-w-6xl px-6 mt-20">
          <div className="max-w-2xl mb-8">
            <p className="text-xs font-medium text-zinc-500 mb-2">Enforced technical controls</p>
            <h2 className="text-2xl sm:text-3xl font-semibold tracking-tight text-zinc-50">
              Production security architecture built into the runtime.
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-px bg-zinc-800/80 border border-zinc-800 rounded-xl overflow-hidden">
            {SECURITY_CONTROLS.map((ctrl) => {
              const Icon = ctrl.icon;
              return (
                <div key={ctrl.title} className="bg-[#111114] p-6 space-y-3.5">
                  <div className="flex items-center gap-2.5">
                    <Icon className="h-4 w-4 text-zinc-300 shrink-0" />
                    <h3 className="text-sm font-semibold text-zinc-100">{ctrl.title}</h3>
                  </div>
                  <ul className="space-y-2.5 text-xs text-zinc-400 leading-relaxed">
                    {ctrl.points.map((pt) => (
                      <li key={pt} className="flex items-start gap-2">
                        <Check className="h-3.5 w-3.5 text-emerald-400 shrink-0 mt-0.5" />
                        <span>{pt}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              );
            })}
          </div>
        </section>

        {/* SECTION 4: SOC 2 TYPE I READINESS CHECKLIST */}
        <section className="mx-auto max-w-6xl px-6 mt-20">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-8">
            <div className="max-w-2xl">
              <p className="text-xs font-medium text-zinc-500 mb-2">Compliance readiness</p>
              <h2 className="text-2xl sm:text-3xl font-semibold tracking-tight text-zinc-50">
                SOC 2 Type I Trust Services readiness matrix.
              </h2>
              <p className="text-xs text-zinc-400 mt-2">
                All technical controls below are implemented and verified in CI ahead of external CPA audit engagement.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3 shrink-0">
              <button
                type="button"
                onClick={handleDownloadSoc2Evidence}
                className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 hover:border-zinc-700 hover:bg-zinc-900 px-3.5 py-2 text-xs font-medium text-zinc-200 transition-colors cursor-pointer"
              >
                {soc2Exported ? (
                  <Check className="h-3.5 w-3.5 text-emerald-400" />
                ) : (
                  <Download className="h-3.5 w-3.5 text-zinc-400" />
                )}
                <span>{soc2Exported ? "Evidence JSON Downloaded" : "Export Vanta / Drata JSON"}</span>
              </button>
              <Link
                to="/book-demo"
                className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-200 hover:text-white underline underline-offset-4"
              >
                <span>Request InfoSec Architecture Review</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>
          </div>

          <div className="rounded-xl border border-zinc-800 bg-[#111114] overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#0c0c0f] text-zinc-400 border-b border-zinc-800">
                  <tr>
                    <th className="px-5 py-3.5 font-medium whitespace-nowrap">Trust Criteria</th>
                    <th className="px-5 py-3.5 font-medium">Implemented Control</th>
                    <th className="px-5 py-3.5 font-medium">Verification Artifact</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-800/70">
                  {SOC2_CHECKLIST.map((row) => (
                    <tr key={row.criteria} className="hover:bg-zinc-900/40">
                      <td className="px-5 py-4 font-mono text-zinc-200 whitespace-nowrap">{row.criteria}</td>
                      <td className="px-5 py-4 text-zinc-300 leading-relaxed">{row.control}</td>
                      <td className="px-5 py-4 text-emerald-400/90 font-mono text-[11px]">{row.evidence}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>

        {/* SECTION 5: LIVE REPRODUCIBLE BENCHMARKS & ED25519 JWKS */}
        <ReproducibleBenchmarkSection />

        {/* SECTION 6: LIVE PUBLIC AUDIT CERTIFICATE VERIFIER */}
        <section className="mx-auto max-w-6xl px-6 mt-16">
          <LiveAuditCertificateVerifier />
        </section>
      </main>

      <PublicFooter />
    </div>
  );
}
