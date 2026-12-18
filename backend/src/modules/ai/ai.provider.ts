import { GoogleGenAI } from "@google/genai";

export interface AiProviderGenerateInput {
  model?: string;
  systemInstruction: string;
  prompt: string;
  maxOutputTokens?: number;
  temperature?: number;
  timeoutMs?: number;
}

export interface AiProviderGenerateOutput {
  text: string;
  model: string;
  tokensUsed: number;
}

export interface AiTextProvider {
  isEnabled(): boolean;
  getPrimaryModel(): string;
  getFallbackModel(): string;
  generate(input: AiProviderGenerateInput): Promise<AiProviderGenerateOutput>;
}

export function estimateCharTokens(...chunks: string[]): number {
  const chars = chunks.reduce((sum, item) => sum + (item?.length ?? 0), 0);
  return Math.max(1, Math.ceil(chars / 4));
}

export function isQuotaOrTransientProviderError(error: unknown): boolean {
  if (!error || typeof error !== "object") {
    return false;
  }
  const maybeStatus = (error as { status?: unknown; code?: unknown }).status;
  if (maybeStatus === 429 || maybeStatus === 503) {
    return true;
  }
  const msg =
    error instanceof Error ? error.message : JSON.stringify(error);
  return /\b(429|503|RESOURCE_EXHAUSTED|UNAVAILABLE|rate[\s_-]?limit|quota)\b/i.test(
    msg,
  );
}

export class GeminiTextProvider implements AiTextProvider {
  isEnabled(): boolean {
    const flag = process.env.ENABLE_AI_FEATURES?.trim().toLowerCase();
    const key = process.env.GEMINI_API_KEY?.trim();
    return flag === "true" && Boolean(key && key.length > 0);
  }

  getPrimaryModel(): string {
    return process.env.AI_PRIMARY_MODEL?.trim() || "gemini-3.8-flash";
  }

  getFallbackModel(): string {
    return process.env.AI_FALLBACK_MODEL?.trim() || "gemini-3.1-flash-lite";
  }

  private getTimeoutMs(override?: number): number {
    if (override && override > 0) return override;
    const parsed = Number(process.env.AI_REQUEST_TIMEOUT_MS);
    return Number.isFinite(parsed) && parsed >= 500 ? parsed : 8_000;
  }

  async generate(input: AiProviderGenerateInput): Promise<AiProviderGenerateOutput> {
    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (!apiKey) {
      throw new Error("GEMINI_API_KEY is missing");
    }

    const model = input.model ?? this.getPrimaryModel();
    const ai = new GoogleGenAI({ apiKey });
    const timeoutMs = this.getTimeoutMs(input.timeoutMs);

    const response = await ai.models.generateContent({
      model,
      contents: input.prompt,
      config: {
        systemInstruction: input.systemInstruction,
        maxOutputTokens: input.maxOutputTokens ?? 220,
        temperature: input.temperature ?? 0.2,
        thinkingConfig: {
          thinkingBudget: 0,
          includeThoughts: false,
        },
        abortSignal: AbortSignal.timeout(timeoutMs),
      },
    });

    const text = (response.text ?? "").trim();
    const meta = response.usageMetadata;
    const reportedTotal =
      meta?.totalTokenCount ??
      ((meta?.promptTokenCount ?? 0) + (meta?.candidatesTokenCount ?? 0));

    const tokensUsed =
      reportedTotal && reportedTotal > 0
        ? reportedTotal
        : estimateCharTokens(input.systemInstruction, input.prompt, text);

    return {
      text,
      model,
      tokensUsed,
    };
  }
}

export const geminiTextProvider = new GeminiTextProvider();
