import express from "express";
import { llmRouter, LLMRequestOptions } from "../services/llmRouter";
import { TaskTieredModelRouterService } from "../services/TaskTieredModelRouterService";
import { SmartSemanticCacheService } from "../services/SmartSemanticCacheService";

export const llmApiRouter = express.Router();

// 1. Get Available Free Open-Source LLM Providers & Live Configuration Status
llmApiRouter.get("/providers", (_req, res) => {
  const catalog = llmRouter.getProviderCatalog();
  return res.json({
    success: true,
    policy: "FREE_OPEN_SOURCE_ONLY",
    providers: catalog.providers,
    defaultProvider: catalog.activeProvider,
    defaultModel: catalog.activeModel,
    isAnyConfigured: catalog.isAnyConfigured,
  });
});

// 2. Generate Completion via Free Open-Source LLM Router with Task Routing
llmApiRouter.post("/generate", async (req, res) => {
  try {
    const options: LLMRequestOptions = req.body;
    if (!options.prompt) {
      return res.status(400).json({ success: false, error: "Prompt text is required." });
    }

    // 1. Check Smart Semantic Cache
    const cachedEntry = SmartSemanticCacheService.get(options.prompt);
    if (cachedEntry) {
      return res.json({
        success: true,
        isCachedHit: true,
        tokenSavingsPct: 100,
        response: {
          provider: llmRouter.resolveActiveProvider(options.provider),
          model: "smart-semantic-cache-hit",
          text:
            typeof cachedEntry.responsePayload === "string"
              ? cachedEntry.responsePayload
              : JSON.stringify(cachedEntry.responsePayload),
          confidenceScore: null,
          sovereigntyVerified: true,
          costTier: "FREE_API_TIER",
          latencyMs: 1.0,
        },
      });
    }

    // 2. Classify Task & Select Free Open-Source Model Tier
    const routing = TaskTieredModelRouterService.classifyAndRoute(options.prompt);
    if (!options.modelName) {
      options.modelName = routing.recommendedModel;
    }

    const response = await llmRouter.generateCompletion(options);

    // Save into Semantic Cache
    SmartSemanticCacheService.set(options.prompt, response.text);

    return res.json({
      success: true,
      routing,
      response,
    });
  } catch (err: any) {
    return res.status(400).json({
      success: false,
      error: err.message || "Free open-source LLM completion failed.",
    });
  }
});

// 3. Optimization Telemetry & Open-Source LLM Routing Status
llmApiRouter.get("/optimization/status", (_req, res) => {
  const modelSavings = TaskTieredModelRouterService.getAggregateSavingsSummary();
  const cacheStats = SmartSemanticCacheService.getStats();
  const catalog = llmRouter.getProviderCatalog();

  return res.json({
    success: true,
    optimizations: {
      llmPolicy: "100% Free API Keys & Open-Source LLMs ($0.00 Paid Token Spend)",
      activeProvider: catalog.activeProvider,
      activeModel: catalog.activeModel,
      metrics: {
        actualSpendUsd: 0,
        totalRequestsTracked: modelSavings.totalRequestsTracked,
        totalTokensSaved: cacheStats.totalTokensSaved,
        semanticCacheHits: cacheStats.totalCacheHits,
      },
    },
  });
});
