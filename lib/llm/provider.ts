import { env } from "@/lib/env";
import { openaiProvider } from "./openai";
import { mockProvider } from "./mock";

// LLM抽象層。プロバイダは「テキストを受けてJSON文字列を返す」だけに徹し、
// パース・スキーマ検証・リトライは facilitator.ts 側で行う。

export interface LLMProvider {
  completeJSON(req: { system: string; user: string }): Promise<string>;
}

export function getLLMProvider(): LLMProvider {
  const name = env.llmProvider();
  switch (name) {
    case "mock":
      return mockProvider;
    case "openai":
      return openaiProvider;
    default:
      throw new Error(
        `未対応のLLM_PROVIDERです: ${name} (対応: openai | mock)`,
      );
  }
}
