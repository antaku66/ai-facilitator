import { createHmac } from "node:crypto";
import { env } from "@/lib/env";
import { fetchWithTimeout } from "@/lib/http";

// Zoom AI Servicesの認証。
// 標準: Build Platform(CPaaS)の API key / secret から HS256 JWT を自前生成(トークン取得APIは存在しない)。
// 代替: S2S OAuth資格情報が設定されていればそちらで取得(万一の仕様差異への逃げ道)。
// トークンは3API(Scribe/Translator/Summarizer)共通。

type TokenCache = { token: string; expiresAt: number };
const g = globalThis as unknown as { __zoomToken?: TokenCache };

function b64url(input: string): string {
  return Buffer.from(input).toString("base64url");
}

function signJwt(apiKey: string, apiSecret: string): TokenCache {
  const now = Math.floor(Date.now() / 1000);
  const exp = now + 55 * 60; // 公式推奨は1時間以内
  const header = b64url(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const payload = b64url(JSON.stringify({ iss: apiKey, iat: now, exp }));
  const sig = createHmac("sha256", apiSecret)
    .update(`${header}.${payload}`)
    .digest("base64url");
  return { token: `${header}.${payload}.${sig}`, expiresAt: exp * 1000 };
}

export async function getZoomToken(): Promise<string> {
  const cached = g.__zoomToken;
  if (cached && cached.expiresAt - 60_000 > Date.now()) return cached.token;

  const apiKey = env.zoomApiKey();
  const apiSecret = env.zoomApiSecret();
  if (apiKey && apiSecret) {
    g.__zoomToken = signJwt(apiKey, apiSecret);
    return g.__zoomToken.token;
  }

  const accountId = env.zoomAccountId();
  const clientId = env.zoomClientId();
  const clientSecret = env.zoomClientSecret();
  if (accountId && clientId && clientSecret) {
    const res = await fetchWithTimeout(
      `https://zoom.us/oauth/token?grant_type=account_credentials&account_id=${encodeURIComponent(accountId)}`,
      {
        method: "POST",
        headers: {
          Authorization: `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString("base64")}`,
        },
      },
      30_000,
    );
    if (!res.ok) {
      throw new Error(
        `Zoom S2S OAuthトークン取得に失敗しました: ${res.status} ${await res.text()}`,
      );
    }
    const json = (await res.json()) as { access_token: string; expires_in: number };
    g.__zoomToken = {
      token: json.access_token,
      expiresAt: Date.now() + json.expires_in * 1000,
    };
    return g.__zoomToken.token;
  }

  throw new Error(
    "Zoom認証情報が未設定です。.env.local に ZOOM_API_KEY / ZOOM_API_SECRET を設定してください(キーなしで試す場合は ZOOM_MOCK=on)。",
  );
}
