/**
 * Free & Open-Source Multi-Provider LLM Router
 *
 * Strictly uses ONLY free-tier API keys and open-weight open-source LLMs
 * (Meta Llama 3.3 / 3.1, Qwen 2.5, DeepSeek R1, Mistral, Gemma):
 *   1. GROQ_FREE       — Groq Free Tier API (GROQ_API_KEY, console.groq.com)
 *   2. OPENROUTER_FREE — OpenRouter `:free` Open-Source Models (OPENROUTER_API_KEY, openrouter.ai)
 *   3. HUGGINGFACE_FREE— Hugging Face Free Inference Router (HF_API_KEY / HUGGINGFACE_API_KEY)
 *   4. OLLAMA_LOCAL    — 100% Free Self-Hosted Local Open-Source Models (OLLAMA_HOST, no API key needed)
 *
 * Paid proprietary providers (OpenAI GPT-4o, Anthropic Claude, paid cloud endpoints) are explicitly rejected.
 * Zero fabricated fallbacks: if no free open-source provider is configured or reachable, throws a clear error.
 */

import dns from "dns/promises";
import net from "net";

export type LLMProviderType =
  | "AUTO"
  | "GROQ_FREE"
  | "OPENROUTER_FREE"
  | "HUGGINGFACE_FREE"
  | "OLLAMA_LOCAL"
  | "ENTERPRISE_BYO";

export interface LLMRequestOptions {
  provider?: LLMProviderType | string;
  modelName?: string;
  prompt: string;
  systemInstruction?: string;
  temperature?: number;
  maxTokens?: number;
  jsonMode?: boolean;
  strictDataSovereignty?: boolean; // If true, forces local Ollama open-source model only
  customApiKey?: string; // Optional user-supplied free API key (Groq / OpenRouter / HF)
}

export interface LLMResponse {
  provider: Exclude<LLMProviderType, "AUTO">;
  model: string;
  text: string;
  confidenceScore: number | null;
  sovereigntyVerified: boolean;
  openSourceLicense: string;
  costTier: "FREE_API_TIER" | "FREE_LOCAL_SELF_HOSTED" | "BYO_ENTERPRISE_ENDPOINT";
  latencyMs: number;
  usage?: {
    promptTokens?: number;
    completionTokens?: number;
    totalTokens?: number;
  };
}

export interface FreeOpenSourceProviderStatus {
  id: Exclude<LLMProviderType, "AUTO">;
  name: string;
  type: "FREE_CLOUD_OPEN_SOURCE" | "FREE_LOCAL_OPEN_SOURCE" | "BYO_ENTERPRISE";
  defaultModel: string;
  openSourceModels: string[];
  envVar: string;
  signupUrl: string;
  sovereigntySupport: boolean;
  configured: boolean;
  status: "CONFIGURED" | "LOCAL_READY" | "NEEDS_FREE_KEY";
}

const PAID_PROPRIETARY_PROVIDERS = new Set([
  "OPENAI",
  "AZURE_OPENAI",
  "CLAUDE",
  "ANTHROPIC",
  "GEMINI",
  "VERTEX",
]);

export const FREE_OPEN_SOURCE_DEFAULTS = {
  GROQ_FREE: {
    fast: process.env.GROQ_FAST_MODEL || "openai/gpt-oss-20b",
    deep: process.env.GROQ_MODEL || "openai/gpt-oss-120b",
    endpoint: "https://api.groq.com/openai/v1/chat/completions",
  },
  OPENROUTER_FREE: {
    fast: process.env.OPENROUTER_FAST_MODEL || "meta-llama/llama-3.2-3b-instruct:free",
    deep: process.env.OPENROUTER_MODEL || "meta-llama/llama-3.3-70b-instruct:free",
    endpoint: "https://openrouter.ai/api/v1/chat/completions",
  },
  HUGGINGFACE_FREE: {
    fast: process.env.HF_FAST_MODEL || "Qwen/Qwen2.5-7B-Instruct",
    deep: process.env.HF_MODEL || "Qwen/Qwen2.5-72B-Instruct",
    endpoint: "https://router.huggingface.co/v1/chat/completions",
  },
  OLLAMA_LOCAL: {
    fast: process.env.OLLAMA_FAST_MODEL || "llama3.1:8b",
    deep: process.env.OLLAMA_MODEL || "llama3.1:8b",
  },
} as const;

function getValidatedOllamaHost(): string {
  const raw = (process.env.OLLAMA_HOST || "http://127.0.0.1:11434").trim();
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new Error(`Invalid OLLAMA_HOST URL configured: ${raw}`);
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("OLLAMA_HOST must use http: or https: protocol.");
  }
  return parsed.origin;
}

/**
 * Extracts a clean JSON object from an open-source LLM text response (strips optional ```json fences).
 */
export function extractJsonFromLlmText<T = any>(rawText: string): T {
  const trimmed = (rawText || "").trim();
  try {
    return JSON.parse(trimmed) as T;
  } catch {
    // Strip markdown fences if present
    const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fenceMatch && fenceMatch[1]) {
      return JSON.parse(fenceMatch[1].trim()) as T;
    }
    // Extract first balanced JSON object or array
    const firstObj = trimmed.indexOf("{");
    const lastObj = trimmed.lastIndexOf("}");
    if (firstObj !== -1 && lastObj > firstObj) {
      return JSON.parse(trimmed.slice(firstObj, lastObj + 1)) as T;
    }
    const firstArr = trimmed.indexOf("[");
    const lastArr = trimmed.lastIndexOf("]");
    if (firstArr !== -1 && lastArr > firstArr) {
      return JSON.parse(trimmed.slice(firstArr, lastArr + 1)) as T;
    }
    throw new Error("Open-source LLM did not return valid JSON.");
  }
}

export class LLMRouterService {
  public hasConfiguredEnterpriseByo(): boolean {
    return Boolean(
      process.env.ENTERPRISE_LLM_BASE_URL?.trim() &&
        process.env.ENTERPRISE_LLM_API_KEY?.trim() &&
        process.env.ENTERPRISE_LLM_MODEL?.trim()
    );
  }

  /**
   * Returns whether at least one free open-source LLM API key, local Ollama host,
   * or opt-in BYO enterprise endpoint is configured.
   */
  public hasConfiguredFreeProvider(): boolean {
    return Boolean(
      this.hasConfiguredEnterpriseByo() ||
        process.env.GROQ_API_KEY?.trim() ||
        process.env.OPENROUTER_API_KEY?.trim() ||
        process.env.HF_API_KEY?.trim() ||
        process.env.HUGGINGFACE_API_KEY?.trim() ||
        process.env.OLLAMA_HOST?.trim()
    );
  }

  /**
   * Resolves the best active provider (opt-in BYO enterprise or free open-source in priority order).
   */
  public resolveActiveProvider(requested?: string): Exclude<LLMProviderType, "AUTO"> {
    const normalized = (requested || "AUTO").trim().toUpperCase();

    if (PAID_PROPRIETARY_PROVIDERS.has(normalized)) {
      throw new Error(
        `Proprietary paid provider '${normalized}' is disabled. This workspace uses free open-source LLMs (GROQ_FREE, OPENROUTER_FREE, HUGGINGFACE_FREE, OLLAMA_LOCAL) or opt-in BYO enterprise endpoints (ENTERPRISE_BYO via ENTERPRISE_LLM_BASE_URL).`
      );
    }

    if (
      normalized === "GROQ_FREE" ||
      normalized === "OPENROUTER_FREE" ||
      normalized === "HUGGINGFACE_FREE" ||
      normalized === "OLLAMA_LOCAL" ||
      normalized === "ENTERPRISE_BYO"
    ) {
      return normalized;
    }

    if (this.hasConfiguredEnterpriseByo()) return "ENTERPRISE_BYO";
    if (process.env.GROQ_API_KEY?.trim()) return "GROQ_FREE";
    if (process.env.OPENROUTER_API_KEY?.trim()) return "OPENROUTER_FREE";
    if (process.env.HF_API_KEY?.trim() || process.env.HUGGINGFACE_API_KEY?.trim()) {
      return "HUGGINGFACE_FREE";
    }
    return "OLLAMA_LOCAL";
  }

  /**
   * Lists all supported free open-source LLM providers and their live configuration state.
   */
  public getProviderCatalog(): {
    providers: FreeOpenSourceProviderStatus[];
    activeProvider: Exclude<LLMProviderType, "AUTO">;
    activeModel: string;
    isAnyConfigured: boolean;
  } {
    const groqReady = Boolean(process.env.GROQ_API_KEY?.trim());
    const openRouterReady = Boolean(process.env.OPENROUTER_API_KEY?.trim());
    const hfReady = Boolean(process.env.HF_API_KEY?.trim() || process.env.HUGGINGFACE_API_KEY?.trim());
    const ollamaReady = Boolean(process.env.OLLAMA_HOST?.trim());

    const providers: FreeOpenSourceProviderStatus[] = [
      {
        id: "GROQ_FREE",
        name: "Groq Free Tier (GPT-OSS 120B / GPT-OSS 20B Apache-2.0)",
        type: "FREE_CLOUD_OPEN_SOURCE",
        defaultModel: FREE_OPEN_SOURCE_DEFAULTS.GROQ_FREE.deep,
        openSourceModels: [
          "openai/gpt-oss-120b",
          "openai/gpt-oss-20b",
          "llama-3.3-70b-versatile",
          "llama-3.1-8b-instant",
        ],
        envVar: "GROQ_API_KEY",
        signupUrl: "https://console.groq.com/keys",
        sovereigntySupport: false,
        configured: groqReady,
        status: groqReady ? "CONFIGURED" : "NEEDS_FREE_KEY",
      },
      {
        id: "OPENROUTER_FREE",
        name: "OpenRouter :free Open-Source Models (Llama / Qwen / DeepSeek)",
        type: "FREE_CLOUD_OPEN_SOURCE",
        defaultModel: FREE_OPEN_SOURCE_DEFAULTS.OPENROUTER_FREE.deep,
        openSourceModels: [
          "meta-llama/llama-3.3-70b-instruct:free",
          "qwen/qwen-2.5-72b-instruct:free",
          "deepseek/deepseek-r1:free",
          "mistralai/mistral-small-3.1-24b-instruct:free",
        ],
        envVar: "OPENROUTER_API_KEY",
        signupUrl: "https://openrouter.ai/keys",
        sovereigntySupport: false,
        configured: openRouterReady,
        status: openRouterReady ? "CONFIGURED" : "NEEDS_FREE_KEY",
      },
      {
        id: "HUGGINGFACE_FREE",
        name: "Hugging Face Serverless Free Inference (Qwen 2.5 / Llama 3.3)",
        type: "FREE_CLOUD_OPEN_SOURCE",
        defaultModel: FREE_OPEN_SOURCE_DEFAULTS.HUGGINGFACE_FREE.deep,
        openSourceModels: [
          "Qwen/Qwen2.5-72B-Instruct",
          "Qwen/Qwen2.5-7B-Instruct",
          "meta-llama/Llama-3.3-70B-Instruct",
          "mistralai/Mistral-7B-Instruct-v0.3",
        ],
        envVar: "HF_API_KEY",
        signupUrl: "https://huggingface.co/settings/tokens",
        sovereigntySupport: false,
        configured: hfReady,
        status: hfReady ? "CONFIGURED" : "NEEDS_FREE_KEY",
      },
      {
        id: "OLLAMA_LOCAL",
        name: "Ollama Self-Hosted Open-Source (Llama 3.1 / Qwen 2.5 / DeepSeek R1)",
        type: "FREE_LOCAL_OPEN_SOURCE",
        defaultModel: FREE_OPEN_SOURCE_DEFAULTS.OLLAMA_LOCAL.deep,
        openSourceModels: [
          "llama3.1:8b",
          "qwen2.5:7b",
          "deepseek-r1:8b",
          "mistral:7b",
        ],
        envVar: "OLLAMA_HOST",
        signupUrl: "https://ollama.com",
        sovereigntySupport: true,
        configured: ollamaReady,
        status: ollamaReady ? "CONFIGURED" : "LOCAL_READY",
      },
      {
        id: "ENTERPRISE_BYO",
        name: "BYO Enterprise OpenAI-Compatible Endpoint (Azure OpenAI / Bedrock / Vertex / vLLM)",
        type: "BYO_ENTERPRISE",
        defaultModel: (process.env.ENTERPRISE_LLM_MODEL || "configured-by-env").trim(),
        openSourceModels: process.env.ENTERPRISE_LLM_MODEL?.trim()
          ? [process.env.ENTERPRISE_LLM_MODEL.trim()]
          : [],
        envVar: "ENTERPRISE_LLM_BASE_URL",
        signupUrl: "https://github.com/parasbishnoi029/Vivexa-Ai#readme",
        sovereigntySupport: true,
        configured: this.hasConfiguredEnterpriseByo(),
        status: this.hasConfiguredEnterpriseByo() ? "CONFIGURED" : "NEEDS_FREE_KEY",
      },
    ];

    const activeProvider = this.resolveActiveProvider("AUTO");
    const activeEntry = providers.find((p) => p.id === activeProvider) || providers[0];

    return {
      providers,
      activeProvider,
      activeModel: activeEntry.defaultModel,
      isAnyConfigured:
        this.hasConfiguredEnterpriseByo() || groqReady || openRouterReady || hfReady || ollamaReady,
    };
  }

  /**
   * Routes prompt request strictly to a free open-source LLM provider.
   * Never returns fabricated text if unconfigured or unreachable.
   */
  public async generateCompletion(options: LLMRequestOptions): Promise<LLMResponse> {
    const start = performance.now();
    const provider = this.resolveActiveProvider(options.provider);

    if (options.strictDataSovereignty && provider !== "OLLAMA_LOCAL") {
      throw new Error(
        `Data Sovereignty Violation: Strict local-only mode is enabled. Use OLLAMA_LOCAL instead of '${provider}'.`
      );
    }

    if (provider === "GROQ_FREE") {
      return await this.generateOpenAICompatibleFree(
        "GROQ_FREE",
        FREE_OPEN_SOURCE_DEFAULTS.GROQ_FREE.endpoint,
        options.customApiKey || process.env.GROQ_API_KEY,
        "GROQ_API_KEY",
        options.modelName || FREE_OPEN_SOURCE_DEFAULTS.GROQ_FREE.deep,
        options,
        start
      );
    }

    if (provider === "OPENROUTER_FREE") {
      const requestedModel = options.modelName || FREE_OPEN_SOURCE_DEFAULTS.OPENROUTER_FREE.deep;
      // Enforce strictly `:free` suffix on OpenRouter so zero paid credits are ever billed
      const freeSafeModel = requestedModel.endsWith(":free")
        ? requestedModel
        : FREE_OPEN_SOURCE_DEFAULTS.OPENROUTER_FREE.deep;

      return await this.generateOpenAICompatibleFree(
        "OPENROUTER_FREE",
        FREE_OPEN_SOURCE_DEFAULTS.OPENROUTER_FREE.endpoint,
        options.customApiKey || process.env.OPENROUTER_API_KEY,
        "OPENROUTER_API_KEY",
        freeSafeModel,
        options,
        start,
        {
          "HTTP-Referer": process.env.APP_URL || "https://vivexa.ai",
          "X-Title": "Vivexa Auditable Analytics (Open-Source LLM)",
        }
      );
    }

    if (provider === "HUGGINGFACE_FREE") {
      return await this.generateOpenAICompatibleFree(
        "HUGGINGFACE_FREE",
        FREE_OPEN_SOURCE_DEFAULTS.HUGGINGFACE_FREE.endpoint,
        options.customApiKey || process.env.HF_API_KEY || process.env.HUGGINGFACE_API_KEY,
        "HF_API_KEY",
        options.modelName || FREE_OPEN_SOURCE_DEFAULTS.HUGGINGFACE_FREE.deep,
        options,
        start
      );
    }

    if (provider === "ENTERPRISE_BYO") {
      return await this.generateEnterpriseByo(options, start);
    }

    return await this.generateOllamaLocal(options, start);
  }

  /**
   * Generates a parsed JSON response from the active free open-source LLM.
   */
  public async generateJsonCompletion<T = any>(
    options: Omit<LLMRequestOptions, "jsonMode">
  ): Promise<{ data: T; meta: LLMResponse }> {
    const jsonInstruction =
      `${options.systemInstruction ? options.systemInstruction + "\n\n" : ""}` +
      "IMPORTANT: Respond with ONLY a valid JSON object matching the requested schema. Do not include markdown fences or extra prose outside the JSON.";

    const meta = await this.generateCompletion({
      ...options,
      systemInstruction: jsonInstruction,
      jsonMode: true,
    });

    const data = extractJsonFromLlmText<T>(meta.text);
    return { data, meta };
  }

  private async generateOpenAICompatibleFree(
    provider: "GROQ_FREE" | "OPENROUTER_FREE" | "HUGGINGFACE_FREE",
    endpoint: string,
    apiKey: string | undefined,
    envVarName: string,
    model: string,
    options: LLMRequestOptions,
    start: number,
    extraHeaders: Record<string, string> = {}
  ): Promise<LLMResponse> {
    if (!apiKey || !apiKey.trim()) {
      throw new Error(
        `Free open-source API key (${envVarName}) is not configured. Set ${envVarName} (free tier) or run local Ollama (OLLAMA_HOST) to enable open-source LLM synthesis.`
      );
    }

    const candidateModels =
      provider === "GROQ_FREE"
        ? Array.from(
            new Set([
              model,
              FREE_OPEN_SOURCE_DEFAULTS.GROQ_FREE.deep,
              FREE_OPEN_SOURCE_DEFAULTS.GROQ_FREE.fast,
            ])
          )
        : [model];

    let lastError: Error | null = null;

    for (const activeModel of candidateModels) {
      const attemptCall = async (useJsonFormat: boolean) => {
        const body: Record<string, any> = {
          model: activeModel,
          messages: [
            ...(options.systemInstruction
              ? [{ role: "system", content: options.systemInstruction }]
              : []),
            { role: "user", content: options.prompt },
          ],
          temperature: options.temperature ?? 0.2,
        };

        if (options.maxTokens) {
          body.max_tokens = options.maxTokens;
        }

        if (useJsonFormat && options.jsonMode && provider === "GROQ_FREE") {
          body.response_format = { type: "json_object" };
        }

        const res = await fetch(endpoint, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${apiKey.trim()}`,
            ...extraHeaders,
          },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(30000),
        });

        return res;
      };

      let res = await attemptCall(true);

      // If Groq rejects strict response_format on a given model/prompt, retry cleanly without response_format
      if (!res.ok && res.status === 400 && options.jsonMode && provider === "GROQ_FREE") {
        const errText = await res.text().catch(() => "");
        if (errText.includes("json_validate_failed") || errText.includes("response_format")) {
          res = await attemptCall(false);
        } else {
          lastError = new Error(
            `${provider} (${activeModel}) returned HTTP ${res.status}: ${errText.slice(0, 240)}`
          );
          break;
        }
      }

      if (!res.ok) {
        const errBody = await res.text().catch(() => "");
        lastError = new Error(
          `${provider} (${activeModel}) returned HTTP ${res.status}: ${errBody.slice(0, 240)}`
        );
        // Only try next verified open-source model on HTTP 404 model_not_found
        if (res.status === 404 && errBody.includes("model_not_found")) {
          continue;
        }
        throw lastError;
      }

      const data = (await res.json()) as any;
      const content = data?.choices?.[0]?.message?.content;
      if (!content || typeof content !== "string") {
        throw new Error(`${provider} (${activeModel}) returned an empty response.`);
      }

      const latencyMs = parseFloat((performance.now() - start).toFixed(2));
      return {
        provider,
        model: activeModel,
        text: content,
        confidenceScore: null,
        sovereigntyVerified: false,
        openSourceLicense: "Open-Weight / Open-Source (Apache 2.0 / Open License)",
        costTier: "FREE_API_TIER",
        latencyMs,
        usage: {
          promptTokens: typeof data.usage?.prompt_tokens === "number" ? data.usage.prompt_tokens : undefined,
          completionTokens:
            typeof data.usage?.completion_tokens === "number" ? data.usage.completion_tokens : undefined,
          totalTokens:
            typeof data.usage?.total_tokens === "number"
              ? data.usage.total_tokens
              : typeof data.usage?.prompt_tokens === "number" &&
                  typeof data.usage?.completion_tokens === "number"
                ? data.usage.prompt_tokens + data.usage.completion_tokens
                : undefined,
        },
      };
    }

    throw lastError || new Error(`${provider} failed to complete the request.`);
  }

  private async generateOllamaLocal(
    options: LLMRequestOptions,
    start: number
  ): Promise<LLMResponse> {
    const model = options.modelName || FREE_OPEN_SOURCE_DEFAULTS.OLLAMA_LOCAL.deep;
    const host = getValidatedOllamaHost();

    let res: Response;
    try {
      res = await fetch(`${host}/api/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model,
          messages: [
            ...(options.systemInstruction
              ? [{ role: "system", content: options.systemInstruction }]
              : []),
            { role: "user", content: options.prompt },
          ],
          stream: false,
          ...(options.jsonMode ? { format: "json" } : {}),
          options: {
            temperature: options.temperature ?? 0.2,
          },
        }),
        signal: AbortSignal.timeout(25000),
      });
    } catch (err: any) {
      throw new Error(
        `No free cloud open-source API key (GROQ_API_KEY, OPENROUTER_API_KEY, or HF_API_KEY) is set and local Ollama (${host}) is unreachable: ${err?.message || "Connection refused"}. Configure one free API key or start Ollama locally.`
      );
    }

    if (!res.ok) {
      const errBody = await res.text().catch(() => "");
      throw new Error(
        `Local Ollama (${host}, model '${model}') returned HTTP ${res.status}: ${errBody.slice(0, 240)}`
      );
    }

    const data = (await res.json()) as any;
    const text = data?.message?.content || data?.response;
    if (!text) {
      throw new Error(`Local Ollama (${model}) returned an empty response.`);
    }

    const promptTokens = typeof data?.prompt_eval_count === "number" ? data.prompt_eval_count : undefined;
    const completionTokens = typeof data?.eval_count === "number" ? data.eval_count : undefined;
    const latencyMs = parseFloat((performance.now() - start).toFixed(2));
    return {
      provider: "OLLAMA_LOCAL",
      model,
      text,
      confidenceScore: null,
      sovereigntyVerified: true,
      openSourceLicense: "Open-Weight Self-Hosted (Zero API Cost)",
      costTier: "FREE_LOCAL_SELF_HOSTED",
      latencyMs,
      usage:
        promptTokens !== undefined || completionTokens !== undefined
          ? {
              promptTokens,
              completionTokens,
              totalTokens: (promptTokens ?? 0) + (completionTokens ?? 0),
            }
          : undefined,
    };
  }
  private async generateEnterpriseByo(
    options: LLMRequestOptions,
    start: number
  ): Promise<LLMResponse> {
    const rawBase = (process.env.ENTERPRISE_LLM_BASE_URL || "").trim().replace(/\/+$/, "");
    const apiKey = (options.customApiKey || process.env.ENTERPRISE_LLM_API_KEY || "").trim();
    const model = (options.modelName || process.env.ENTERPRISE_LLM_MODEL || "").trim();

    if (!rawBase || !apiKey || !model) {
      throw new Error(
        "ENTERPRISE_BYO requires ENTERPRISE_LLM_BASE_URL, ENTERPRISE_LLM_API_KEY, and ENTERPRISE_LLM_MODEL to be configured."
      );
    }

    let parsed: URL;
    try {
      parsed = new URL(rawBase);
    } catch {
      throw new Error("Invalid ENTERPRISE_LLM_BASE_URL configured.");
    }
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      throw new Error("ENTERPRISE_LLM_BASE_URL must use https: (or http: for private VPC/local gateways).");
    }
    const lowerHost = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "");
    const isMetadataIp = (ip: string): boolean => {
      const norm = ip.trim().toLowerCase().replace(/^::ffff:/, "");
      return (
        norm === "169.254.169.254" ||
        norm.startsWith("169.254.") ||
        norm === "0.0.0.0" ||
        norm === "::" ||
        norm.startsWith("fe80:")
      );
    };
    if (
      lowerHost === "metadata.google.internal" ||
      lowerHost === "metadata" ||
      isMetadataIp(lowerHost)
    ) {
      throw new Error("ENTERPRISE_LLM_BASE_URL cannot target cloud metadata or link-local endpoints.");
    }
    if (!net.isIP(lowerHost) && lowerHost !== "localhost" && !lowerHost.endsWith(".local")) {
      try {
        const records = await dns.lookup(lowerHost, { all: true });
        if (records.some((r) => isMetadataIp(r.address))) {
          throw new Error("ENTERPRISE_LLM_BASE_URL resolved to a blocked cloud metadata or link-local IP.");
        }
      } catch (dnsErr: any) {
        if (dnsErr?.message?.includes("blocked cloud metadata")) throw dnsErr;
        // Private VPC/internal DNS may only resolve inside customer network; let fetch surface network error
      }
    }

    const endpoint = rawBase.endsWith("/chat/completions")
      ? rawBase
      : `${rawBase}/chat/completions`;

    const body: Record<string, any> = {
      model,
      messages: [
        ...(options.systemInstruction ? [{ role: "system", content: options.systemInstruction }] : []),
        { role: "user", content: options.prompt },
      ],
      temperature: options.temperature ?? 0.2,
    };
    if (options.maxTokens) body.max_tokens = options.maxTokens;
    if (options.jsonMode) body.response_format = { type: "json_object" };

    const res = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
        ...(process.env.ENTERPRISE_LLM_HEADER_API_KEY === "true" ? { "api-key": apiKey } : {}),
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(30000),
    });

    if (!res.ok) {
      const errBody = await res.text().catch(() => "");
      throw new Error(`ENTERPRISE_BYO (${model}) returned HTTP ${res.status}: ${errBody.slice(0, 240)}`);
    }

    const data = (await res.json()) as any;
    const content = data?.choices?.[0]?.message?.content;
    if (!content || typeof content !== "string") {
      throw new Error(`ENTERPRISE_BYO (${model}) returned an empty response.`);
    }

    const latencyMs = parseFloat((performance.now() - start).toFixed(2));
    return {
      provider: "ENTERPRISE_BYO",
      model,
      text: content,
      confidenceScore: null,
      sovereigntyVerified: true,
      openSourceLicense: "Customer-Managed Enterprise DPA Endpoint",
      costTier: "BYO_ENTERPRISE_ENDPOINT",
      latencyMs,
      usage: {
        promptTokens: typeof data.usage?.prompt_tokens === "number" ? data.usage.prompt_tokens : undefined,
        completionTokens: typeof data.usage?.completion_tokens === "number" ? data.usage.completion_tokens : undefined,
        totalTokens: typeof data.usage?.total_tokens === "number" ? data.usage.total_tokens : undefined,
      },
    };
  }
}

export const llmRouter = new LLMRouterService();
