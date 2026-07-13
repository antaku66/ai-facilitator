import { env } from "@/lib/env";
import { fetchWithTimeout, TIMEOUT_MS } from "@/lib/http";
import type { LLMProvider } from "./provider";

// OpenAI Chat Completions をfetch直叩きで呼ぶ(SDK依存なし)。
// response_format: json_object でJSON出力を強制する。ハング防止にタイムアウトを付ける。

export const openaiProvider: LLMProvider = {
  async completeJSON({ system, user }) {
    const apiKey = env.llmApiKey();
    if (!apiKey) {
      throw new Error(
        "LLM_API_KEYが未設定です。.env.local に設定するか LLM_PROVIDER=mock にしてください。",
      );
    }
    const res = await fetchWithTimeout(
      "https://api.openai.com/v1/chat/completions",
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: env.llmModel(),
          response_format: { type: "json_object" },
          messages: [
            { role: "system", content: system },
            { role: "user", content: user },
          ],
        }),
      },
      TIMEOUT_MS.llm,
    );
    if (!res.ok) {
      throw new Error(`OpenAI APIエラー: ${res.status} ${await res.text()}`);
    }
    const json = (await res.json()) as {
      choices?: { message?: { content?: string } }[];
    };
    const content = json.choices?.[0]?.message?.content;
    if (!content) throw new Error("OpenAI APIレスポンスにcontentがありません");
    return content;
  },
};
