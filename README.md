# AI Facilitator — 多言語 AI 会議ファシリテーター

Zoom AI Servicesの3API(**Scribe**=文字起こし / **Translator**=翻訳 / **Summarizer**=要約)と汎用LLMを組み合わせた、ローカル完結の会議ファシリテーターです。会議音声をブラウザでライブキャプチャし、字幕・アジェンダ進捗・AI進行提案を**1枚の画面に複数言語で同時併記**します。この画面をZoom等で画面共有すると、異なる言語の参加者が同じ画面を同時に追えます。

- 🎙️ 会議音声のライブ文字起こし(Scribe Fast mode。音源言語は ja / en を選択)
- 🌉 字幕・決定候補・未決事項・AI提案の**英語併記**(Translator, ja→en) — 原文を先に、訳を後追いで表示
- 🤖 LLMによるファシリテーション提案(推奨質問・決定サポート・脱線警告・要約。最大3件・根拠timestamp)
- 📄 会議終了時に話者分離付きの最終議事録を生成し、**言語タブ**で表示・Markdown保存

| 役割 | 担当 |
|---|---|
| 耳 | Zoom Scribe API(ライブ=Fast mode、最終=Fast mode+話者分離) |
| 記憶 | Zoom Summarizer API(最終議事録の recap / action items を言語別に生成) |
| 橋 | Zoom Translator API(字幕・提案・決定/未決の英訳。片側は必ず英語) |
| 頭 | 汎用LLM(構造化JSONでのファシリテーション分析。Zoom AI Services外) |

## 画面と状態(単一ページ)

ルートは1画面のみ。`phase` で表示が切り替わります。

```text
setup ──[会議を開始]──▶ live ──[会議を終了して議事録を生成]──▶ completed
  ▲                                                              │
  └──────────────[新しい会議 → 確認 → 記録破棄]──────────────────┘
```

- **setup**: ヘッダーで会議タイトルと音源言語(ja/en)を、アジェンダペインで議題(タイトル/予定分数/備考)をインライン編集
- **live**: 音源言語をロックし、3ペイン(ライブ字幕 / アジェンダ進捗 / 進行アシスト)に準リアルタイム表示
- **completed**: 最終議事録をモーダルで表示(言語タブ・Markdownダウンロード)

### 言語の3系統(独立)

1. **音源(source)**: 会議で話される言語。setupで ja/en を選択、会議中はロック
2. **併記(display)**: 画面に同時併記する翻訳言語。当面は English の ON/OFF(音源=jaのとき)
3. **操作UIの言語(uiLang)**: ボタン等 chrome 文言の言語。歯車メニューで ja/en を単一選択、`localStorage`(`aifac_uilang`)に永続化。会議の音源・併記とは完全に独立

### データ保持

会議データ(字幕・提案・議事録・音声チャンク)は**サーバープロセスのメモリ上でのみ**保持し、ディスクやデータベースには一切書き込みません。履歴一覧は持たず「現在の1件」のみを扱います。「新しい会議」で記録を破棄して setup に戻り(復元不可)、アプリ(プロセス)を終了しても揮発します。この設計により、同意文言の「保存せず・処理中のみ一時的に扱う」を文字どおり満たします。

## セットアップ

```bash
npm install
npm run dev
```

http://localhost:3000 を開き、会議タイトルとアジェンダを入力して「会議を開始」します。

### APIキーの設定(.env.local)

`.env.example` を参考に `.env.local` を作成します。

```env
# Zoom Build Platform(CPaaS)の API key / secret
# 取得: zoom.us ポータル → Build App → API keys
ZOOM_API_KEY=xxx
ZOOM_API_SECRET=xxx

LLM_PROVIDER=openai
LLM_API_KEY=sk-xxx
LLM_MODEL=gpt-4o-mini

ZOOM_MOCK=off
```

認証は既定で **API key/secret から自前生成する HS256 JWT**(3API共通・スコープ設定不要)を使います。
API key/secret が未設定で `ZOOM_ACCOUNT_ID` / `ZOOM_CLIENT_ID` / `ZOOM_CLIENT_SECRET` が設定されている場合は
Server-to-Server OAuth(`account_credentials`)へ自動フォールバックします(`lib/zoom/auth.ts`)。疎通確認:

```bash
node --env-file=.env.local scripts/check-zoom-auth.mjs          # JWT生成のみ(消費ゼロ)
node --env-file=.env.local scripts/check-zoom-auth.mjs --probe  # Translatorに1文投げる
```

### キーレスで試す(モックモード)

APIキーなしで全配管(UI・SSE・議事録生成)を確認できます。

```env
ZOOM_MOCK=on
LLM_PROVIDER=mock
```

## 使い方(ライブキャプチャ)

1. Zoom会議に通常どおり参加する(このアプリはZoomへの接続情報を必要としません)
2. setupでタイトル・音源言語・アジェンダを入力
3. 「会議を開始」→ ブラウザの共有ダイアログで**「画面全体」+「システム音声を共有」**を選択、マイクを許可
4. システム音声(他参加者)+マイク(自分)がミックスされ、`CHUNK_SECONDS`(既定10秒)ごとに文字起こし・英訳される
5. 「会議を終了して議事録を生成」→ 議事録モーダルが開く

> ライブキャプチャはWindowsのChrome/Edgeを前提としています。macOSのChromeは画面全体のシステム音声共有に非対応です。
> 開始前に必ず参加者へ録音とAI処理を伝え、同意を得てください(UIにも同意文言を表示します)。

### 開発用のファイル投入

UIにアップロード導線はありませんが、動作確認用に音声ファイル取り込みAPIを残しています。

```bash
node scripts/make-test-wav.mjs 60   # tmp/test.wav に60秒のwavを生成
# POST /api/meetings/{id}/audio-upload （multipart, field=audio）
```

## 集計(記事の検証用)

すべてのAPI呼び出しはApiCallLogに記録されます(レイテンシ・入出力units・成否)。

```
GET /api/meetings/{id}/stats
```

## APIエンドポイント一覧

すべて認証なしのローカル用APIです(公開厳禁。下記 Security Notes 参照)。

| メソッド | パス | 役割 |
|---|---|---|
| POST | `/api/meetings` | 会議作成。**既存の会議は破棄される**(「現在の1件のみ」設計) |
| GET | `/api/meetings/{id}` | 全状態スナップショット(SSE再開用の `lastEventId` 付き) |
| POST | `/api/meetings/{id}/live` | ライブ開始(created→live) |
| POST | `/api/meetings/{id}/audio-chunks` | ライブキャプチャのwavチャンク受信(冪等・上限25MB) |
| POST | `/api/meetings/{id}/audio-upload` | 開発用: 音声ファイル一括投入(上限100MB) |
| GET | `/api/meetings/{id}/events` | SSE(字幕/提案/状態変更の差分配信、Last-Event-ID対応) |
| POST | `/api/meetings/{id}/finalize` | 会議終了・最終議事録生成 |
| POST | `/api/meetings/{id}/reset` | 会議破棄(setupへ戻る) |
| GET | `/api/meetings/{id}/stats` | API呼び出し集計 |

## Security & Consent Notes

This app is designed to run locally.

- API keys are loaded from `.env.local` and are not sent to any server operated by the repository owner.
- The current meeting is held only in the server process's memory; nothing (audio, transcripts, suggestions, minutes) is written to disk or a database. There is no meeting history or list, and "New meeting" — or restarting the app — discards the current records.
- Do not commit `.env.local` or any minutes/transcripts you export and save locally.
- Do not expose this app to the public internet without authentication and secret management.
  All API routes are unauthenticated by design, and `POST /api/meetings` discards the current meeting.
- The app assumes a **single Node.js process**: meetings, the SSE event bus, and locks all live
  in that process's memory. Serverless platforms (e.g. Vercel) and multi-instance deployments
  (horizontally scaled `next start`) will not work.
- Live capture processes the meeting audio in memory on your machine (it is not saved to disk).
  **Always inform participants and get consent before starting capture.**

## アーキテクチャ

```text
Next.js Local Web App(単一プロセス・単一ページ)
  ├─ ライブキャプチャ: getDisplayMedia+getUserMedia → Web Audioミックス
  │                    → AudioWorklet(PCM16/16kHz/mono) → wavチャンクをPOST
  ├─ インメモリ会議ストア(プロセス内・ディスク非保存) / SSE(Last-Event-ID再接続対応)
  ├─ Zoom Scribe API   … ライブ=Fast mode / 最終=Fast mode+diarization(音源言語)
  ├─ Zoom Summarizer API … 最終議事録の recap / action items を config.language で言語別生成
  ├─ Zoom Translator API … 字幕・提案・決定/未決・議事録の source→en(片側は必ず英語)
  └─ LLM API           … 推奨質問・未決事項・脱線検知・次アクション(JSON Schema検証)
```

### 実装メモ(公式ドキュメントとの差異に注意)

- Zoom AI Servicesの認証は**JWT(Build PlatformのAPI key/secret)**。Marketplaceアプリ・スコープ設定は不要
- Scribe **Batch modeは入出力ともS3必須**のため、ローカル完結の本アプリではfinalizeも**Fast mode+diarization**を使う(上限100MB/2時間)
- diarizationはpremium扱いのため、使えない場合は話者なし議事録に自動フォールバック
- Translatorの翻訳ペアは**必ず英語(en-US)を含む**必要がある(ja↔en は1コール。日英以外は英語ピボットが必要)
- 議事録の各言語版は**Summarizerの出力言語指定で直接生成**(翻訳の再翻訳はしない)。話者付き発言録は全文ではなく、LLMが選んだ**主要な発言のみ**を音源言語で掲載(抽出失敗時は発言録なし)
- ライブチャンクは**10秒**(`CHUNK_SECONDS`で変更可)
- フォント(Noto Sans JP / JetBrains Mono)はGoogle Fontsから読み込む。本番はself-host推奨
