/**
 * Vivexa Decoupled Service Architecture Registry
 * Defines clean boundary contracts, isolation semantics, and decoupled execution topologies
 * for academic rigor, fault isolation, and modular scaling.
 */

export interface ServiceContract {
  id: string;
  name: string;
  domain: 'INGESTION' | 'DETERMINISTIC_COMPUTE' | 'LLM_ORCHESTRATION' | 'VULNERABILITY_AUDIT' | 'GUARDRAILS';
  isolationLevel: 'PROCESS_ISOLATED' | 'SANDBOXED_WORKER' | 'STATELESS_GATEWAY' | 'CONTAINERIZED';
  inputContract: string;
  outputContract: string;
  failureFallbackPolicy: string;
  status: 'HEALTHY' | 'DEGRADED' | 'STANDBY';
  averageLatencyMs: number;
}

export class ServiceRegistry {
  private static services: ServiceContract[] = [
    {
      id: 'svc-data-ingestion',
      name: 'Dataset Ingestion & Schema Profiling Service',
      domain: 'INGESTION',
      isolationLevel: 'STATELESS_GATEWAY',
      inputContract: 'Multipart / Raw CSV/Parquet buffer, max 50MB',
      outputContract: 'DatasetProfile (columns, types, missingness, domain ranges)',
      failureFallbackPolicy: 'Graceful schema degradation with warning flags',
      status: 'HEALTHY',
      averageLatencyMs: 18.4
    },
    {
      id: 'svc-deterministic-compute',
      name: 'Deterministic Python & NumPy Compute Engine',
      domain: 'DETERMINISTIC_COMPUTE',
      isolationLevel: 'SANDBOXED_WORKER',
      inputContract: 'Strict AST JSON with numerical array vectors',
      outputContract: 'Exact floating-point statistical metrics, p-values, CI bounds',
      failureFallbackPolicy: 'Local in-process Welford & Quantile solver fallback',
      status: 'HEALTHY',
      averageLatencyMs: 4.8
    },
    {
      id: 'svc-llm-orchestrator',
      name: 'Multi-Model LLM Gateway & Token Router',
      domain: 'LLM_ORCHESTRATION',
      isolationLevel: 'STATELESS_GATEWAY',
      inputContract: 'Structured prompt with grounded schema context',
      outputContract: 'Validated JSON completion with confidence rating',
      failureFallbackPolicy: 'Tiered model downgrade (Pro -> Flash -> Local Critic)',
      status: 'HEALTHY',
      averageLatencyMs: 342.1
    },
    {
      id: 'svc-vulnerability-audit',
      name: 'Multi-LLM Vulnerability & Red-Teaming Engine',
      domain: 'VULNERABILITY_AUDIT',
      isolationLevel: 'PROCESS_ISOLATED',
      inputContract: 'Hypothesis + dataset distribution bounds',
      outputContract: 'MultiModelVulnerabilityReport with cross-model consensus score',
      failureFallbackPolicy: 'Rule-based deterministic flaw detection',
      status: 'HEALTHY',
      averageLatencyMs: 410.5
    },
    {
      id: 'svc-guardrails-verifier',
      name: 'Statistical Guardrails & Sanity Verifier',
      domain: 'GUARDRAILS',
      isolationLevel: 'SANDBOXED_WORKER',
      inputContract: 'Output text + ground truth column profiles',
      outputContract: 'MultiPassValidationReport (NaN, sign violations, hallucinated columns)',
      failureFallbackPolicy: 'Fail-closed rejection of ungrounded responses',
      status: 'HEALTHY',
      averageLatencyMs: 3.2
    }
  ];

  public static getServicesTopology() {
    return {
      architectureStyle: 'Decoupled Hexagonal / Service-Oriented (SoA)',
      interServiceCommunication: 'Typed RPC & REST Boundary Contracts',
      faultTolerance: 'Graceful degradation with zero cross-service state leakage',
      services: this.services,
      totalServices: this.services.length,
      systemHealth: 'OPTIMAL'
    };
  }
}
