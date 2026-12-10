import { FREE_OPEN_SOURCE_DEFAULTS, llmRouter } from "./llmRouter";

export type TaskType =
  | "STRUCTURAL_CODE"
  | "SQL_GENERATION"
  | "DATA_FILTERING"
  | "SCHEMA_PARSING"
  | "EXECUTIVE_STORYTELLING"
  | "MULTI_AGENT_SYNTHESIS"
  | "REALTIME_CHAT";

export type ModelTier = "FAST_OPEN_SOURCE_TIER" | "DEEP_OPEN_SOURCE_TIER";

export interface TaskRoutingDecision {
  taskType: TaskType;
  modelTier: ModelTier;
  recommendedModel: string;
  candidateFallbackModels: string[];
  reasoning: string;
  estimatedCostPer1MInputTokensUsd: number;
  costSavingsVsProPct: number;
}

export interface TaskMetricsLog {
  requestId: string;
  taskType: TaskType;
  modelUsed: string;
  promptTokens: number;
  completionTokens: number;
  costUsd: number;
  baselineProCostUsd: number;
  netSavedUsd: number;
  latencyMs: number;
}

/**
 * Open-Source Task-Tiered Model Router
 * Routes lightweight SQL/code tasks to fast open-source models (e.g. Llama 3.1 8B / Qwen 2.5 7B)
 * and deep executive synthesis to 70B/72B open-source models (e.g. Llama 3.3 70B / Qwen 2.5 72B)
 * across strictly free API tiers or local Ollama ($0.00 paid spend).
 */
export class TaskTieredModelRouterService {
  private static taskLogs: TaskMetricsLog[] = [];

  public static classifyAndRoute(
    prompt: string,
    preferredTaskType?: TaskType
  ): TaskRoutingDecision {
    const pLower = prompt.toLowerCase();
    let taskType: TaskType = "REALTIME_CHAT";

    if (preferredTaskType) {
      taskType = preferredTaskType;
    } else if (/\b(select|insert|update|delete|join|group by|order by|sql|query|postgres|sqlite)\b/i.test(pLower)) {
      taskType = "SQL_GENERATION";
    } else if (/\b(python|script|pandas|numpy|code|scikit|import|def|function|model\.fit)\b/i.test(pLower)) {
      taskType = "STRUCTURAL_CODE";
    } else if (/\b(filter|clean|null|impute|deduplicate|iqr|outlier|sanitize|json|parse|schema)\b/i.test(pLower)) {
      taskType = "DATA_FILTERING";
    } else if (/\b(c-suite|board|executive|ceo|cfo|report|briefing|storytelling|strategic|roadmap)\b/i.test(pLower)) {
      taskType = "EXECUTIVE_STORYTELLING";
    } else if (/\b(multi-agent|committee|consensus|dissent|architect|statistician)\b/i.test(pLower)) {
      taskType = "MULTI_AGENT_SYNTHESIS";
    }

    const activeProvider = llmRouter.resolveActiveProvider("AUTO");
    const defaults = FREE_OPEN_SOURCE_DEFAULTS[activeProvider];

    if (taskType === "EXECUTIVE_STORYTELLING" || taskType === "MULTI_AGENT_SYNTHESIS") {
      return {
        taskType,
        modelTier: "DEEP_OPEN_SOURCE_TIER",
        recommendedModel: defaults.deep,
        candidateFallbackModels: [defaults.deep, defaults.fast],
        reasoning: `Routed '${taskType}' to free open-source reasoning model '${defaults.deep}' on ${activeProvider} ($0.00 cost).`,
        estimatedCostPer1MInputTokensUsd: 0.0,
        costSavingsVsProPct: 100.0,
      };
    }

    return {
      taskType,
      modelTier: "FAST_OPEN_SOURCE_TIER",
      recommendedModel: defaults.fast,
      candidateFallbackModels: [defaults.fast, defaults.deep],
      reasoning: `Routed '${taskType}' to low-latency open-source model '${defaults.fast}' on ${activeProvider} ($0.00 cost).`,
      estimatedCostPer1MInputTokensUsd: 0.0,
      costSavingsVsProPct: 100.0,
    };
  }

  public static logTaskMetrics(
    requestId: string,
    taskType: TaskType,
    modelUsed: string,
    promptTokens: number,
    completionTokens: number,
    latencyMs: number
  ): TaskMetricsLog {
    const logItem: TaskMetricsLog = {
      requestId,
      taskType,
      modelUsed,
      promptTokens,
      completionTokens,
      costUsd: 0,
      baselineProCostUsd: 0,
      netSavedUsd: 0,
      latencyMs,
    };

    this.taskLogs.push(logItem);
    if (this.taskLogs.length > 500) this.taskLogs.shift();
    return logItem;
  }

  public static getAggregateSavingsSummary() {
    const totalRequests = this.taskLogs.length;
    let totalPromptTokens = 0;
    let totalCompletionTokens = 0;

    for (const log of this.taskLogs) {
      totalPromptTokens += log.promptTokens;
      totalCompletionTokens += log.completionTokens;
    }

    return {
      totalRequestsTracked: totalRequests,
      totalPromptTokens,
      totalCompletionTokens,
      actualSpendUsd: 0,
      baselineProSpendUsd: 0,
      netSavedUsd: 0,
      overallSavingsPct: 100,
    };
  }
}
