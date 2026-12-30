# LingoPace — 挫折しない初心者向け AI 英会話 PWA

発話量重視の 3 ステップ UX と、**完全ローカル保存（IndexedDB）**・**Ports & Adapters 設計**を備えた AI 英会話 Web アプリ（PWA）です。  
将来的に React Native（Expo）へ移行するときも、ビジネスロジック（`src/core/`）とポート契約（`src/ports/`）をそのまま再利用できます。

- **ライブアプリ**: https://totatake.github.io/lingopace/ （旧名: KoeTalk）
- **現在バージョン**: `v0.23.0`（Service Worker キャッシュ `v27`）
- **使い方ガイド**: **[ユーザーマニュアル（docs/user-manual.md）](./docs/user-manual.md)**

---

## 主な特徴

### 3 ステップ UX
1. **Step 1：音読ウォームアップ & 30 秒パターン 5 連発**  
   既製 19 シナリオ（日常・旅行・ビジネス・フリートーク）と自作シナリオごとに、定番フレーズ音読（通常 / `0.75x`・自己録音チェック）および 1 つの型を単語差替で連続発話する瞬発ドリル（「英文を隠して即答」トグル・30 秒カウントダウンバー付き）を提供します。
2. **Step 2：日本語ヘルプ付きロールプレイ**  
   - 録音入力は **長押し (Hold)**・**タップ切替 (Toggle)**・**ハンズフリー (VAD 自動無音検知)** の 3 方式に対応（テキスト入力フォールバックあり）。
   - 英語が出てこないときは **日本語のまま話して OK**。AI が自動的に **コーチモード** へ切り替わり、「簡単な表現」「自然な表現」の 2 案を提示してリピート復帰を促します。
   - **言い直し（ターン巻き戻し）・反復練習モード**、**瞬発チャレンジ（ヒント 3 秒遅延・1 秒つなぎ言葉チップ）**、**英語字幕の表示/再非表示切替**、**ミッションチェックリスト**、終了時の **「今日の学び 3 点まとめ」＆平均反応スピード**、**認識結果の忠実表示・自己再生・発音矯正** を搭載。
   - 日本語 1 行入力からの **自分専用カスタムシナリオ生成** と、履歴・復習連動の **今日のおすすめ**（ホーム画面）にも対応。
3. **Step 3：FSRS 3 分復習 & アプリ内学習カレンダー**  
   コーチモードで詰まった表現やリアクション返答を蓄積し、科学的間隔反復アルゴリズム（**FSRS**）で最適な復習間隔を算出します。復習時は **「英訳」** と **「リアクション返答（相手の発言枠＋英語音声再生）」** をバッジと案内文で明確に区別し、反応秒数も計測します。  
   アプリ内の月間カレンダー・1 日目標バー・90 日ヒートマップに加え、**苦手な発音トップ 5 からの専用発音ドリル**、**履歴からの AI 学習提案＆派生ロールプレイ候補**も備えています。

### 瞬発力トレーニング & オンデマンド解説・AI 質問 & 表現メンテナンス
- **瞬発力トレーニング（1〜2 分）**: フレーズ帳の **ノンストップ即答リレー**（3 秒 / 5 秒・ループ・API 不要）、字幕なし英語音声への **英語 3 秒リアクション（5 連発）**、同じお題を `45秒 → 30秒 → 20秒` で話し切る **圧縮トーク（録音聞き比べ・WPM 計測）**。
- **「解説・AI 質問」ボトムシート（`SentenceTutorSheet`）**: ロールプレイ・ウォームアップ・3 分復習・フレーズ帳・3 秒リアクション振り返り・学習提案の各英文からオンデマンドで開けます。チャンク分解・文法・語順・ニュアンス・言い換え提案（端末 LRU キャッシュ 60 件）と、文脈自動付与の **クイック質問＆自由質問 Q&A**、回答内表現の音声再生・フレーズ帳保存に対応。
- **表現メンテナンス（選択式 AI 校正）**: 軽いモデルやオフラインで貯めた **保存フレーズ**・**自作シーン** を後から強いモデルでまとめて点検し、おすすめ度の高い修正（高／中）だけを選択式で更新できます。FSRS 復習履歴や過去の会話履歴との紐づけを維持し、バックアップ・Google Drive 同期でも `id` 照合・`contentUpdatedAt` 優先で重複復活を防ぎます。

### マルチ AI プロバイダ & 高音質 AI TTS
- **対応プロバイダ**: Gemini / OpenAI / OpenAI 互換（Tailscale `serve` 経由の自宅 AI・Groq・OpenRouter 等）/ Anthropic Claude / 端末内蔵 AI（Gemini Nano 等）/ API キー不要のデモモード
- **読み上げ音声**: ブラウザ標準音声（任意の話し始め音割れ対策オプション付き）に加え、設定 1 項目で高音質 AI 音声（Gemini TTS / OpenAI 互換 `/audio/speech`、再利用 `<audio>` によるピッチ保持再生、LRU 30 件キャッシュ、失敗時自動フォールバック）を選択可能

---

## プライバシー・ローカルファースト設計

- **データはすべて端末内保存**: フレーズ帳・会話履歴・自作シナリオ・設定（API キー含む）は端末の **IndexedDB**（`koetalk_db`・旧名互換維持）のみに保存します。バックエンド DB や外部トラッキングは一切使用しません。
- **バックアップ（保存・リストア）とマージ同期の明確な分離**: スナップショットを丸ごと置き換え復元する **リストア**（2 段階確認・プレビュー付き）と、削除記録（軽量トゥームストーン）を反映して統合する **Google Drive 双方向同期／複数 JSON マージ** を分けて提供します（旧 `koetalk-backup` 形式互換・端末初期化時の全削除は Drive へ非伝播）。
- **秘匿情報の完全除外**: すべての API キー・Google Drive クライアント ID・最終同期時刻・生音声データはバックアップ JSON および Google Drive 同期（`drive.appdata` / `drive.file`、詳細内に確認付き Drive 上書きあり）に一切含まれません。
- **BYOK（Bring Your Own Key）**: ご自身の API キーを端末内に入力して利用する方式です。キーをコードやリポジトリに含める必要はありません。

---

## ドキュメント

- **[ユーザーマニュアル（docs/user-manual.md）](./docs/user-manual.md)** — PWA 追加・設定・学習メニュー・解説シート・表現メンテナンス・バックアップ同期・FAQ
- [要件定義書（docs/requirements.md）](./docs/requirements.md) — 機能要件（FR-01〜12）・非機能要件（NFR-01〜06）
- [アーキテクチャ設計書（docs/architecture.md）](./docs/architecture.md) — Ports & Adapters 構成・データフロー・永続化・PWA 戦略
- [ADR 一覧（docs/adr/README.md）](./docs/adr/README.md) — 設計判断の記録（ADR-0001〜0007）
- [ロードマップ（ROADMAP.md）](./ROADMAP.md) — Phase 1〜10 の構成と引き算の原則
- [変更履歴（CHANGELOG.md）](./CHANGELOG.md) — リリース履歴

---

## ディレクトリ構成（Ports & Adapters）

```text
docs/
├── user-manual.md         # 初心者向けユーザーマニュアル
├── requirements.md        # 要件定義書
├── architecture.md        # アーキテクチャ設計書
└── adr/                   # Architecture Decision Records（ADR-0001〜0007）

src/
├── core/                  # 純粋な TypeScript（React・ブラウザ API 非依存）
│   ├── ai/                # マルチプロバイダ・TTS（PCM16→WAV/LRU）・正規化・STT ユーティリティ
│   ├── analytics/         # 学習統計（ヒートマップ・苦手発音）・月間カレンダー・学習提案生成
│   ├── audio/             # ハンズフリー VAD 無音検知ステートマシン
│   ├── backup/            # JSON 保存/リストア・異バージョン複数ファイルマージ・削除トゥームストーン（tombstones.ts）
│   ├── conversation/      # ステートマシン（巻き戻し・反復）・ミッション＆反応速度まとめ・自動循環
│   ├── gemini/            # Gemini REST クライアント・プロンプト・JSON スキーマ・デモ実装
│   ├── maintenance/       # 保存フレーズ・自作シーンの選択式 AI 表現校正ロジック
│   ├── phrasebook/        # FSRS 間隔反復・フレーズ帳重複排除・英訳/リアクション判別・復習キュー
│   ├── pronunciation/     # 音読単語一致判定・苦手発音トップ 5 専用ドリル生成
│   ├── scenarios/         # 既製 19 シナリオ・1 行シナリオ生成・パターン反復・履歴ベースおすすめ
│   ├── spontaneity/       # 反応速度指標・即答リレー・英語 3 秒リアクション・45→30→20 秒圧縮トーク
│   ├── sync/              # Google Drive 双方向マージ（削除伝播）・上書きアップロード
│   ├── tutor/             # オンデマンド解説（チャンク/文法/ニュアンス）・文脈付き AI 質問コア
│   ├── types.ts           # 共通データ型・DEFAULT_SETTINGS
│   ├── version.ts         # アプリバージョン・SW キャッシュバージョン定義
│   └── __tests__/         # 単体テスト + 境界テスト（architecture.test.ts）+ バージョン同期テスト
├── ports/                 # プラットフォーム依存機能のインターフェース
│   ├── AudioPlayer.ts
│   ├── AudioRecorder.ts
│   ├── LocalAi.ts
│   ├── SpeechRecognizer.ts
│   └── Storage.ts
├── adapters/web/          # PWA / ブラウザ向け実装（将来 adapters/native/ を追加可能）
│   ├── GoogleIdentityAuth.ts
│   ├── IndexedDbStorage.ts
│   ├── WebLocalAiRuntime.ts
│   ├── WebPlayer.ts
│   ├── WebRecorder.ts
│   └── WebSpeechRecognizer.ts
├── styles/                # Vanilla CSS デザイントークン & グローバルスタイル
└── ui/                    # React コンポーネント（共通 SentenceTutorSheet 等）・画面・DI コンテキスト
```

---

## 開発・検証コマンド

```bash
npm install      # 依存パッケージのインストール
npm run dev      # 開発サーバー起動（ローカルでは /api/gemini プロキシを有効化）
npm run lint     # Oxlint 静的解析
npm test         # Vitest 単体テスト実行（境界・バージョン同期テスト含む）
npm run build    # TypeScript 型チェック & 本番ビルド（dist/）
```

> **CI/CD**: Pull Request 時は `.github/workflows/ci.yml` で lint / test / build を自動実行し、`main` への push 時は `.github/workflows/deploy-pages.yml` で検証のうえ GitHub Pages へ自動デプロイします。  
> **補足**: `base: './'` と相対パス設定によりサブパス配信に対応しています。旧 URL（`/koetalk/`）からは自動転送されないため、新 URL https://totatake.github.io/lingopace/ をご利用ください。
