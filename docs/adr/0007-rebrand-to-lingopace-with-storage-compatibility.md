# ADR-0007: 既存データ互換を維持したままの KoeTalk → LingoPace リブランド

- **状態**: Accepted
- **日付**: 2026-12-28

## 背景（Context）
公開後に既存の別アプリと名称が衝突することが判明したため、アプリ名・GitHub リポジトリ名・公開 URL・Antigravity プロジェクト名を衝突のない **LingoPace**（`lingopace`）へ変更する必要が生じた。その際、既存端末の IndexedDB データ・過去のバックアップ JSON・既存の Google Drive 同期ファイルを失わないことが最優先だった。

## 決定（Decision）
- 画面表記・HTML タイトル・PWA マニフェスト・`package.json`・Service Worker キャッシュ（`lingopace-shell-v16`）・GitHub リポジトリ（`totatake/lingopace`）・公開 URL（`https://totatake.github.io/lingopace/`）を **LingoPace** へ統一する。
- **IndexedDB 名（`koetalk_db`）および `localStorage` フォールバックキーは変更しない**（GitHub Pages が同一オリジン `https://totatake.github.io` のため、データ移行処理なしでそのまま引き継げる）。
- バックアップ JSON は新規書き出しを `lingopace-backup` としつつ、読み込み時は旧 `koetalk-backup` も受け入れて正規化する。
- Google Drive 同期は `lingopace-sync.json` を優先しつつ、存在しない場合は旧 `koetalk-sync.json` を自動参照する。

## 検討した代替案（Alternatives Considered）
- **IndexedDB 名ごと `lingopace_db` へ変更して初回起動マイグレーション**: コードが増え、アップグレード失敗時のデータ消失リスクが生じるため不採用。
- **旧 `koetalk-backup` を切り捨てる**: 過去バックアップからの復元が壊れるため不採用。

## 影響・トレードオフ（Consequences）
- **良い点**: 既存利用者のデータ・バックアップ・Drive 同期ファイルがそのまま使える。
- **制約**: 内部識別子（`koetalk_db` 等）に旧名が残る。また、GitHub Pages は旧サブパス（`/koetalk/`）を自動転送せず 404 を返すため、ユーザーへ新 URL とホーム画面アイコンの入れ直しを案内する必要がある。
