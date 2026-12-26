import { useRef, useState, type ChangeEvent } from 'react';
import { parseBackupJson } from '../../core/backup/backup';
import {
  DEFAULT_GEMINI_BASE_URL,
  sanitizeApiKey,
  testGeminiConnection,
} from '../../core/gemini/client';
import { useApp } from '../context/appContextStore';
import { EyeIcon, EyeOffIcon, TrashIcon } from '../components/Icons';

const PRESET_MODELS = [
  { id: 'gemini-3.5-flash-lite', label: 'gemini-3.5-flash-lite（推奨・高速/低コスト）' },
  { id: 'gemini-3.8-flash', label: 'gemini-3.8-flash（高精度）' },
  { id: 'gemini-4-hydrogen', label: 'gemini-4-hydrogen（最新標準）' },
];

const SPEECH_RATES = [0.75, 0.9, 1.0, 1.15];
const GEMINI_BASE_URLS = import.meta.env.DEV
  ? ['/api/gemini', DEFAULT_GEMINI_BASE_URL]
  : [DEFAULT_GEMINI_BASE_URL];

function formatRate(rate: number): string {
  return `${Number.isInteger(rate) ? rate.toFixed(1) : String(rate)}x`;
}

function buildBackupFilename(now = new Date()): string {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `koetalk-backup-${year}-${month}-${day}.json`;
}

export function SettingsScreen() {
  const {
    phrases,
    sessions,
    settings,
    isLiveMode,
    updateSettings,
    exportBackupJson,
    importBackupData,
    clearLocalStudyData,
  } = useApp();

  const [showKey, setShowKey] = useState(false);
  const [keyDraft, setKeyDraft] = useState(settings.geminiApiKey);
  const [customModelMode, setCustomModelMode] = useState(
    !PRESET_MODELS.some((m) => m.id === settings.geminiModel)
  );
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [savedBanner, setSavedBanner] = useState(false);

  const [backupFeedback, setBackupFeedback] = useState<{ ok: boolean; message: string } | null>(
    null
  );
  const [confirmClear, setConfirmClear] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handleSaveKey = async () => {
    setTestResult(null);
    const cleaned = sanitizeApiKey(keyDraft);
    setKeyDraft(cleaned);
    await updateSettings({ geminiApiKey: cleaned });
    setSavedBanner(true);
    window.setTimeout(() => setSavedBanner(false), 2000);
  };

  const handleTestConnection = async () => {
    const keyToTest = sanitizeApiKey(keyDraft);
    setKeyDraft(keyToTest);
    if (!keyToTest) {
      setTestResult({ ok: false, message: '先にGemini APIキーを入力してください。' });
      return;
    }
    setTesting(true);
    setTestResult(null);
    const res = await testGeminiConnection(
      keyToTest,
      settings.geminiModel,
      undefined,
      GEMINI_BASE_URLS
    );
    setTestResult(res);
    setTesting(false);
    if (res.ok && keyToTest !== settings.geminiApiKey) {
      await updateSettings({ geminiApiKey: keyToTest });
    }
  };

  const handleExportBackup = () => {
    try {
      const json = exportBackupJson();
      const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = buildBackupFilename();
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      setBackupFeedback({
        ok: true,
        message: 'バックアップJSONを書き出しました（APIキーは含まれていません）。',
      });
    } catch {
      setBackupFeedback({
        ok: false,
        message: 'バックアップファイルの書き出しに失敗しました。',
      });
    }
  };

  const handleImportFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    try {
      const text = await file.text();
      const parsed = parseBackupJson(text);
      if (!parsed.ok) {
        setBackupFeedback({ ok: false, message: parsed.error });
        return;
      }

      const { addedPhrases, addedSessions } = await importBackupData(parsed.data);
      setBackupFeedback({
        ok: true,
        message: `復元完了：フレーズ ${addedPhrases} 件・会話履歴 ${addedSessions} 件を追加しました（重複はスキップ）。`,
      });
    } catch {
      setBackupFeedback({
        ok: false,
        message: 'ファイルの読み込みに失敗しました。',
      });
    }
  };

  const handleConfirmClear = async () => {
    await clearLocalStudyData();
    setConfirmClear(false);
    setBackupFeedback({
      ok: true,
      message: 'フレーズ帳と会話履歴を削除しました（APIキーと設定は維持されています）。',
    });
  };

  return (
    <main className="screen-scroll screen-scroll--with-nav">
      <header className="home-header" style={{ marginBottom: 14 }}>
        <div>
          <h1 className="home-title" style={{ fontSize: 21 }}>
            設定
          </h1>
          <p className="home-subtitle">Gemini API・音声・ローカルデータ管理</p>
        </div>
        <span className={`mode-tag ${isLiveMode ? 'mode-tag--live' : 'mode-tag--demo'}`}>
          ● {isLiveMode ? 'Gemini接続中' : 'デモモード'}
        </span>
      </header>

      {/* AI Connection */}
      <section className="settings-group" aria-label="Gemini API接続">
        <h2 className="settings-group__title">AIエンジン（Gemini API）</h2>

        <div>
          <label htmlFor="gemini-api-key-input" className="field-label">
            Gemini APIキー
          </label>
          <div className="input-with-icon">
            <input
              id="gemini-api-key-input"
              type={showKey ? 'text' : 'password'}
              className="field-input"
              placeholder="AIza..."
              value={keyDraft}
              onChange={(e) => setKeyDraft(e.target.value)}
              autoComplete="off"
              spellCheck={false}
            />
            <button
              type="button"
              className="input-with-icon__btn"
              onClick={() => setShowKey((s) => !s)}
              aria-label={showKey ? 'APIキーを隠す' : 'APIキーを表示'}
            >
              {showKey ? <EyeOffIcon size={17} /> : <EyeIcon size={17} />}
            </button>
          </div>
          <p className="field-helper">
            キーはこの端末のブラウザ内（IndexedDB）のみに保存され、Google Gemini APIへ直接送信されます。空欄にして保存するとデモモードに戻ります。
          </p>
        </div>

        <div className="review-btn-pair">
          <button
            id="save-api-key-btn"
            type="button"
            className="btn-primary"
            onClick={() => void handleSaveKey()}
          >
            保存する
          </button>
          <button
            id="test-api-key-btn"
            type="button"
            className="btn-secondary"
            disabled={testing || !keyDraft.trim()}
            onClick={() => void handleTestConnection()}
          >
            {testing ? '確認中...' : '接続テスト'}
          </button>
        </div>

        {savedBanner && (
          <div className="alert-box alert-box--ok" role="status">
            設定を端末に保存しました。
          </div>
        )}
        {testResult && (
          <div
            className={`alert-box ${testResult.ok ? 'alert-box--ok' : 'alert-box--err'}`}
            role={testResult.ok ? 'status' : 'alert'}
          >
            {testResult.message}
          </div>
        )}

        <div>
          <label htmlFor="gemini-model-select" className="field-label">
            使用モデル
          </label>
          <select
            id="gemini-model-select"
            className="field-select"
            value={customModelMode ? '__custom__' : settings.geminiModel}
            onChange={(e) => {
              const val = e.target.value;
              if (val === '__custom__') {
                setCustomModelMode(true);
              } else {
                setCustomModelMode(false);
                void updateSettings({ geminiModel: val });
              }
            }}
          >
            {PRESET_MODELS.map((m) => (
              <option key={m.id} value={m.id}>
                {m.label}
              </option>
            ))}
            <option value="__custom__">カスタムモデルIDを入力</option>
          </select>

          {customModelMode && (
            <input
              id="gemini-model-custom"
              type="text"
              className="field-input"
              style={{ marginTop: 8 }}
              placeholder="例: gemini-3.5-flash-lite"
              value={settings.geminiModel}
              onChange={(e) => void updateSettings({ geminiModel: e.target.value })}
            />
          )}
        </div>
      </section>

      {/* Local Data Backup / Restore */}
      <section className="settings-group" aria-label="ローカルデータ管理">
        <h2 className="settings-group__title">ローカルデータ管理（端末内保存）</h2>

        <p style={{ fontSize: 13, color: 'var(--ink-secondary)', lineHeight: 1.5 }}>
          フレーズ帳 <strong>{phrases.length}</strong> 件 · 会話履歴 <strong>{sessions.length}</strong> 件
          （この端末のIndexedDBのみに保存）
        </p>

        <div className="stack-sm">
          <button
            id="export-backup-btn"
            type="button"
            className="btn-secondary"
            style={{ width: '100%' }}
            onClick={handleExportBackup}
          >
            JSONでバックアップ書き出し
          </button>

          <input
            ref={fileInputRef}
            id="import-backup-file"
            type="file"
            accept="application/json,.json"
            style={{ display: 'none' }}
            onChange={(e) => void handleImportFileChange(e)}
          />
          <button
            id="import-backup-btn"
            type="button"
            className="btn-secondary"
            style={{ width: '100%' }}
            onClick={() => fileInputRef.current?.click()}
          >
            バックアップJSONから復元
          </button>
        </div>

        <p className="field-helper" style={{ marginTop: 0 }}>
          ※Gemini APIキーは安全のためバックアップファイルには含まれません。復元後も現在のAPIキーは維持されます。
        </p>

        {backupFeedback && (
          <div
            className={`alert-box ${backupFeedback.ok ? 'alert-box--ok' : 'alert-box--err'}`}
            role={backupFeedback.ok ? 'status' : 'alert'}
          >
            {backupFeedback.message}
          </div>
        )}

        <div style={{ paddingTop: 6, borderTop: '1px solid var(--line-soft)' }}>
          {!confirmClear ? (
            <button
              id="clear-local-data-btn"
              type="button"
              className="btn-text"
              style={{ color: 'var(--ink-tertiary)' }}
              disabled={phrases.length === 0 && sessions.length === 0}
              onClick={() => setConfirmClear(true)}
            >
              <TrashIcon size={14} />
              フレーズ帳・会話履歴をすべて削除
            </button>
          ) : (
            <div className="review-btn-pair">
              <button
                id="clear-local-data-cancel"
                type="button"
                className="btn-secondary"
                onClick={() => setConfirmClear(false)}
              >
                キャンセル
              </button>
              <button
                id="clear-local-data-confirm"
                type="button"
                className="btn-primary"
                style={{ background: 'var(--danger-ink)' }}
                onClick={() => void handleConfirmClear()}
              >
                もう一度押すと削除
              </button>
            </div>
          )}
        </div>
      </section>

      {/* Audio & Input Settings */}
      <section className="settings-group" aria-label="音声と入力">
        <h2 className="settings-group__title">音声・マイク設定</h2>

        <div>
          <span className="field-label">読み上げ速度（デフォルト）</span>
          <div className="segmented-control segmented-control--4">
            {SPEECH_RATES.map((rate) => {
              const active = Math.abs(settings.speechRate - rate) < 0.03;
              return (
                <button
                  key={rate}
                  type="button"
                  className={`segmented-control__item ${active ? 'segmented-control__item--active' : ''}`}
                  onClick={() => void updateSettings({ speechRate: rate })}
                >
                  {formatRate(rate)}
                </button>
              );
            })}
          </div>
        </div>

        <div>
          <span className="field-label">録音ボタンの操作（Push-to-Talk）</span>
          <div className="segmented-control">
            <button
              id="ptt-mode-hold"
              type="button"
              className={`segmented-control__item ${
                settings.pttInputMode === 'hold' ? 'segmented-control__item--active' : ''
              }`}
              onClick={() => void updateSettings({ pttInputMode: 'hold' })}
            >
              長押し (Hold)
            </button>
            <button
              id="ptt-mode-toggle"
              type="button"
              className={`segmented-control__item ${
                settings.pttInputMode === 'toggle' ? 'segmented-control__item--active' : ''
              }`}
              onClick={() => void updateSettings({ pttInputMode: 'toggle' })}
            >
              タップ切替 (Toggle)
            </button>
          </div>
        </div>

        <ToggleRow
          id="setting-autoplay"
          label="AIの返答を自動で読み上げる"
          checked={settings.autoPlayAiVoice}
          onChange={(checked) => void updateSettings({ autoPlayAiVoice: checked })}
        />

        <ToggleRow
          id="setting-subtitles"
          label="英語字幕を表示する"
          checked={settings.showSubtitles}
          onChange={(checked) => void updateSettings({ showSubtitles: checked })}
        />

        <ToggleRow
          id="setting-translation"
          label="日本語訳を表示する"
          checked={settings.showJapaneseTranslation}
          onChange={(checked) => void updateSettings({ showJapaneseTranslation: checked })}
        />
      </section>

      <section className="settings-group" aria-label="設計情報">
        <h2 className="settings-group__title">アプリについて</h2>
        <p className="field-helper" style={{ marginTop: 0 }}>
          KoeTalkはPorts &amp; Adapters設計（<code>src/core/</code>・<code>src/ports/</code>）で構築されているため、会話ロジック・Gemini連携・フレーズ帳ロジックをそのままReact Native (Expo)アプリへ再利用できます。
        </p>
      </section>
    </main>
  );
}

function ToggleRow({
  id,
  label,
  checked,
  onChange,
}: {
  id: string;
  label: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <div className="toggle-row">
      <label htmlFor={id} style={{ fontSize: 13.5, fontWeight: 500, cursor: 'pointer' }}>
        {label}
      </label>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        className={`toggle-switch ${checked ? 'toggle-switch--on' : ''}`}
        onClick={() => onChange(!checked)}
      >
        <div className="toggle-switch__thumb" />
      </button>
    </div>
  );
}
