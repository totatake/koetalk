import { useRef, useState, type ChangeEvent } from 'react';
import { testClaudeConnection } from '../../core/ai/claudeClient';
import { DEFAULT_OPENAI_BASE_URL, testOpenAiCompatibleConnection } from '../../core/ai/openAiClient';
import { parseBackupJson } from '../../core/backup/backup';
import {
  DEFAULT_GEMINI_BASE_URL,
  sanitizeApiKey,
  testGeminiConnection,
} from '../../core/gemini/client';
import type { AiProviderId, CustomAudioMode } from '../../core/types';
import { useApp } from '../context/appContextStore';
import { EyeIcon, EyeOffIcon, TrashIcon } from '../components/Icons';

const PRESET_GEMINI_MODELS = [
  { id: 'gemini-3.5-flash-lite', label: 'gemini-3.5-flash-lite（推奨・高速）' },
  { id: 'gemini-3.8-flash', label: 'gemini-3.8-flash（高精度）' },
  { id: 'gemini-4-hydrogen', label: 'gemini-4-hydrogen（最新標準）' },
];

const PROVIDER_TABS: Array<{ id: AiProviderId; label: string }> = [
  { id: 'gemini', label: 'Gemini' },
  { id: 'openai', label: 'OpenAI' },
  { id: 'openai_compatible', label: '自宅AI・互換' },
  { id: 'claude', label: 'Claude' },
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
    providerLabel,
    updateSettings,
    exportBackupJson,
    importBackupData,
    clearLocalStudyData,
  } = useApp();

  const [showKey, setShowKey] = useState(false);
  const [geminiKeyDraft, setGeminiKeyDraft] = useState(settings.geminiApiKey);
  const [openaiKeyDraft, setOpenaiKeyDraft] = useState(settings.openaiApiKey);
  const [customKeyDraft, setCustomKeyDraft] = useState(settings.customApiKey);
  const [claudeKeyDraft, setClaudeKeyDraft] = useState(settings.claudeApiKey);
  const [customModelMode, setCustomModelMode] = useState(
    !PRESET_GEMINI_MODELS.some((m) => m.id === settings.geminiModel)
  );
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [savedBanner, setSavedBanner] = useState(false);

  const [backupFeedback, setBackupFeedback] = useState<{ ok: boolean; message: string } | null>(
    null
  );
  const [confirmClear, setConfirmClear] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const flashSaved = () => {
    setSavedBanner(true);
    window.setTimeout(() => setSavedBanner(false), 2000);
  };

  const handleSaveCurrentProvider = async () => {
    setTestResult(null);
    if (settings.aiProvider === 'gemini') {
      const cleaned = sanitizeApiKey(geminiKeyDraft);
      setGeminiKeyDraft(cleaned);
      await updateSettings({ geminiApiKey: cleaned });
    } else if (settings.aiProvider === 'openai') {
      const cleaned = sanitizeApiKey(openaiKeyDraft);
      setOpenaiKeyDraft(cleaned);
      await updateSettings({ openaiApiKey: cleaned });
    } else if (settings.aiProvider === 'openai_compatible') {
      const cleaned = sanitizeApiKey(customKeyDraft);
      setCustomKeyDraft(cleaned);
      await updateSettings({ customApiKey: cleaned });
    } else if (settings.aiProvider === 'claude') {
      const cleaned = sanitizeApiKey(claudeKeyDraft);
      setClaudeKeyDraft(cleaned);
      await updateSettings({ claudeApiKey: cleaned });
    }
    flashSaved();
  };

  const handleTestConnection = async () => {
    setTesting(true);
    setTestResult(null);
    let res: { ok: boolean; message: string };

    if (settings.aiProvider === 'gemini') {
      const key = sanitizeApiKey(geminiKeyDraft);
      setGeminiKeyDraft(key);
      res = key
        ? await testGeminiConnection(key, settings.geminiModel, undefined, GEMINI_BASE_URLS)
        : { ok: false, message: '先にGemini APIキーを入力してください。' };
      if (res.ok && key !== settings.geminiApiKey) {
        await updateSettings({ geminiApiKey: key });
      }
    } else if (settings.aiProvider === 'openai') {
      const key = sanitizeApiKey(openaiKeyDraft);
      setOpenaiKeyDraft(key);
      res = await testOpenAiCompatibleConnection({
        kind: 'openai',
        baseUrl: DEFAULT_OPENAI_BASE_URL,
        apiKey: key,
        model: settings.openaiModel,
      });
      if (res.ok && key !== settings.openaiApiKey) {
        await updateSettings({ openaiApiKey: key });
      }
    } else if (settings.aiProvider === 'openai_compatible') {
      const key = sanitizeApiKey(customKeyDraft);
      setCustomKeyDraft(key);
      res = await testOpenAiCompatibleConnection({
        kind: 'openai_compatible',
        baseUrl: settings.customBaseUrl,
        apiKey: key,
        model: settings.customModel,
      });
      if (res.ok && key !== settings.customApiKey) {
        await updateSettings({ customApiKey: key });
      }
    } else {
      const key = sanitizeApiKey(claudeKeyDraft);
      setClaudeKeyDraft(key);
      res = await testClaudeConnection(key, settings.claudeModel);
      if (res.ok && key !== settings.claudeApiKey) {
        await updateSettings({ claudeApiKey: key });
      }
    }

    setTestResult(res);
    setTesting(false);
  };

  const applyCustomPreset = (preset: 'tailscale' | 'groq' | 'openrouter') => {
    setTestResult(null);
    if (preset === 'tailscale') {
      void updateSettings({
        customBaseUrl: 'https://your-pc.your-tailnet.ts.net/v1',
        customModel: 'qwen2.5:7b',
        customSttBaseUrl: 'https://your-pc.your-tailnet.ts.net/v1',
        customSttModel: 'whisper-1',
        customAudioMode: 'transcribe_then_chat',
      });
    } else if (preset === 'groq') {
      void updateSettings({
        customBaseUrl: 'https://api.groq.com/openai/v1',
        customModel: 'llama-3.3-70b-versatile',
        customSttBaseUrl: 'https://api.groq.com/openai/v1',
        customSttModel: 'whisper-large-v3-turbo',
        customAudioMode: 'transcribe_then_chat',
      });
    } else {
      void updateSettings({
        customBaseUrl: 'https://openrouter.ai/api/v1',
        customModel: 'openai/gpt-4o-mini',
        customSttBaseUrl: '',
        customAudioMode: 'transcribe_then_chat',
      });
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
          <p className="home-subtitle">AIプロバイダ・音声・ローカルデータ管理</p>
        </div>
        <span className={`mode-tag ${isLiveMode ? 'mode-tag--live' : 'mode-tag--demo'}`}>
          ● {providerLabel}
        </span>
      </header>

      {/* AI Provider Switcher */}
      <section className="settings-group" aria-label="AIエンジン設定">
        <h2 className="settings-group__title">AIエンジン</h2>

        <div className="segmented-control segmented-control--4" role="tablist" aria-label="AIプロバイダ">
          {PROVIDER_TABS.map((tab) => (
            <button
              key={tab.id}
              id={`provider-tab-${tab.id}`}
              type="button"
              role="tab"
              aria-selected={settings.aiProvider === tab.id}
              className={`segmented-control__item ${
                settings.aiProvider === tab.id ? 'segmented-control__item--active' : ''
              }`}
              onClick={() => {
                setTestResult(null);
                void updateSettings({ aiProvider: tab.id });
              }}
              style={{ fontSize: 11.5, padding: '7px 4px' }}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {settings.aiProvider === 'gemini' && (
          <>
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
                  value={geminiKeyDraft}
                  onChange={(e) => setGeminiKeyDraft(e.target.value)}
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
                音声ネイティブ対応のため、1回の通信で文字起こし・返答・発音矯正まで完結します。キーは端末内（IndexedDB）のみに保存されます。
              </p>
            </div>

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
                {PRESET_GEMINI_MODELS.map((m) => (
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
          </>
        )}

        {settings.aiProvider === 'openai' && (
          <>
            <div>
              <label htmlFor="openai-api-key-input" className="field-label">
                OpenAI APIキー
              </label>
              <div className="input-with-icon">
                <input
                  id="openai-api-key-input"
                  type={showKey ? 'text' : 'password'}
                  className="field-input"
                  placeholder="sk-..."
                  value={openaiKeyDraft}
                  onChange={(e) => setOpenaiKeyDraft(e.target.value)}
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
                音声は Whisper（<code>whisper-1</code>）で文字起こしし、選択モデルで返答・添削を生成します。
              </p>
            </div>
            <div>
              <label htmlFor="openai-model-input" className="field-label">
                モデル名
              </label>
              <input
                id="openai-model-input"
                type="text"
                className="field-input"
                placeholder="gpt-4o-mini"
                value={settings.openaiModel}
                onChange={(e) => void updateSettings({ openaiModel: e.target.value })}
              />
            </div>
          </>
        )}

        {settings.aiProvider === 'openai_compatible' && (
          <>
            <div>
              <span className="field-label">テンプレート入力</span>
              <div className="chip-tabs" style={{ marginBottom: 4 }}>
                <button
                  id="preset-tailscale-btn"
                  type="button"
                  className="chip-tab"
                  onClick={() => applyCustomPreset('tailscale')}
                >
                  Tailscale 自宅AI
                </button>
                <button
                  type="button"
                  className="chip-tab"
                  onClick={() => applyCustomPreset('groq')}
                >
                  Groq
                </button>
                <button
                  type="button"
                  className="chip-tab"
                  onClick={() => applyCustomPreset('openrouter')}
                >
                  OpenRouter
                </button>
              </div>
            </div>

            <div>
              <label htmlFor="custom-base-url-input" className="field-label">
                Base URL（OpenAI互換 /v1）
              </label>
              <input
                id="custom-base-url-input"
                type="url"
                className="field-input"
                placeholder="https://your-pc.your-tailnet.ts.net/v1"
                value={settings.customBaseUrl}
                onChange={(e) => void updateSettings({ customBaseUrl: e.target.value })}
              />
            </div>

            <div>
              <label htmlFor="custom-model-input" className="field-label">
                チャットモデル名
              </label>
              <input
                id="custom-model-input"
                type="text"
                className="field-input"
                placeholder="例: qwen2.5:7b / llama-3.3-70b-versatile"
                value={settings.customModel}
                onChange={(e) => void updateSettings({ customModel: e.target.value })}
              />
            </div>

            <div>
              <label htmlFor="custom-api-key-input" className="field-label">
                APIキー / Bearerトークン（任意）
              </label>
              <div className="input-with-icon">
                <input
                  id="custom-api-key-input"
                  type={showKey ? 'text' : 'password'}
                  className="field-input"
                  placeholder="認証なしの場合は空欄でOK"
                  value={customKeyDraft}
                  onChange={(e) => setCustomKeyDraft(e.target.value)}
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
            </div>

            <div>
              <label htmlFor="custom-audio-mode-select" className="field-label">
                音声処理方式
              </label>
              <select
                id="custom-audio-mode-select"
                className="field-select"
                value={settings.customAudioMode}
                onChange={(e) =>
                  void updateSettings({ customAudioMode: e.target.value as CustomAudioMode })
                }
              >
                <option value="transcribe_then_chat">Whisper文字起こし → LLM（Ollama等向け）</option>
                <option value="native_audio">音声ネイティブ送信（対応モデル向け）</option>
              </select>
            </div>

            <div>
              <label htmlFor="custom-stt-url-input" className="field-label">
                STT Base URL（空欄なら上記Base URLを使用）
              </label>
              <input
                id="custom-stt-url-input"
                type="url"
                className="field-input"
                placeholder="例: https://your-pc.your-tailnet.ts.net/v1"
                value={settings.customSttBaseUrl}
                onChange={(e) => void updateSettings({ customSttBaseUrl: e.target.value })}
              />
            </div>

            <div>
              <label htmlFor="custom-stt-model-input" className="field-label">
                STTモデル名
              </label>
              <input
                id="custom-stt-model-input"
                type="text"
                className="field-input"
                placeholder="whisper-1"
                value={settings.customSttModel}
                onChange={(e) => void updateSettings({ customSttModel: e.target.value })}
              />
            </div>

            <details className="settings-details">
              <summary>Tailscaleで自宅AIに繋ぐポイント</summary>
              <p className="field-helper" style={{ marginTop: 6 }}>
                <code>tailscale funnel</code> は使わず <strong><code>tailscale serve</code></strong> で{' '}
                <code>https://&lt;PC名&gt;.&lt;tailnet&gt;.ts.net</code> 化してください（平文 <code>http://</code> はブロックされます）。
                別オリジン接続では Caddy 等で CORS と <code>Access-Control-Allow-Private-Network: true</code> を付与します。
              </p>
            </details>
          </>
        )}

        {settings.aiProvider === 'claude' && (
          <>
            <div>
              <label htmlFor="claude-api-key-input" className="field-label">
                Anthropic Claude APIキー
              </label>
              <div className="input-with-icon">
                <input
                  id="claude-api-key-input"
                  type={showKey ? 'text' : 'password'}
                  className="field-input"
                  placeholder="sk-ant-..."
                  value={claudeKeyDraft}
                  onChange={(e) => setClaudeKeyDraft(e.target.value)}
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
                Claudeは音声ネイティブ非対応のため、音声を使う場合は OpenAI APIキー（Whisper用）または自宅AI・互換タブの STT Base URL を設定してください。テキスト入力はそのまま利用できます。
              </p>
            </div>
            <div>
              <label htmlFor="claude-model-input" className="field-label">
                モデル名
              </label>
              <input
                id="claude-model-input"
                type="text"
                className="field-input"
                placeholder="claude-sonnet-4-20250514"
                value={settings.claudeModel}
                onChange={(e) => void updateSettings({ claudeModel: e.target.value })}
              />
            </div>
          </>
        )}

        <div className="review-btn-pair">
          <button
            id="save-api-key-btn"
            type="button"
            className="btn-primary"
            onClick={() => void handleSaveCurrentProvider()}
          >
            保存する
          </button>
          <button
            id="test-api-key-btn"
            type="button"
            className="btn-secondary"
            disabled={testing}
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
          ※すべてのAPIキー（Gemini・OpenAI・互換・Claude）は安全のためバックアップファイルには含まれません。復元後も端末内のAPIキーは維持されます。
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
          KoeTalkはPorts &amp; Adapters設計（<code>src/core/</code>・<code>src/ports/</code>）で構築されているため、会話ロジック・マルチAI連携・FSRSフレーズ帳ロジックをそのままReact Native (Expo)アプリへ再利用できます。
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
