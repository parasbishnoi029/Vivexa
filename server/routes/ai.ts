import { Router } from "express";
import { llmRouter } from "../services/llmRouter";

export const aiRouter = Router();

// Check Free Open-Source AI Engine Status
aiRouter.get("/status", (_req, res) => {
  const catalog = llmRouter.getProviderCatalog();
  res.json({
    success: true,
    policy: "FREE_OPEN_SOURCE_ONLY",
    provider: catalog.activeProvider,
    model: catalog.activeModel,
    isConfigured: catalog.isAnyConfigured,
    availableProviders: catalog.providers,
    capabilities: [
      "Natural Language to SQL Generation",
      "Automated Root Cause Diagnosis",
      "Predictive Time Series Forecasting",
      "Executive Decision Summarization",
    ],
  });
});

// Generate AI Analyst Completion using strictly Free Open-Source LLMs
aiRouter.post("/analyst", async (req, res) => {
  try {
    const { prompt, datasetContext, provider, modelName } = req.body;
    if (!prompt) {
      return res.status(400).json({ success: false, error: "Prompt is required." });
    }

    const llmRes = await llmRouter.generateCompletion({
      provider: provider || "AUTO",
      modelName,
      systemInstruction:
        "You are Vivexa AI Executive Analyst running on an open-source LLM. Provide concise, empirically grounded data insights without fabricating statistics.",
      prompt: `Dataset Context: ${JSON.stringify(datasetContext || {})}\n\nQuery: ${prompt}`,
      temperature: 0.2,
    });

    res.json({
      success: true,
      answer: llmRes.text,
      provider: llmRes.provider,
      model: llmRes.model,
      costTier: llmRes.costTier,
      latencyMs: llmRes.latencyMs,
      explanation: `Synthesized via open-source model '${llmRes.model}' (${llmRes.provider}, $0 paid API spend).`,
    });
  } catch (error: any) {
    res.status(503).json({
      success: false,
      error:
        error?.message ||
        "No free open-source LLM provider configured or reachable. Set GROQ_API_KEY, OPENROUTER_API_KEY, HF_API_KEY, or run local Ollama.",
    });
  }
});
