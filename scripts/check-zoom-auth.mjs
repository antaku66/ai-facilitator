// Zoom AI Services認証の疎通確認スクリプト。
// 使い方:
//   node --env-file=.env.local scripts/check-zoom-auth.mjs          … JWT生成のみ(API消費ゼロ)
//   node --env-file=.env.local scripts/check-zoom-auth.mjs --probe  … Translatorに1文投げて疎通確認(数十units消費)

import { createHmac } from "node:crypto";

const apiKey = process.env.ZOOM_API_KEY;
const apiSecret = process.env.ZOOM_API_SECRET;

if (!apiKey || !apiSecret) {
  console.error("ZOOM_API_KEY / ZOOM_API_SECRET が未設定です(.env.localを確認)");
  process.exit(1);
}

const b64url = (s) => Buffer.from(s).toString("base64url");
const now = Math.floor(Date.now() / 1000);
const header = b64url(JSON.stringify({ alg: "HS256", typ: "JWT" }));
const payload = b64url(JSON.stringify({ iss: apiKey, iat: now, exp: now + 55 * 60 }));
const sig = createHmac("sha256", apiSecret).update(`${header}.${payload}`).digest("base64url");
const jwt = `${header}.${payload}.${sig}`;

console.log("HS256 JWTを生成しました(有効期限55分):");
console.log(jwt.slice(0, 40) + "…");

if (process.argv.includes("--probe")) {
  console.log("\nTranslator APIで疎通確認中(ja→en 1文)…");
  const res = await fetch("https://api.zoom.us/v2/aiservices/translator/translate", {
    method: "POST",
    headers: { Authorization: `Bearer ${jwt}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      text: "こんにちは、疎通確認です。",
      config: { source_language: "ja-JP", target_languages: ["en-US"] },
      reference_id: "check-zoom-auth",
    }),
  });
  const body = await res.text();
  console.log(`HTTP ${res.status}`);
  console.log(body);
  process.exit(res.ok ? 0 : 1);
}
