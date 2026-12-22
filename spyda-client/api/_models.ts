declare const process: {
  env: Record<string, string | undefined>;
};

/**
 * Spyda's model choices, one place for all of them. Every default can be
 * overridden with the environment variable named beside it.
 *
 * OpenAI (checked 2026-12-14 against OpenAI's model list):
 * - gpt-6.2-sol: the current balanced GPT, with image input and structured
 *   output on Chat Completions. Newer than gpt-4o and cheaper per token.
 *   Set OPENAI_CHAT_MODEL=gpt-6.3-astra for the flagship (about 4x the cost).
 * - gpt-image-2.6-sunburst: the latest image model, for generation and edits.
 *   gpt-image-2.6-flare is the faster sibling at the same price.
 */
export const DEFAULT_OPENAI_TEXT_MODEL = "gpt-6.2-sol";
export const DEFAULT_OPENAI_IMAGE_MODEL = "gpt-image-2.6-sunburst";
/** OpenAI's flagship GPT, picked in Spyda's model menu as "GPT-6.3 Astra" (model mode "openai-astra"). */
export const FLAGSHIP_OPENAI_TEXT_MODEL = "gpt-6.3-astra";
export const flagshipTextModel = () => process.env.OPENAI_FLAGSHIP_MODEL || FLAGSHIP_OPENAI_TEXT_MODEL;
/** True when GPT requests should use the flagship: it was picked, or it works with (or stands in for) Claude. */
export const wantsFlagship = (mode: unknown) => /astra|claude|duo/.test(String(mode || "").toLowerCase());
/** A GPT's name as people see it in the model picker. */
export const gptLabel = (model: string) => model.startsWith("gpt-6.3-astra") ? "GPT-6.3 Astra" : model.startsWith("gpt-6.2-sol") ? "GPT-6.2 Sol" : "GPT";

export const imageModel = process.env.OPENAI_IMAGE_MODEL || DEFAULT_OPENAI_IMAGE_MODEL;
export const analysisModel = process.env.OPENAI_ANALYSIS_MODEL || DEFAULT_OPENAI_TEXT_MODEL;
/** Groq's newest vision model (preview); text-only Groq work uses openai/gpt-oss-120b. */
export const groqAnalysisModel = process.env.GROQ_ANALYSIS_MODEL || "qwen/qwen3.8-27b";

/** OpenAI's GPT-5 and later, and the o-series, are reasoning models. */
export function isOpenAiReasoningModel(model: string) {
  return /^(gpt-([5-9]|\d{2,})(\b|[.-])|o\d)/i.test(model.trim());
}

/**
 * How much to vary or think. Reasoning models reject a custom temperature and
 * take a reasoning effort instead; older and open models keep the temperature.
 */
export function samplingFor(model: string, temperature: number, effort: "low" | "medium" | "high" = "low") {
  return isOpenAiReasoningModel(model) ? { reasoning_effort: effort } : { temperature };
}
