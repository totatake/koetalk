# KoeTalk 将来構想・ロードマップ

KoeTalk は **Ports & Adapters 構成**（ビジネスロジック `src/core/` と外部入出力 `src/ports/`・`src/adapters/` の分離）で設計されているため、現在のローカル完結型 PWA を壊さずに段階的に機能を拡張できます。

---

## 基本方針（変えない原則）

- **ローカルファースト**: 学習データの正本は引き続き端末内の IndexedDB（`Storage` ポート）。外部ストレージは同期・バックアップ先として扱う。
- **プライバシー保護**: API キーや認証情報はバックアップ JSON やクラウド同期対象から必ず除外する。録音した生音声は原則メモリ内のみで扱い、永続保存しない。
- **ポータブルなコア**: `src/core/` と `src/ports/` は React やブラウザ固有 API に依存させず、将来 React Native（Expo）へ移行するときもそのまま再利用できる状態を維持する。

---

## Phase 1：科学的アルゴリズムによる定期復習（FSRS）＆ 学習記録の見える化（実装済み）

外部サービスの設定ゼロ・現在の静的構成のまま即着手でき、学習効果が最も高いフェーズです。

### 1-1. 科学的アルゴリズム（FSRS）による間隔反復
- 現在の固定間隔（10分 → 1日 → 3日 → 7日）から、Anki でも採用されている **FSRS（Free Spaced Repetition Scheduler）** へ移行（`src/core/phrasebook/` を拡張）。
- 各フレーズに以下のパラメータを持たせ、忘却曲線上の記憶保持率が目標値（例：90%）を下回る直前に復習を出題する。
  - **安定性（Stability）**
  - **難易度（Difficulty）**
  - **記憶保持率（Retrievability）**
- 復習時の 4 段階評価（`言えた / 少し詰まった / 発音だけ惜しい / 忘れていた`）と AI の発音判定スコアを組み合わせて次回間隔を自動最適化する。
- 既存の `PhraseItem` データとも後方互換を保つマイグレーションを用意する。

### 1-2. 定期復習リマインド
静的 PWA 単体ではアプリ終了中のプッシュ通知にサーバーが必要になるため、サーバーレス原則を維持した段階的アプローチを採る。
1. ホーム画面で「今日の要復習（保持率低下順）」を最優先表示する。
2. アプリ内の「月間学習＆FSRS復習予定カレンダー」と「1日の目標時間トラッカー」で日々の学習・復習予定を管理する（外部カレンダーを汚さない）。
3. 将来 React Native アプリ化したタイミングで、端末内ローカル通知のみで完全オフラインの定時リマインドを実現する。

### 1-3. 学習記録の見える化（ダッシュボード）
IndexedDB に蓄積された `SessionRecord`・`PhraseItem`・`PronunciationIssue` を集計し、`HistoryScreen` を拡張（または「記録」タブ化）する。
- 連続学習日数（ストリーク）と過去 90 日の学習ヒートマップ
- 週ごとの発話ターン数・学習時間の推移グラフ
- フレーズ定着度の内訳（未定着 / 復習中 / 長期記憶）と記憶保持率の予測
- **苦手な発音トップ項目**（`r/l`、`th`、音の連結など `PronunciationIssue` から自動集計）

---

## Phase 2：Gemini 以外の API キー・マルチプロバイダ対応（自宅 AI 接続含む）（実装済み）

既存の `AiConversationClient` インターフェースを活かし、設定画面からプロバイダを切り替えられるようにします。

### 2-1. クラウド AI プロバイダ拡張
1. **Gemini（標準・継続）**: 音声ネイティブ入力による文字起こし・返答・発音矯正の 1 リクエスト構成。
2. **OpenAI（音声対応モデル）**: ブラウザ直送（CORS）とネイティブ音声入力に対応し、Gemini と同等の体験を提供。
3. **OpenAI 互換カスタムエンドポイント（OpenRouter / Groq / 自宅サーバー等）**: Base URL・モデル名・API キーを自由指定可能にする。
4. **Anthropic Claude**: ブラウザ直送可能だが音声ネイティブ入力がないため、「音声認識（Whisper / Web Speech API）→ テキストを Claude へ送信」の 2 段構成で対応（細かな音素レベルの発音矯正は音声ネイティブモデルが優位）。

### 2-2. Tailscale 経由の自宅 AI 接続（宅外利用）
自宅 PC で動かすローカル LLM（Ollama / llama.cpp 等）や音声認識（faster-whisper / whisper.cpp 等）を **Tailscale** 経由でスマホから安全に利用する構成。
- **`tailscale funnel` は使用せず、`tailscale serve` のみを使う**（インターネット非公開・Tailnet 端末限定）。
- Tailscale の MagicDNS ＋ HTTPS Certificates で `https://<pc名>.<tailnet名>.ts.net`（正規 HTTPS 証明書付き）を発行し、Mixed Content を回避する。
- **方式 A（GitHub Pages 版を維持）**: `tailscale serve` ＋ 軽量リバースプロキシ（Caddy 等）で `https://totatake.github.io` 向け CORS・`Access-Control-Allow-Private-Network: true`・Bearer 認証を付与して自宅 AI を公開。自宅 PC 停止時は Gemini 等へ即切替。
- **方式 B（同一オリジン配信）**: `tailscale serve` 上で KoeTalk の `dist/` と `/api/llm/` を同一オリジンで配信し、CORS / Private Network Access 問題を根本回避する。
- **ハイブリッド運用**: 普段の会話・復習は自宅 AI（OpenAI 互換 `/v1/audio/transcriptions` ＋ `/v1/chat/completions`）、細かな発音矯正が必要な場面だけクラウド（Gemini）へ切り替える。

---

## Phase 3：Google Drive 同期（ローカル優先・個人 Drive バックアップ）（実装済み）

`Storage` ポートと既存の JSON バックアップ機能（`src/core/backup/backup.ts`）を土台に、複数端末（スマホ／PC）間の同期を実現します。

- **Local-First 同期**: 普段の読み書きはこれまで通り高速なローカル IndexedDB で行い、Google Drive は同期・自動バックアップ先として利用する。
- **最小権限スコープ**: **`drive.appdata`**（アプリ専用領域）または **`drive.file`**（本アプリが作成したファイルのみ）を使用し、個人の他ファイルには一切アクセスしない。
- **サーバーレス OAuth**: ブラウザ完結の Google Identity Services を利用し、バックエンドサーバー不要のまま動作させる（Google Cloud で OAuth クライアント ID を 1 つ発行し、`https://totatake.github.io` を許可オリジンに登録）。
- **差分マージと機密除外**: フレーズ・会話履歴・FSRS 状態をタイムスタンプ付きで差分マージし、API キーは同期データから完全に除外する。

---

## Phase 4：ローカル AI の端末内蔵（完全オフライン）＆ ネイティブ化（PWA版実装済み・ネイティブ版は将来拡張）

同じ `AiConversationClient` インターフェースに `LocalAiClient` を追加し、クラウド API・自宅 AI・端末内 AI を切り替えられるようにします。

### 4-1. ブラウザ PWA 内蔵 AI（WebGPU / WASM）
- 音声認識：小型 **Whisper（Transformers.js）**
- 会話生成：**WebLLM / MediaPipe LLM / Chrome Built-in AI（Gemini Nano）**
- 想定されるトレードオフ：初回モデルダウンロード容量（1.5〜3GB 規模）、Android 端末のメモリ制限・発熱、音声からの細かな発音矯正精度はクラウド音声ネイティブモデルに及ばない点。

### 4-2. React Native（Expo）によるネイティブアプリ化（任意）
- 既存の `src/core/`・`src/ports/` を流用し、アダプター層のみ差し替える。
- Android **AICore（Gemini Nano）** や `whisper.cpp` / `llama.cpp` により、ブラウザより安定したオフライン推論とバックグラウンドでの定時ローカル通知を実現する。

---

## 実装順の目安

| フェーズ | 主なテーマ | 外部設定 |
| :--- | :--- | :--- |
| **Phase 1** | 科学的復習（FSRS）＋学習記録の見える化 | 不要 |
| **Phase 2** | マルチ AI プロバイダ対応 ＋ Tailscale 自宅 AI 接続 | 任意（利用時のみ） |
| **Phase 3** | Google Drive 同期（ローカル優先・API キー除外） | Google OAuth クライアント ID |
| **Phase 4** | ローカル AI 内蔵 ＋ 必要に応じたネイティブ化 | 不要 |
