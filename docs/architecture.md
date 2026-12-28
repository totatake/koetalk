# LingoPace アーキテクチャ設計書

- **対象バージョン**: `v0.16.0`（Service Worker キャッシュ `lingopace-shell-v16`）
- **最終更新**: 2026-12-28

---

## 1. 全体構成（Ports & Adapters / ヘキサゴナル設計）

LingoPace は、ビジネスロジック（`src/core/`）とプラットフォーム入出力（`src/ports/`・`src/adapters/`）を明確に分離しています。これにより、現在の静的 PWA 構成を保ちながら、将来 React Native（Expo）アプリへ移行する際もコアロジックをそのまま再利用できます。

```mermaid
flowchart TD
  UI["UI Layer (src/ui/ & src/App.tsx) - React + Vanilla CSS"]
  Core["Core Domain (src/core/) - Pure TypeScript"]
  Ports["Ports (src/ports/) - Interfaces"]
  Web["Web Adapters (src/adapters/web/) - PWA / Browser"]
  Native["Future: Native Adapters (adapters/native/) - React Native / Expo"]

  UI --> Core
  UI --> Ports
  Core --> Ports
  Web -. implements .-> Ports
  Native -. implements .-> Ports
```

### 自動境界チェック
[architecture.test.ts](../src/core/__tests__/architecture.test.ts) により、`src/core/` および `src/ports/`（`__tests__/` 除外）に以下が含まれていないことをテスト時に自動検証しています。
- 禁止インポート: `react`, `react-dom`, `adapters/`, `ui/`
- 禁止グローバル語（コメント内含む）: `window`, `document`, `navigator`, `indexedDB`, `MediaRecorder`, `speechSynthesis`

---

## 2. ポート契約とアダプター対応表

| ポート（`src/ports/`） | 主な責務 | Web 実装（`src/adapters/web/`） | 将来のネイティブ置換候補 |
| :--- | :--- | :--- | :--- |
| [Storage.ts](../src/ports/Storage.ts) | フレーズ・履歴・自作シナリオ・設定の CRUD | [IndexedDbStorage.ts](../src/adapters/web/IndexedDbStorage.ts)（`localStorage` フォールバック付き） | `expo-sqlite` / AsyncStorage |
| [AudioRecorder.ts](../src/ports/AudioRecorder.ts) | マイク録音・音量レベル通知・停止/破棄 | [WebRecorder.ts](../src/adapters/web/WebRecorder.ts)（`MediaRecorder` + Web Audio RMS） | `expo-audio` / `expo-av` |
| [AudioPlayer.ts](../src/ports/AudioPlayer.ts) | 音声データ再生・テキスト読み上げ・速度指定 | [WebPlayer.ts](../src/adapters/web/WebPlayer.ts)（HTML5 Audio + `speechSynthesis`） | `expo-audio` / `expo-speech` |
| [LocalAi.ts](../src/ports/LocalAi.ts) | 端末内 AI の可用性確認・準備・推論 | [WebLocalAiRuntime.ts](../src/adapters/web/WebLocalAiRuntime.ts)（Built-in AI / WebGPU 検出） | Android AICore / `llama.cpp` |
| [SpeechRecognizer.ts](../src/ports/SpeechRecognizer.ts) | ブラウザ/OS 側の音声認識 | [WebSpeechRecognizer.ts](../src/adapters/web/WebSpeechRecognizer.ts) | OS Speech Recognition / `whisper.cpp` |

※Google OAuth ポップアップ認証のみ Web 固有ヘルパー [GoogleIdentityAuth.ts](../src/adapters/web/GoogleIdentityAuth.ts) に隔離し、同期プロトコル本体は純粋な [driveSync.ts](../src/core/sync/driveSync.ts) に配置しています。

---

## 3. コアドメインモジュール構成（`src/core/`）

| ディレクトリ / ファイル | 主な責務 |
| :--- | :--- |
| `ai/` | `clientFactory`（5 プロバイダ + デモ切替）、`openAiClient`（OpenAI / 互換・Tailscale）、`claudeClient`、`localAiClient`、`ttsSynthesizer`（PCM16→WAV・LRU キャッシュ）、`responseNormalizer`、`audioUtils` |
| `analytics/` | `analytics`（ストリーク・90 日ヒートマップ・週次推移・苦手発音集計）、`calendar`（月間学習＆FSRS 復習予定グリッド） |
| `audio/` | `vadSilenceDetector`（ハンズフリー通話用の純粋 VAD 無音検知ステートマシン） |
| `backup/` | `backup`（秘匿項目除外・`lingopace-backup` / 旧 `koetalk-backup` 両対応・`explicitPreferences` 抽出・時系列バッチマージ） |
| `conversation/` | `stateMachine`（ロールプレイ⇄コーチモード遷移・巻き戻し・反復練習・ミッション単調増加）、`sessionSummary`（ミッション一覧と終了時 3 点まとめ）、`adaptiveContext`（FSRS 要復習＋苦手発音のプロンプト注入） |
| `gemini/` | `client`（REST クライアント・MIME 正規化・プロキシフォールバック）、`prompts`、`schema`（Structured Outputs）、`demoClient` |
| `phrasebook/` | `fsrs`（安定性・難易度・記憶保持率の計算とレガシー移行）、`phrasebook`（重複排除・3 問復習キュー・評価反映） |
| `pronunciation/` | `wordMatch`（ウォームアップ音読の単語一致ハイライト判定） |
| `scenarios/` | `scenarios`（既製 19 シナリオ & 初期サンプルフレーズ）、`scenarioGenerator`（1 行シナリオ生成）、`patternDrill`（30 秒 5 連発パターン生成） |
| `sync/` | `driveSync`（Google Drive `drive.appdata` / `drive.file` 差分マージ同期・旧ファイル名フォールバック） |
| `types.ts` / `version.ts` | 共通データ型定義、`DEFAULT_SETTINGS`、`APP_VERSION` / `SW_CACHE_VERSION` |

---

## 4. 主要データフロー

### 4-1. 音声ロールプレイ・コーチモード・自動循環ループ

```mermaid
sequenceDiagram
  participant User as ユーザー
  participant UI as RoleplayScreen
  participant Rec as AudioRecorder
  participant Core as StateMachine / ClientFactory
  participant AI as AI Provider (Gemini等)
  participant TTS as AiTtsSynthesizer / WebPlayer
  participant DB as IndexedDbStorage

  User->>UI: 録音開始（長押し / タップ / ハンズフリーVAD）
  UI->>Rec: start(onLevel)
  Rec-->>UI: RecordedAudio (Base64 + MIME)
  UI->>Core: adaptiveContext + 履歴 + 音声を送信
  Core->>AI: Structured JSON リクエスト
  AI-->>Core: mode / userTranscript / aiMessage / feedback / missions
  Core-->>UI: 正規化レスポンス反映
  opt 日本語ヘルプ（mode = coach）
    UI->>DB: extractedPhrase をフレーズ帳へ保存
  end
  UI->>TTS: aiMessage 再生（キャッシュ優先 / 失敗時は標準音声）
  User->>UI: セッション終了
  UI->>DB: SessionRecord 保存（生音声・一時スナップショットは除外）
```

### 4-2. 高音質 AI TTS とフォールバック
- [ttsSynthesizer.ts](../src/core/ai/ttsSynthesizer.ts) は、Gemini TTS（`gemini-2.5-flash-preview-tts`）が返す生 PCM16 音声に 44 バイトの RIFF/WAVE ヘッダーを付与（`wrapPcm16AsWavBase64`）して HTML5 Audio で再生可能にします。
- OpenAI / OpenAI 互換エンドポイント（`/audio/speech`）も同じインターフェースで扱います。
- 英語テキストの合成結果はメモリ上の LRU キャッシュ（最大 30 件）に保持し、`1.0x` / `0.75x` 再生で再利用します。
- 日本語テキスト・未設定時・通信エラー時はユーザー操作を止めず、自動的にブラウザ標準 `speechSynthesis` へ切り替えます。

### 4-3. 異バージョン複数 JSON マージ & Google Drive 同期
- [backup.ts](../src/core/backup/backup.ts) の `parseBackupJson` は `lingopace-backup` と旧 `koetalk-backup` の両方を受け付け、正規化後に `explicitPreferences`（実際にファイルに記載された非秘匿項目のみ）を返します。
- `mergeBackupBatch` は複数ファイルを `exportedAt` 昇順で統合します（フレーズは正規化英文キーで照合し復習記録が新しい側を優先、`createdAt` は最古を維持。履歴・自作シナリオは ID で重複排除）。
- 既定では端末設定を変更せず、ユーザーが「設定も反映する」を ON にした場合のみ `explicitPreferences` を適用します。API キー等の 6 項目は常に保護されます。
- Google Drive 同期は同じマージ関数を再利用し、`lingopace-sync.json` を優先参照しつつ、存在しない場合は旧 `koetalk-sync.json` へフォールバックします。

---

## 5. 永続化設計（IndexedDB）& PWA キャッシュ戦略

### IndexedDB スキーマ（`DB_NAME = 'koetalk_db'`, `DB_VERSION = 2`）
※同一オリジン（`https://totatake.github.io`）でリネーム前のデータをそのまま引き継ぐため、DB 名とフォールバックキー名は意図的に旧名のまま維持しています。

| Object Store | Key Path | 保存内容 | `localStorage` フォールバックキー |
| :--- | :--- | :--- | :--- |
| `phrases` | `id` | `PhraseItem`（FSRS 状態含む） | `koetalk_fallback_phrases_v1` |
| `sessions` | `id` | `SessionRecord`（生音声・一時スナップショット除外） | `koetalk_fallback_sessions_v1` |
| `custom_scenarios` | `id` | `Scenario`（`isCustom: true`） | `koetalk_fallback_custom_scenarios_v1` |
| `settings` | 固定キー `app_settings` | `AppSettings`（端末ローカル API キー含む） | `koetalk_fallback_settings_v1` |

**永続化しない一時データ**: 録音した生音声データ（メモリ上の自己再生用）、Google Drive OAuth アクセストークン（メモリ内のみ）、TTS 音声キャッシュ（LRU 30 件・メモリ内のみ）、ターン巻き戻し用スナップショット。

### Service Worker キャッシュ戦略（[sw.js](../public/sw.js)）
- キャッシュ名: `lingopace-shell-v16`（[version.test.ts](../src/core/__tests__/version.test.ts) で `package.json`・`src/core/version.ts` と一致強制）
- 外部オリジン通信および `/api/` パス: キャッシュせずスルー
- HTML ナビゲーション（`request.mode === 'navigate'`）: Network-first（オフライン時はキャッシュへフォールバック）
- 同一オリジン静的アセット: Stale-while-revalidate

---

## 6. 将来の React Native（Expo）移行ガイドライン
- **そのまま流用**: `src/core/` 全体、`src/ports/` 全体
- **差し替え・新規実装**:
  - `src/adapters/native/` に上記 5 ポートのネイティブ実装を作成
  - `src/ui/` を React Native コンポーネントに置き換え、DI コンテキスト（`AppContext` 相当）で注入
  - 定期復習リマインドはサーバーレス原則を維持したまま、端末内ローカル通知のみで実装可能

---

## 7. 関連ドキュメント
- [requirements.md](./requirements.md) — 要件定義書
- [ADR 一覧](./adr/README.md) — 設計判断の記録
- [README.md](../README.md) — プロジェクト概要
- [ROADMAP.md](../ROADMAP.md) — 将来構想
- [CHANGELOG.md](../CHANGELOG.md) — 変更履歴
