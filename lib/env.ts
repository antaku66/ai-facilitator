// 環境変数の読み取りを一箇所に集約する。
// dev(HMR)でも常に最新値を返すよう、キャッシュせず関数で提供する。

export const env = {
  zoomApiKey: () => process.env.ZOOM_API_KEY ?? "",
  zoomApiSecret: () => process.env.ZOOM_API_SECRET ?? "",

  // 代替認証(S2S OAuth)。ZOOM_API_KEY/SECRET未設定時のみ使う
  zoomAccountId: () => process.env.ZOOM_ACCOUNT_ID ?? "",
  zoomClientId: () => process.env.ZOOM_CLIENT_ID ?? "",
  zoomClientSecret: () => process.env.ZOOM_CLIENT_SECRET ?? "",

  llmProvider: () => process.env.LLM_PROVIDER ?? "openai",
  llmApiKey: () => process.env.LLM_API_KEY ?? "",
  llmModel: () => process.env.LLM_MODEL ?? "gpt-4o-mini",

  zoomMock: () => (process.env.ZOOM_MOCK ?? "off") === "on",
  liveTranslation: () => (process.env.LIVE_TRANSLATION ?? "on") !== "off",
  // 無音境界での可変長分割の「最大チャンク長(秒)」= 強制分割の上限。
  // 通常は発話の切れ目で切り、連続発話がこの秒数に達したら強制分割する。
  chunkSeconds: () => {
    const n = Number(process.env.CHUNK_SECONDS ?? 15);
    return Number.isFinite(n) && n >= 1 && n <= 60 ? n : 15;
  },
};
