// Free-model router. Server-only: keys are read by the caller from process.env
// inside a handler and never reach the browser.
//
// Rules enforced here:
// - Zero spend: an OpenRouter model is used only when its id ends with ":free".
// - Input budget: a request over the budget is refused before any call is made.
// - One attempt per provider, in order (Groq, OpenRouter free, Ollama); a rate
//   limit moves on to the next provider, it is never retried or worked around.
import { z } from "zod";

import { estimateTokens } from "./digest";

export type ProviderName = "groq" | "openrouter" | "ollama";
export type Provider = { name: ProviderName; url: string; model: string; key: string | null };

export type CompletionRequest = { system: string; user: string; maxOutputTokens: number };
export type Attempt = {
  provider: ProviderName;
  outcome: "ok" | "rate_limited" | "error" | "not_free";
  status: number | null;
};
export type CompletionResult =
  | {
      ok: true;
      text: string;
      provider: ProviderName;
      model: string;
      inputTokens: number | null;
      outputTokens: number | null;
      attempts: Attempt[];
    }
  | { ok: false; reason: "over_budget" | "no_provider" | "all_failed"; attempts: Attempt[] };

export type RouterOptions = {
  providers: readonly Provider[];
  maxInputTokens: number;
  fetchFn?: typeof fetch;
  timeoutMs?: number;
};

// Checked against the models this Groq account lists on 2026-12-04; override with BADP_GROQ_MODEL.
const DEFAULT_GROQ_MODEL = "openai/gpt-oss-120b";
// Checked against OpenRouter's free list on 2026-12-04 (the earlier default was withdrawn); override with BADP_OPENROUTER_MODEL.
const DEFAULT_OPENROUTER_MODEL = "nvidia/nemotron-3.5-lightning:free";
const DEFAULT_OLLAMA_MODEL = "qwen2.5-coder";

export function isZeroCost(provider: Provider): boolean {
  return provider.name === "openrouter" && provider.model.endsWith(":free");
}

/** Builds the provider list from server environment values; a provider without its setting is left out. */
export function resolveProviders(env: Readonly<Record<string, string | undefined>>): Provider[] {
  const providers: Provider[] = [];
  const groqKey = env["GROQ_API_KEY"];
  if (groqKey && env["BADP_GROQ_ZERO_COST_APPROVED"] === "true") {
    providers.push({
      name: "groq",
      url: "https://api.groq.com/openai/v1/chat/completions",
      model: env["BADP_GROQ_MODEL"] || DEFAULT_GROQ_MODEL,
      key: groqKey,
    });
  }
  const openRouterKey = env["OPENROUTER_API_KEY"];
  if (openRouterKey) {
    providers.push({
      name: "openrouter",
      url: "https://openrouter.ai/api/v1/chat/completions",
      model: env["BADP_OPENROUTER_MODEL"] || DEFAULT_OPENROUTER_MODEL,
      key: openRouterKey,
    });
  }
  const ollamaBase = env["OLLAMA_BASE_URL"];
  if (ollamaBase && env["BADP_OLLAMA_ZERO_COST_APPROVED"] === "true") {
    providers.push({
      name: "ollama",
      url: `${ollamaBase.replace(/\/+$/, "")}/v1/chat/completions`,
      model: env["BADP_OLLAMA_MODEL"] || DEFAULT_OLLAMA_MODEL,
      key: null,
    });
  }
  return providers;
}

const responseSchema = z.object({
  choices: z.array(z.object({ message: z.object({ content: z.string() }) })).min(1),
  usage: z
    .object({ prompt_tokens: z.number().optional(), completion_tokens: z.number().optional() })
    .optional(),
});

export async function complete(request: CompletionRequest, options: RouterOptions): Promise<CompletionResult> {
  const attempts: Attempt[] = [];
  if (estimateTokens(request.system) + estimateTokens(request.user) > options.maxInputTokens) {
    return { ok: false, reason: "over_budget", attempts };
  }
  if (options.providers.length === 0) return { ok: false, reason: "no_provider", attempts };

  const fetchFn = options.fetchFn ?? fetch;
  for (const provider of options.providers) {
    if (!isZeroCost(provider)) {
      attempts.push({ provider: provider.name, outcome: "not_free", status: null });
      continue;
    }
    try {
      const response = await fetchFn(provider.url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(provider.key ? { Authorization: `Bearer ${provider.key}` } : {}),
        },
        body: JSON.stringify({
          model: provider.model,
          temperature: 0.1,
          max_tokens: request.maxOutputTokens,
          messages: [
            { role: "system", content: request.system },
            { role: "user", content: request.user },
          ],
        }),
        signal: AbortSignal.timeout(options.timeoutMs ?? 30_000),
      });
      if (!response.ok) {
        attempts.push({
          provider: provider.name,
          outcome: response.status === 429 ? "rate_limited" : "error",
          status: response.status,
        });
        continue;
      }
      const parsed = responseSchema.safeParse(await response.json());
      const choice = parsed.success ? parsed.data.choices[0] : undefined;
      if (!parsed.success || choice === undefined) {
        attempts.push({ provider: provider.name, outcome: "error", status: response.status });
        continue;
      }
      attempts.push({ provider: provider.name, outcome: "ok", status: response.status });
      return {
        ok: true,
        text: choice.message.content,
        provider: provider.name,
        model: provider.model,
        inputTokens: parsed.data.usage?.prompt_tokens ?? null,
        outputTokens: parsed.data.usage?.completion_tokens ?? null,
        attempts,
      };
    } catch {
      attempts.push({ provider: provider.name, outcome: "error", status: null });
    }
  }
  return { ok: false, reason: "all_failed", attempts };
}