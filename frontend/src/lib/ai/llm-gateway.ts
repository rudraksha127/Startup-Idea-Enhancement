import { z } from "zod";

export type LLMProviderMode = "live_gemini" | "live_openai" | "live_openrouter" | "live_nvidia" | "deterministic";

export interface LLMGenerationRequest<T> {
  systemPrompt: string;
  userPrompt: string;
  schema: z.ZodSchema<T>;
  fallback: () => T;
  preferredModel?: string;
}

export interface LLMGenerationResponse<T> {
  output: T;
  mode: LLMProviderMode;
  provider: string;
  model: string;
  promptTokens: number;
  completionTokens: number;
  tokensUsed: number;
  costEstimatedUsd: number;
  durationMs: number;
}

export function sanitizeUntrustedPromptText(input: string, maxLen = 1500): string {
  return input
    .replace(/[\u0000-\u001F\u007F]/g, " ")
    .replace(/<\/?(system|assistant|developer|tool_call)>/gi, "[redacted-tag]")
    .trim()
    .slice(0, maxLen);
}

export function estimateTokenCount(text: string): number {
  if (!text) return 0;
  return Math.max(1, Math.ceil(text.length / 4));
}

function stripJsonFence(raw: string): string {
  const cleaned = raw
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();
  if (cleaned.startsWith("{") || cleaned.startsWith("[")) return cleaned;
  const obj = cleaned.match(/\{[\s\S]*\}/);
  return obj ? obj[0] : cleaned;
}

function isConfiguredKey(key?: string): key is string {
  return Boolean(key && key.trim().length > 10 && !key.includes("placeholder") && !key.includes("your_"));
}

async function callGeminiJson(systemPrompt: string, userPrompt: string, model = "gemini-flash-latest") {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!isConfiguredKey(apiKey)) return null;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const res = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: controller.signal,
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents: [{ role: "user", parts: [{ text: userPrompt }] }],
        generationConfig: {
          responseMimeType: "application/json",
          temperature: 0.2,
        },
      }),
    });
    if (!res.ok) return null;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const data: any = await res.json();
    const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (typeof rawText !== "string") return null;

    const usage = data?.usageMetadata || {};
    const promptTokens = Number(usage.promptTokenCount ?? estimateTokenCount(systemPrompt + userPrompt));
    const completionTokens = Number(usage.candidatesTokenCount ?? estimateTokenCount(rawText));
    const totalTokens = Number(usage.totalTokenCount ?? promptTokens + completionTokens);
    const costEstimatedUsd = Number(
      ((promptTokens / 1_000_000) * 0.1 + (completionTokens / 1_000_000) * 0.4).toFixed(6)
    );

    return {
      rawText: stripJsonFence(rawText),
      provider: "Google Gemini",
      model,
      promptTokens,
      completionTokens,
      tokensUsed: totalTokens,
      costEstimatedUsd,
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

interface ChatConfig {
  mode: "live_openai" | "live_openrouter" | "live_nvidia";
  provider: string;
  model: string;
  endpoint: string;
  apiKey?: string;
  supportsJsonFormat?: boolean;
  maxTokens: number;
  inRate: number;
  outRate: number;
}

async function callOpenAiCompatibleJson(cfg: ChatConfig, systemPrompt: string, userPrompt: string) {
  if (!isConfiguredKey(cfg.apiKey)) return null;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const res = await fetch(cfg.endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${cfg.apiKey}`,
      },
      signal: controller.signal,
      body: JSON.stringify({
        model: cfg.model,
        temperature: 0.2,
        max_tokens: cfg.maxTokens,
        ...(cfg.supportsJsonFormat ? { response_format: { type: "json_object" } } : {}),
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt },
        ],
      }),
    });
    if (!res.ok) return null;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const data: any = await res.json();
    const rawText = data?.choices?.[0]?.message?.content;
    if (typeof rawText !== "string") return null;

    const usage = data?.usage || {};
    const promptTokens = Number(usage.prompt_tokens ?? estimateTokenCount(systemPrompt + userPrompt));
    const completionTokens = Number(usage.completion_tokens ?? estimateTokenCount(rawText));
    const totalTokens = Number(usage.total_tokens ?? promptTokens + completionTokens);
    const costEstimatedUsd = Number(
      ((promptTokens / 1_000_000) * cfg.inRate + (completionTokens / 1_000_000) * cfg.outRate).toFixed(6)
    );

    return {
      rawText: stripJsonFence(rawText),
      mode: cfg.mode,
      provider: cfg.provider,
      model: cfg.model,
      promptTokens,
      completionTokens,
      tokensUsed: totalTokens,
      costEstimatedUsd,
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Generates Zod-validated structured JSON via Gemini/OpenAI/OpenRouter/NVIDIA when configured,
 * or falls back transparently to deterministic execution with $0 actual spend.
 */
export async function generateStructuredWithGateway<T>(
  request: LLMGenerationRequest<T>
): Promise<LLMGenerationResponse<T>> {
  const startTime = Date.now();
  const geminiModel =
    request.preferredModel?.includes("gemini") ? request.preferredModel : "gemini-flash-latest";
  const openaiModel =
    request.preferredModel?.includes("gpt") ? request.preferredModel : "gpt-4o-mini";

  const geminiResult = await callGeminiJson(request.systemPrompt, request.userPrompt, geminiModel);
  if (geminiResult) {
    try {
      const parsed = request.schema.parse(JSON.parse(geminiResult.rawText));
      return {
        output: parsed,
        mode: "live_gemini",
        provider: geminiResult.provider,
        model: geminiResult.model,
        promptTokens: geminiResult.promptTokens,
        completionTokens: geminiResult.completionTokens,
        tokensUsed: geminiResult.tokensUsed,
        costEstimatedUsd: geminiResult.costEstimatedUsd,
        durationMs: Date.now() - startTime,
      };
    } catch {
      // Schema validation failed; try fallback provider below
    }
  }

  const chatProviders: ChatConfig[] = [
    {
      mode: "live_openai",
      provider: "OpenAI",
      model: openaiModel,
      endpoint: "https://api.openai.com/v1/chat/completions",
      apiKey: process.env.OPENAI_API_KEY,
      supportsJsonFormat: true,
      maxTokens: 700,
      inRate: 0.15,
      outRate: 0.6,
    },
    {
      mode: "live_openrouter",
      provider: "OpenRouter (Free Tier)",
      model: "nvidia/nemotron-3.5-lightning:free",
      endpoint: "https://openrouter.ai/api/v1/chat/completions",
      apiKey: process.env.OPENROUTER_API_KEY,
      maxTokens: 1000,
      inRate: 0,
      outRate: 0,
    },
    {
      mode: "live_nvidia",
      provider: "NVIDIA NIM",
      model: "mistralai/mistral-large-4-1t-a52b",
      endpoint: "https://integrate.api.nvidia.com/v1/chat/completions",
      apiKey: process.env.NVIDIA_NIM_API_KEY,
      maxTokens: 700,
      inRate: 0,
      outRate: 0,
    },
  ];

  for (const cfg of chatProviders) {
    const res = await callOpenAiCompatibleJson(cfg, request.systemPrompt, request.userPrompt);
    if (!res) continue;
    try {
      const parsed = request.schema.parse(JSON.parse(res.rawText));
      return {
        output: parsed,
        mode: res.mode,
        provider: res.provider,
        model: res.model,
        promptTokens: res.promptTokens,
        completionTokens: res.completionTokens,
        tokensUsed: res.tokensUsed,
        costEstimatedUsd: res.costEstimatedUsd,
        durationMs: Date.now() - startTime,
      };
    } catch {
      // Schema validation failed; try next provider
    }
  }

  const output = request.schema.parse(request.fallback());
  const promptTokens = estimateTokenCount(`${request.systemPrompt}\n${request.userPrompt}`);
  const completionTokens = estimateTokenCount(JSON.stringify(output));
  return {
    output,
    mode: "deterministic",
    provider: "Local Deterministic Engine (No External LLM Key Configured)",
    model: "deterministic-rules-v1",
    promptTokens,
    completionTokens,
    tokensUsed: promptTokens + completionTokens,
    costEstimatedUsd: 0,
    durationMs: Date.now() - startTime,
  };
}
