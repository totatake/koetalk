# LingoPace — 挫折しない初心者向け AI 英会話 PWA

発話量重視の 3 ステップ UX と、**完全ローカル保存（IndexedDB）**・**Ports & Adapters 設計**を備えた AI 英会話 Web アプリ（PWA）です。  
将来的に React Native（Expo）へ移行するときも、ビジネスロジックと Gemini 連携コードをそのまま再利用できる構成になっています。

---

## 主な特徴（3 ステップ UX）

1. **Step 1：音読ウォームアップ**  
   シチュエーションごとに定番フレーズを 3〜4 個提示。お手本音声（通常 / `0.75x`）を聞いて声に出すだけの準備ステップで、会話開始のハードルを下げます。
2. **Step 2：日本語ヘルプ付きロールプレイ（Push-to-Talk）**  
   - 押している間だけ録音（長押し / タップ切替・キーボード入力フォールバック対応）。
   - 英語が出てこないときは **日本語のまま話して（または入力して）OK**。AI が自動的に **コーチモード** へ切り替わり、「簡単な表現」「自然な表現」の 2 案を提示してリピートを促します。
   - 回答ヒントチップ（タップで発音再生）、文法・言い換えフィードバック、字幕ブラー切替、日本語訳切替、音声速度調整を搭載。
3. **Step 3：詰まった表現だけの「3分復習」**  
   コーチモードを使った表現や保存した表現を端末内に自動蓄積し、間隔反復（SRS）で次回 3 問だけ瞬発リトライできます。

---

## プライバシーとローカルファースト設計

- **データはすべて端末内保存**: フレーズ帳・会話履歴・設定（APIキー含む）はブラウザの **IndexedDB** のみに保存されます（バックエンド DB や外部トラッキングは一切使用しません）。
- **バックアップ / 復元（JSON）**: 設定画面からフレーズ帳・会話履歴・表示設定を JSON ファイルとして書き出し／復元できます。重複は自動でマージされます。  
  **Gemini API キーは安全のためバックアップ JSON には含まれません。**
- **デモモード対応**: API キー未設定の状態でも、コーチモード・リピート復帰・3分復習を一通り体験できます。
- **音声パイプライン**: `MediaRecorder` で録音した音声（Base64 + 正規化 MIME タイプ）を Gemini API へ直接送信し、Structured Outputs（JSON スキーマ固定）で文字起こし・モード判定・返答・添削・抽出フレーズを 1 リクエストで取得します。

---

## アーキテクチャ（Ports & Adapters）

```text
src/
├── core/                  # 純粋な TypeScript（React・ブラウザ API 非依存）
│   ├── backup/            # JSON バックアップ生成・検証・マージ
│   ├── conversation/      # ロールプレイ ⇄ コーチモード ステートマシン
│   ├── gemini/            # Gemini REST クライアント・プロンプト・JSON スキーマ・デモ実装
│   ├── phrasebook/        # 重複排除・3 問復習キュー・間隔反復（SRS）
│   ├── scenarios/         # 日常初級中心のシナリオ定義
│   └── __tests__/         # 単体テスト + 依存境界テスト（architecture.test.ts）
├── ports/                 # プラットフォーム依存機能のインターフェース
│   ├── AudioRecorder.ts
│   ├── AudioPlayer.ts
│   └── Storage.ts
├── adapters/web/          # PWA / ブラウザ向け実装（将来 adapters/native/ を追加可能）
│   ├── WebRecorder.ts
│   ├── WebPlayer.ts
│   └── IndexedDbStorage.ts
├── styles/                # Vanilla CSS デザイントークン & グローバルスタイル
└── ui/                    # React コンポーネント・画面・DI コンテキスト
```

`src/core/__tests__/architecture.test.ts` で、`src/core/` と `src/ports/` に React やブラウザグローバルへの依存が混入していないことを自動検証しています。

---

## 開発・検証コマンド

```bash
npm install      # 依存パッケージのインストール
npm run dev      # 開発サーバー起動（ローカルでは /api/gemini プロキシを有効化）
npm test         # Vitest 単体テスト実行
npm run lint     # Oxlint 静的解析
npm run build    # TypeScript 型チェック & 本番ビルド（dist/）
```

> **補足**: 静的サイト（GitHub Pages / Cloudflare Pages 等）へデプロイした場合は `base: './'` と相対パス設定によりそのままサブパス配信にも対応し、ブラウザから Gemini API へ直接通信します（ローカル開発時のみ Vite の `/api/gemini` プロキシを優先します）。  
> **APIキーの扱い**: 本アプリは BYOK（自分の API キーを端末内に入力して利用する）方式です。API キーをコードやリポジトリに含める必要はありません。
