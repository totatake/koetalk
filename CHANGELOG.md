# Changelog

LingoPace（旧名: KoeTalk）の主な変更履歴です。詳細は `git log` を参照してください。

## v0.18.1（2026-12-28）
- 高音質 AI 音声で再生速度を変えると音のピッチが変わってしまう問題を修正：優先再生を `AudioBufferSourceNode` から事前アンロック済みの再利用 `HTMLAudioElement`（`preservesPitch = true`・`Blob` URL）へ切り替え、速度変更時（`0.75x` / `0.9x` / `0.95x` / `1.15x`）でも自然な音程を保つように改善。
- `HTMLAudioElement` が再生できない場合のフォールバックとして `AudioContext`（`resume` 250ms タイムアウト付き）→ ブラウザ標準音声の順序を維持。

## v0.18.0（2026-12-28）
- 高音質 AI 音声で「お手本を聞く」押下時に無音になる問題へ対応：アンロック済み `AudioContext`（`decodeAudioData` + `AudioBufferSourceNode`）再生を優先し、失敗・自動再生ブロック時は `<audio>` → ブラウザ標準音声へ確実にフォールバックするよう改善。
- Gemini TTS モデルを `gemini-3.8-flash-lite-tts` へ更新（404 時は `gemini-2.5-flash-preview-tts` へ自動フォールバック、ネイティブ WAV はそのまま再生）、8 秒タイムアウト（`AbortController`）、同一文の同時リクエスト統合を追加。
- ウォームアップの「お手本を聞く」と設定画面の「試聴する」ボタンに「準備中...」表示を追加。

## v0.17.0（2026-12-28）
- 無料の標準音声（SpeechSynthesis）で話し始めが乱れる端末向けの任意ワークアラウンド「話し始めの音割れ対策（無音プリウォーム）」（`ttsAudioPrewarm`、初期値 OFF）を設定画面に追加。すぐ下で「試聴する」ボタンにより OFF / ON の聞き比べが可能。
- `WebPlayer` の標準音声再生を安定化：再生中・待機中のときのみ `cancel()`（＋80ms 待機）、`localService` ローカル音声優先、`voiceschanged` キャッシュ、再生中 `utterance` の強参照保持。

## v0.16.0（2026-12-28）
- アプリ名・HTML タイトル・PWA マニフェスト・GitHub リポジトリ・公開 URL を **KoeTalk** から **LingoPace**（`totatake/lingopace` / `https://totatake.github.io/lingopace/`）へ変更（`e4174f4`）。
- 既存データ互換のため IndexedDB 名（`koetalk_db`）とフォールバックキーを維持し、旧 `koetalk-backup` JSON および Google Drive `koetalk-sync.json` の読み込みフォールバックを実装（ADR-0007）。
- Service Worker キャッシュ名を `lingopace-shell-v16` へ更新。

## v0.15.0（2026-12-28）
- 異環境・異バージョンの複数バックアップ JSON の一括選択・時系列和集合マージに対応（`6ace851`）。
- `parseBackupJson` に `explicitPreferences` を追加し、既定では現在の端末設定を維持しつつ、トグル ON 時も JSON に明示記載された項目のみ適用（API キー等の 6 項目は常に保護）。
- フレーズ統合の優先順位を最新復習記録側へ統一し、`createdAt` は最古日時を保持。書き出し JSON に参考メタ情報 `appVersion` を付与。

## v0.14.0（2026-12-27）— Phase 5 完了
- **Phase 5-5**（`8f5af3e`）: ハンズフリー通話モード（VAD 自動無音検知）とウォームアップ「30 秒パターン 5 連発」ドリルを追加。
- **Phase 5-4**（`badc1d3`）: FSRS 要復習フレーズと苦手発音傾向をロールプレイのシステムプロンプトへ裏側自動注入。
- **Phase 5-3**（`032d099`）: ロールプレイのミッションチェックリストとセッション終了時「今日の学び 3 点まとめ」を追加。
- **Phase 5-2**（`394fe4f`）: 日本語 1 行からのカスタムシナリオ生成・ローカル保存・バックアップ対応（IndexedDB `DB_VERSION = 2`）。
- **Phase 5-1**（`1e5f3bd`）: 高音質 AI TTS オプション（Gemini TTS PCM16→WAV 変換・OpenAI 互換 `/audio/speech`・LRU 30 件キャッシュ・標準音声フォールバック）を追加。

## v0.13.0（2026-12-27）
- ロールプレイの英語字幕を一度表示した後でも再非表示にできるよう改善し、ホーム画面・設定画面にバージョン表示（`v0.13.0`）を追加（`2ef8a6e`）。
- ロールプレイのターン言い直し（巻き戻し）・反復練習モード・同じシーンの最初から練習機能を追加（`9f16d10`）。

## Phases 1〜4（2026-12-26 〜 2026-12-27）
- Google カレンダー書き出しを廃止し、アプリ内学習カレンダー・1 日目標学習時間トラッカーへ移行（`acde7c9`）。
- **Phase 4**（`bd14686`）: 端末内蔵 AI ランタイムとオフラインコーチフォールバックを追加。
- **Phase 3**（`d021855`）: Google Drive ローカル優先同期（`drive.appdata` / `drive.file`、API キー完全除外）を追加。
- **Phase 2**（`9013655`）: マルチ AI プロバイダ（OpenAI / OpenAI 互換・Tailscale 自宅 AI / Anthropic Claude）に対応。
- **Phase 1**（`1550a3c`）: FSRS 間隔反復アルゴリズムと学習統計ダッシュボードを追加。

## Initial Release & UX 改善（2026-12-26）
- 録音状態変化で録音ボタン位置がずれない固定高さ 3 段ドック構造へ改善（`23c9c29`）。
- Android 長押し時の文字選択抑止と入力モードクイック切替を追加（`a22d9e0`）。
- 旅行・ビジネス・フリートークのシナリオ拡充、レベル絞り込み、ランダム選択を追加（`85393f8`）。
- 音声認識結果の忠実表示・自己音声再生・発音矯正フィードバックを追加（`d02721a`）。
- 初版 PWA 公開（`5204a82`）: Ports & Adapters 構成、3 ステップ UX、IndexedDB ローカル保存、JSON バックアップ・復元。
