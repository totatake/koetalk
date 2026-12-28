# Architecture Decision Records（ADR）

LingoPace における重要な技術・設計判断の記録一覧です。  
各 ADR は「背景（Context）」「決定（Decision）」「検討した代替案（Alternatives Considered）」「影響・トレードオフ（Consequences）」の形式で簡潔にまとめています。

| No. | タイトル | 状態 | 日付 |
| :--- | :--- | :--- | :--- |
| [0001](./0001-ports-and-adapters-for-rn-portability.md) | React Native 移行を見据えた Ports & Adapters 採用と境界テスト | Accepted | 2026-12-26 |
| [0002](./0002-local-first-indexeddb-and-byok-static-pwa.md) | 静的 GitHub Pages 配信・完全ローカル保存（IndexedDB）・BYOK 構成 | Accepted | 2026-12-26 |
| [0003](./0003-multi-provider-ai-and-tailscale-serve.md) | マルチ AI プロバイダ抽象化と Tailscale serve による自宅 AI 接続 | Accepted | 2026-12-27 |
| [0004](./0004-fsrs-spaced-repetition-and-in-app-calendar.md) | FSRS 間隔反復の採用とアプリ内学習カレンダーへの一本化 | Accepted | 2026-12-27 |
| [0005](./0005-ai-tts-pcm16-wav-wrapper-and-fallback.md) | AI TTS の PCM16→WAV 変換・LRU キャッシュ・標準音声フォールバック | Accepted | 2026-12-27 |
| [0006](./0006-cross-version-union-merge-backup.md) | 異バージョン複数 JSON の和集合マージと設定項目オプトイン反映 | Accepted | 2026-12-28 |
| [0007](./0007-rebrand-to-lingopace-with-storage-compatibility.md) | 既存データ互換を維持したままの KoeTalk → LingoPace リブランド | Accepted | 2026-12-28 |
