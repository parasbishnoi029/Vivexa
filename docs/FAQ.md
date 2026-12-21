# Vivexa FAQ

**Q: Does Vivexa use LLMs to calculate my numbers?**
A: No. All aggregations, correlations, p-values, ANOVA, regressions, and forecasts are computed deterministically by Python 3.11 (`server/services/scientific_worker.py`). The LLM writes executive prose from those pre-computed metrics, and Vivexa's drift verification programmatically rejects or quarantines prose that contradicts the Python ledger.

**Q: Which AI models does Vivexa support?**
A: Vivexa routes across free open-source providers (**Groq**, **OpenRouter `:free`**, **Hugging Face**), self-hosted local **Ollama**, and opt-in **BYO Enterprise** OpenAI-compatible gateways (Azure OpenAI, AWS Bedrock gateways, Vertex AI, LiteLLM, or vLLM) under your organization's own compliance agreements.

**Q: How is SQL connectivity kept safe?**
A: External queries pass through an AST parser (`node-sql-parser`) allowing only read-only `SELECT`/`WITH` statements across supported dialects, combined with post-DNS SSRF blocking and AES-256-GCM encryption for saved credentials.

**Q: What compliance certifications does Vivexa currently hold?**
A: **None.** Vivexa does not currently hold SOC 2, ISO 27001, HIPAA/BAA, or PCI DSS certifications and has not yet completed an external third-party penetration test. See `/trust` inside the app for plain-truth disclosures.

**Q: What are Ed25519 Signed Report Receipts?**
A: They are cryptographic SHA-256 + Ed25519 signatures generated on exported analysis summaries so anyone can verify (via `/api/v1/audit/certificates/.well-known/jwks.json`) that a report was not altered after export. They verify integrity, not regulatory accreditation.

**Q: Does Vivexa send raw customer rows to cloud LLMs?**
A: By default, any preview rows sent to an LLM are scanned and masked by `server/utils/piiRedactor.ts`. For strict zero-row privacy, set `LLM_ALLOW_SAMPLE_ROWS=false` so only aggregated Python metrics leave the server—or run 100% locally via `OLLAMA_HOST`.
