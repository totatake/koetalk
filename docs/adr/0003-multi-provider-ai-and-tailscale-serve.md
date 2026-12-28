# ADR-0003: マルチ AI プロバイダ抽象化と Tailscale serve による自宅 AI 接続

- **状態**: Accepted
- **日付**: 2026-12-27

## 背景（Context）
初期実装は Gemini の音声ネイティブ入力に特化していたが、コスト・モデル特性・プライバシーの観点から OpenAI・Anthropic Claude・Groq/OpenRouter 等の OpenAI 互換 API、さらには自宅 PC で稼働するローカル LLM（Ollama 等）や端末内蔵 AI も使い分けたいニーズが生まれた。

## 決定（Decision）
- 共通インターフェース `AiConversationClient` と [clientFactory.ts](../../src/core/ai/clientFactory.ts) で、**Gemini / OpenAI / OpenAI 互換（自宅 AI 含む） / Claude / 端末内蔵 AI / デモモード** の全プロバイダを切り替える。
- 音声ネイティブ非対応のプロバイダ（OpenAI 互換・Claude 等）は「STT（Whisper 互換 `/audio/transcriptions`）→ LLM テキスト送信」の 2 段構成を `audioUtils.ts` で共通化する。
- 宅外からの自宅 AI 接続では、インターネット公開される `tailscale funnel` は使用せず、Tailnet 端末限定の **`tailscale serve`（MagicDNS + HTTPS 証明書）** を前提とし、接続エラー時に Mixed Content / CORS / Private Network Access の案内メッセージを表示する。

## 検討した代替案（Alternatives Considered）
- **Gemini 単一固定**: 実装は単純だが、自宅 AI や他社モデルを試せずロックインされるため不採用。
- **中継サーバーを立てて全プロバイダを統一**: ADR-0002 のサーバーレス・プライバシー原則に反するため不採用。

## 影響・トレードオフ（Consequences）
- **良い点**: 普段は自宅 AI や安価モデル、精密な発音矯正が必要なときだけ Gemini へ切り替えるなど柔軟に運用できる。
- **制約**: 音素レベルの発音評価精度は音声ネイティブ対応モデル（Gemini 等）が最も高く、2 段構成や端末内蔵 AI では制限がある。また自宅 AI 接続には利用側で Caddy 等による CORS ヘッダー付与が必要になる場合がある。
