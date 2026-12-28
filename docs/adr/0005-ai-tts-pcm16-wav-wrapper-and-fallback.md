# ADR-0005: AI TTS の PCM16→WAV 変換・LRU キャッシュ・標準音声フォールバック

- **状態**: Accepted
- **日付**: 2026-12-27

## 背景（Context）
ブラウザ標準の `speechSynthesis` は無料かつ即座に動く一方、端末や OS によって機械的な声になりやすく、リスニング・シャドーイングの満足度に差が出ていた。一方で、Gemini TTS（`gemini-2.5-flash-preview-tts`）は生の PCM16 音声を返すため、HTML5 `<audio>` ではそのまま再生できない。

## 決定（Decision）
- 設定画面の 1 項目で「標準音声（無料）」と「高音質 AI 音声」を切り替え可能にする。
- [ttsSynthesizer.ts](../../src/core/ai/ttsSynthesizer.ts) で Gemini の PCM16 データに 44 バイトの RIFF/WAVE ヘッダーを付与して再生可能にし、OpenAI / 互換 `/audio/speech` と共通化する。
- 同じ英文の再再生（通常 `1.0x` と低速 `0.75x` を含む）で API コスト・待ち時間を抑えるため、メモリ上に最大 30 件の LRU キャッシュを保持し、`playbackRate` をプレイヤー側で制御する。
- 日本語テキスト・未設定時・通信失敗時はエラーで会話を止めず、静かにブラウザ標準音声へフォールバックする。

## 検討した代替案（Alternatives Considered）
- **AI TTS のみ必須化**: API キー未設定のデモモードやオフライン時に音声再生できなくなるため不採用。
- **速度ごとに別音声をキャッシュ**: キャッシュ消費と API 呼び出し回数が倍増するため不採用。

## 影響・トレードオフ（Consequences）
- **良い点**: Android Chrome / iOS Safari で高音質かつ低レイテンシな再生が得られ、失敗時も学習フローが途切れない。
- **制約**: キャッシュはページリロードで消える（IndexedDB 容量肥大を防ぐため意図的にメモリ限定）。
