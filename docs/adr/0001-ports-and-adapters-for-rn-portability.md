# ADR-0001: React Native 移行を見据えた Ports & Adapters 採用と境界テスト

- **状態**: Accepted
- **日付**: 2026-12-26

## 背景（Context）
最初はスマートフォンブラウザからすぐ使える PWA として開発しつつも、将来的にオフライン推論の安定化や OS 標準ローカル通知を目的に React Native（Expo）へ移行できる余地を残したかった。一方で、UI やブラウザ API がビジネスロジックへ混入すると、後からの移植コストが急増する。

## 決定（Decision）
- プロジェクトを `src/core/`（純粋 TypeScript）、`src/ports/`（抽象インターフェース）、`src/adapters/web/`（ブラウザ実装）、`src/ui/`（React 画面）の **Ports & Adapters（ヘキサゴナル）構成** にする。
- [architecture.test.ts](../../src/core/__tests__/architecture.test.ts) を単体テストに組み込み、`src/core/` および `src/ports/`（`__tests__/` 除外）での `react` / `react-dom` / `adapters/` / `ui/` インポートと、ブラウザグローバル語（コメント内含む）の混入を自動検出してビルドを落とす。

## 検討した代替案（Alternatives Considered）
- **通常の React SPA 構成（ロジックを hooks / components に集約）**: 初期実装は速いが、React Native 移植時に会話ステートマシンや FSRS・バックアップ処理を書き直す必要が生じるため不採用。
- **モノレポ構成で最初から Web / RN パッケージ分割**: 個人開発の初期段階ではビルド設定が複雑化しすぎるため不採用。

## 影響・トレードオフ（Consequences）
- **良い点**: ブラウザなしで高速な単体テスト（Vitest）が可能になり、将来は `src/adapters/native/` と UI 層の差し替えだけで移植できる。
- **制約**: `src/core/` 内のコメントであっても `window` や `document` 等の単語を書けないため、テスト違反時は表現を言い換える必要がある。
