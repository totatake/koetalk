import { useCallback, useEffect, useRef, useState, type ChangeEvent } from 'react';
import { getActiveModelDisplayLabel } from '../../core/ai/clientFactory';
import { testClaudeConnection } from '../../core/ai/claudeClient';
import { DEFAULT_OPENAI_BASE_URL, testOpenAiCompatibleConnection } from '../../core/ai/openAiClient';
import { parseBackupJson, type BackupImportItem } from '../../core/backup/backup';
import {
  DEFAULT_GEMINI_BASE_URL,
  sanitizeApiKey,
  testGeminiConnection,
} from '../../core/gemini/client';
import {
  GEMINI_TTS_VOICES,
  getActiveTtsLabel,
  OPENAI_TTS_VOICES,
} from '../../core/ai/ttsSynthesizer';
import type { AiProviderId, CustomAudioMode, DriveSyncScope } from '../../core/types';
import { APP_VERSION, SW_CACHE_VERSION } from '../../core/version';
import type { LocalAiStatus } from '../../ports/LocalAi';
import { useApp } from '../context/appContextStore';
import { EyeIcon, EyeOffIcon, SparklesIcon, TrashIcon, VolumeIcon } from '../components/Icons';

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
  { id: 'local', label: '端末内蔵AI' },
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
  return `lingopace-backup-${year}-${month}-${day}.json`;
}

type SettingsScreenProps = {
  onOpenMaintenance?: () => void;
};

export function SettingsScreen({ onOpenMaintenance }: SettingsScreenProps) {
  const {
    phrases,
    sessions,
    customScenarios,
    settings,
    isLiveMode,
    providerLabel,
    player,
    localAiRuntime,
    updateSettings,
    exportBackupJson,
    restoreBackupData,
    importBackupData,
    syncWithDrive,
    overwriteDriveWithLocal,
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

  const [driveClientIdDraft, setDriveClientIdDraft] = useState(settings.googleDriveClientId);
  const [driveSyncing, setDriveSyncing] = useState(false);
  const [driveFeedback, setDriveFeedback] = useState<{ ok: boolean; message: string } | null>(null);

  const [localAiStatus, setLocalAiStatus] = useState<LocalAiStatus | null>(null);
  const [localAiLoading, setLocalAiLoading] = useState(false);
  const [localPreparePct, setLocalPreparePct] = useState<number | null>(null);
  const [localAiMessage, setLocalAiMessage] = useState<string | null>(null);

  const refreshLocalAiStatus = useCallback(async () => {
    setLocalAiLoading(true);
    setLocalAiMessage(null);
    try {
      const status = await localAiRuntime.getStatus();
      setLocalAiStatus(status);
    } finally {
      setLocalAiLoading(false);
    }
  }, [localAiRuntime]);

  useEffect(() => {
    if (settings.aiProvider !== 'local') return;
    let active = true;
    localAiRuntime
      .getStatus()
      .then((status) => {
        if (active) setLocalAiStatus(status);
      })
      .catch(() => {
        // Keep previous status or loading fallback on transient error.
      });
    return () => {
      active = false;
    };
  }, [localAiRuntime, settings.aiProvider]);

  const handlePrepareLocalAi = async () => {
    if (!localAiRuntime.prepare) {
      await refreshLocalAiStatus();
      return;
    }
    setLocalAiLoading(true);
    setLocalAiMessage(null);
    setLocalPreparePct(0);
    try {
      await localAiRuntime.prepare((pct) => setLocalPreparePct(pct));
      setLocalAiMessage('端末内AIモデルの準備が完了しました！');
      await refreshLocalAiStatus();
    } catch (err) {
      setLocalAiMessage(
        err instanceof Error ? err.message : '端末内AIモデルの準備に失敗しました。'
      );
    } finally {
      setLocalPreparePct(null);
      setLocalAiLoading(false);
    }
  };

  const [backupFeedback, setBackupFeedback] = useState<{ ok: boolean; message: string } | null>(
    null
  );
  const [confirmClear, setConfirmClear] = useState(false);
  const [confirmDriveOverwrite, setConfirmDriveOverwrite] = useState(false);
  const [pendingRestore, setPendingRestore] = useState<{
    fileName: string;
    item: BackupImportItem;
  } | null>(null);
  const [applyImportedPreferences, setApplyImportedPreferences] = useState(false);
  const [ttsPreviewBusy, setTtsPreviewBusy] = useState<'browser' | 'ai' | null>(null);
  const ttsPreviewSeqRef = useRef(0);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const restoreFileInputRef = useRef<HTMLInputElement | null>(null);

  const handlePreviewTts = (kind: 'browser' | 'ai') => {
    const seq = ++ttsPreviewSeqRef.current;
    setTtsPreviewBusy(kind);
    player.unlock?.();
    const clear = () => {
      if (ttsPreviewSeqRef.current === seq) {
        setTtsPreviewBusy(null);
      }
    };
    void player
      .speakText('Hi there! Welcome in. What can I get started for you today?', 'en-US', {
        rate: settings.speechRate,
        onStart: clear,
        onEnd: clear,
      })
      .finally(clear);
  };

  const handleSaveDriveClientId = async () => {
    await updateSettings({ googleDriveClientId: driveClientIdDraft.trim() });
    setDriveFeedback({ ok: true, message: 'OAuthクライアントIDを端末に保存しました。' });
  };

  const handleDriveSync = async () => {
    const cleaned = driveClientIdDraft.trim();
    if (!cleaned) {
      setDriveFeedback({ ok: false, message: '先にGoogle OAuthクライアントIDを入力してください。' });
      return;
    }
    if (cleaned !== settings.googleDriveClientId) {
      await updateSettings({ googleDriveClientId: cleaned });
    }
    setDriveSyncing(true);
    setDriveFeedback(null);
    setConfirmDriveOverwrite(false);
    try {
      const res = await syncWithDrive();
      const totalDeleted =
        res.deletedPhrases + res.deletedSessions + res.deletedCustomScenarios;
      const deletedPart = totalDeleted > 0 ? `・削除反映 ${totalDeleted}件` : '';
      setDriveFeedback({
        ok: true,
        message: res.createdRemote
          ? 'Google Driveに初回同期ファイルを作成しました（APIキー除外）。'
          : `同期完了：フレーズ +${res.addedPhrases}件（更新${res.updatedPhrases}件）・履歴 +${res.addedSessions}件${deletedPart}`,
      });
    } catch (err) {
      setDriveFeedback({
        ok: false,
        message: err instanceof Error ? err.message : 'Google Drive同期に失敗しました。',
      });
    } finally {
      setDriveSyncing(false);
    }
  };

  const handleConfirmDriveOverwrite = async () => {
    const cleaned = driveClientIdDraft.trim();
    if (!cleaned) {
      setDriveFeedback({ ok: false, message: '先にGoogle OAuthクライアントIDを入力してください。' });
      setConfirmDriveOverwrite(false);
      return;
    }
    if (cleaned !== settings.googleDriveClientId) {
      await updateSettings({ googleDriveClientId: cleaned });
    }
    setDriveSyncing(true);
    setDriveFeedback(null);
    setConfirmDriveOverwrite(false);
    try {
      const res = await overwriteDriveWithLocal();
      setDriveFeedback({
        ok: true,
        message: res.createdRemote
          ? `Google Driveにこの端末の内容で新規作成しました（フレーズ ${phrases.length}件・履歴 ${sessions.length}件・自作 ${customScenarios.length}件、APIキー除外）。`
          : `Google Driveをこの端末の内容で上書きしました（フレーズ ${phrases.length}件・履歴 ${sessions.length}件・自作 ${customScenarios.length}件、APIキー除外）。`,
      });
    } catch (err) {
      setDriveFeedback({
        ok: false,
        message: err instanceof Error ? err.message : 'Google Driveの上書きに失敗しました。',
      });
    } finally {
      setDriveSyncing(false);
    }
  };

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

  const handleRestoreFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setBackupFeedback(null);
    setPendingRestore(null);
    try {
      const text = await file.text();
      const parsed = parseBackupJson(text);
      if (!parsed.ok) {
        setBackupFeedback({ ok: false, message: `${file.name}: ${parsed.error}` });
        return;
      }
      setPendingRestore({
        fileName: file.name,
        item: {
          data: parsed.data,
          explicitPreferences: parsed.explicitPreferences,
        },
      });
    } catch {
      setBackupFeedback({ ok: false, message: 'バックアップファイルの読み込みに失敗しました。' });
    }
  };

  const handleConfirmRestore = async () => {
    if (!pendingRestore) return;
    const target = pendingRestore;
    setPendingRestore(null);
    try {
      const summary = await restoreBackupData(target.item, {
        applyPreferences: applyImportedPreferences,
      });
      const prefNote = summary.appliedPreferences
        ? '記載のある設定項目を反映しました（APIキー等は維持）。'
        : '現在の端末設定とAPIキーは維持しました。';
      setBackupFeedback({
        ok: true,
        message: `復元完了：フレーズ ${summary.phrasesCount}件・会話履歴 ${summary.sessionsCount}件・自作シナリオ ${summary.customScenariosCount}件へ置き換えました。${prefNote}`,
      });
    } catch {
      setBackupFeedback({
        ok: false,
        message: 'バックアップからの復元に失敗しました。',
      });
    }
  };

  const handleImportFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? []);
    event.target.value = '';
    if (files.length === 0) return;

    const validItems: BackupImportItem[] = [];
    const failures: Array<{ name: string; error: string }> = [];

    for (const file of files) {
      try {
        const text = await file.text();
        const parsed = parseBackupJson(text);
        if (!parsed.ok) {
          failures.push({ name: file.name, error: parsed.error });
          continue;
        }
        validItems.push({
          data: parsed.data,
          explicitPreferences: parsed.explicitPreferences,
        });
      } catch {
        failures.push({ name: file.name, error: 'ファイルの読み込みに失敗しました。' });
      }
    }

    if (validItems.length === 0) {
      const detail = failures.map((f) => `${f.name}: ${f.error}`).join(' / ');
      setBackupFeedback({ ok: false, message: detail || '取り込めるファイルがありませんでした。' });
      return;
    }

    try {
      const summary = await importBackupData(validItems, {
        applyPreferences: applyImportedPreferences,
      });
      const totalDeleted =
        summary.deletedPhrases + summary.deletedSessions + summary.deletedCustomScenarios;
      const parts = [
        `フレーズ +${summary.addedPhrases}件${summary.updatedPhrases > 0 ? `（重複統合 ${summary.updatedPhrases}件）` : ''}`,
        `会話履歴 +${summary.addedSessions}件`,
        `自作シナリオ +${summary.addedCustomScenarios}件`,
        ...(totalDeleted > 0 ? [`削除反映 ${totalDeleted}件`] : []),
      ];
      const prefNote = summary.appliedPreferences
        ? '記載のある設定項目を反映しました（APIキー等は維持）。'
        : '現在の端末設定とAPIキーは維持しました。';
      const failedNote =
        failures.length > 0
          ? ` ※読み込み失敗（${failures.length}件）: ${failures.map((f) => f.name).join(', ')}`
          : '';
      setBackupFeedback({
        ok: true,
        message: `${summary.fileCount}件をマージ完了：${parts.join('・')}。${prefNote}${failedNote}`,
      });
    } catch {
      setBackupFeedback({
        ok: false,
        message: 'データのマージ保存に失敗しました。',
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

        <div className="chip-tabs" role="tablist" aria-label="AIプロバイダ" style={{ marginBottom: 4 }}>
          {PROVIDER_TABS.map((tab) => (
            <button
              key={tab.id}
              id={`provider-tab-${tab.id}`}
              type="button"
              role="tab"
              aria-selected={settings.aiProvider === tab.id}
              className={`chip-tab ${
                settings.aiProvider === tab.id ? 'chip-tab--active' : ''
              }`}
              onClick={() => {
                setTestResult(null);
                void updateSettings({ aiProvider: tab.id });
              }}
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

        {settings.aiProvider === 'local' && (
          <div className="stack-sm">
            <div className="dashboard-card" style={{ padding: 12 }}>
              <div className="row-between">
                <strong style={{ fontSize: 13.5 }}>
                  {localAiStatus?.engineName ?? '端末状態を確認中...'}
                </strong>
                <span
                  className={`mode-tag ${
                    localAiStatus?.availability === 'ready' ? 'mode-tag--live' : 'mode-tag--coach'
                  }`}
                >
                  {localAiStatus?.availability === 'ready'
                    ? 'LLM利用可'
                    : localAiStatus?.availability === 'downloadable'
                      ? 'DL可能'
                      : '内蔵オフライン'}
                </span>
              </div>
              <p className="field-helper" style={{ margin: 0 }}>
                {localAiStatus?.detailJa ??
                  'ブラウザのBuilt-in AI（Gemini Nano）やWebGPU、音声認識への対応状況を確認しています。'}
              </p>
              <div className="row-between" style={{ fontSize: 11.5, color: 'var(--ink-secondary)' }}>
                <span>WebGPU: {localAiStatus?.supportsWebGpu ? '対応' : '非対応'}</span>
                <span>
                  ブラウザ音声認識: {localAiStatus?.supportsSpeechRecognition ? '対応' : '非対応'}
                </span>
              </div>
            </div>

            {localPreparePct !== null && (
              <div className="progress-track" style={{ marginBottom: 0 }}>
                <div
                  className="progress-track__fill"
                  style={{ width: `${localPreparePct}%`, background: 'var(--coach-ink)' }}
                />
              </div>
            )}

            <div className="review-btn-pair">
              <button
                id="local-ai-refresh-btn"
                type="button"
                className="btn-secondary"
                disabled={localAiLoading}
                onClick={() => void refreshLocalAiStatus()}
              >
                {localAiLoading ? '確認中...' : '状態を再確認'}
              </button>
              <button
                id="local-ai-prepare-btn"
                type="button"
                className="btn-sage"
                disabled={localAiLoading || localAiStatus?.availability !== 'downloadable'}
                onClick={() => void handlePrepareLocalAi()}
              >
                モデル準備
              </button>
            </div>

            {localAiMessage && (
              <div className="alert-box alert-box--ok" role="status">
                {localAiMessage}
              </div>
            )}

            <p className="field-helper" style={{ marginTop: 0 }}>
              ※通信不要・APIキー不要で動作します。より精度の高い音響レベルの発音矯正をしたいときは、上のタブからいつでも Gemini / OpenAI / 自宅AI へ切り替えられます。
            </p>
          </div>
        )}

        {settings.aiProvider !== 'local' && (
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
        )}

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

      {/* Content Maintenance (AI Proofreading) */}
      {onOpenMaintenance && (
        <section className="settings-group" aria-label="表現メンテナンス">
          <h2 className="settings-group__title">表現メンテナンス（AI校正）</h2>
          <p style={{ fontSize: 13, color: 'var(--ink-secondary)', lineHeight: 1.5 }}>
            現在のモデル: <strong>{getActiveModelDisplayLabel(settings)}</strong>
            <br />
            保存フレーズ <strong>{phrases.length}</strong> 件・自作シーン{' '}
            <strong>{customScenarios.length}</strong> 件の中から、おすすめ度の高い改善だけを選択式で更新できます。
          </p>
          <button
            id="settings-open-maintenance-btn"
            type="button"
            className="btn-sage"
            style={{ width: '100%' }}
            onClick={onOpenMaintenance}
          >
            <SparklesIcon size={15} />
            表現メンテナンスを開く
          </button>
        </section>
      )}

      {/* Backup (Save / Restore) & Local Merge */}
      <section className="settings-group" aria-label="バックアップ保存とリストア">
        <h2 className="settings-group__title">バックアップ（保存・リストア）</h2>

        <p style={{ fontSize: 13, color: 'var(--ink-secondary)', lineHeight: 1.5 }}>
          フレーズ帳 <strong>{phrases.length}</strong> 件 · 会話履歴 <strong>{sessions.length}</strong> 件 · 自作シナリオ{' '}
          <strong>{customScenarios.length}</strong> 件（この端末のIndexedDBのみに保存）
        </p>

        <div className="stack-sm">
          <button
            id="export-backup-btn"
            type="button"
            className="btn-secondary"
            style={{ width: '100%' }}
            onClick={handleExportBackup}
          >
            バックアップを保存（JSON書き出し）
          </button>

          <input
            ref={restoreFileInputRef}
            id="restore-backup-file"
            type="file"
            accept="application/json,.json"
            style={{ display: 'none' }}
            onChange={(e) => void handleRestoreFileChange(e)}
          />
          <button
            id="restore-backup-btn"
            type="button"
            className="btn-secondary"
            style={{ width: '100%' }}
            onClick={() => restoreFileInputRef.current?.click()}
          >
            バックアップから復元（リストア）
          </button>
        </div>

        {pendingRestore && (
          <div id="restore-confirm-box" className="alert-box alert-box--warn" role="alertdialog" aria-label="リストア確認">
            <p style={{ fontWeight: 700, margin: '0 0 4px' }}>
              このバックアップで端末データを置き換えますか？
            </p>
            <p style={{ margin: '0 0 8px', fontSize: 12 }}>
              ファイル: <strong>{pendingRestore.fileName}</strong>
              <br />
              書き出し日時: {new Date(pendingRestore.item.data.exportedAt).toLocaleString('ja-JP')}
              <br />
              内容: フレーズ <strong>{pendingRestore.item.data.phrases.length}</strong> 件・会話履歴{' '}
              <strong>{pendingRestore.item.data.sessions.length}</strong> 件・自作シナリオ{' '}
              <strong>{pendingRestore.item.data.customScenarios?.length ?? 0}</strong> 件
              <br />
              ※復元時は削除記録をリセットして復元時刻を付けるため、直後にDrive同期しても再び消えません（APIキー等は維持）。
            </p>
            <div className="review-btn-pair">
              <button
                id="restore-cancel-btn"
                type="button"
                className="btn-secondary"
                onClick={() => setPendingRestore(null)}
              >
                キャンセル
              </button>
              <button
                id="restore-confirm-btn"
                type="button"
                className="btn-primary"
                onClick={() => void handleConfirmRestore()}
              >
                この内容で復元する
              </button>
            </div>
          </div>
        )}

        <ToggleRow
          id="import-apply-preferences"
          label="復元・マージ時に設定（音声・表示等）も反映する"
          checked={applyImportedPreferences}
          onChange={setApplyImportedPreferences}
        />

        <div style={{ paddingTop: 10, borderTop: '1px solid var(--line-soft)' }} className="stack-sm">
          <span className="field-label" style={{ margin: 0 }}>
            複数JSONのマージ取り込み（統合用）
          </span>
          <input
            ref={fileInputRef}
            id="import-backup-file"
            type="file"
            accept="application/json,.json"
            multiple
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
            複数JSONをマージ取り込み（削除反映・複数選択可）
          </button>
          <p className="field-helper" style={{ margin: 0 }}>
            ※「リストア」は選んだ1ファイルの内容へ丸ごと戻す（誤削除の救出含む）操作、「マージ」は別端末・旧バージョンのJSONを重複排除＆削除記録反映で統合する操作です。
          </p>
        </div>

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
            <>
              <button
                id="clear-local-data-btn"
                type="button"
                className="btn-text"
                style={{ color: 'var(--ink-tertiary)' }}
                disabled={phrases.length === 0 && sessions.length === 0 && customScenarios.length === 0}
                onClick={() => setConfirmClear(true)}
              >
                <TrashIcon size={14} />
                フレーズ帳・会話履歴をすべて削除
              </button>
              <p className="field-helper" style={{ margin: '2px 0 0' }}>
                ※この端末の初期化のみ（Google Drive 側へ削除は伝播しません）。
              </p>
            </>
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

      {/* Google Drive Sync (Local-First + Tombstones) */}
      <section className="settings-group" aria-label="Google Drive同期">
        <h2 className="settings-group__title">Google Drive 同期（双方向マージ・削除反映）</h2>

        <p style={{ fontSize: 12.5, color: 'var(--ink-secondary)', lineHeight: 1.5 }}>
          普段の読み書きは高速なローカル保存（IndexedDB）のまま、必要なときだけGoogle Driveと差分マージ同期します。ゴミ箱ボタンで個別に削除した項目は同期時に相手側からも削除され、復活しません（端末初期化の全削除はDriveへ伝播しません）。
          {settings.lastDriveSyncAt && (
            <>
              <br />
              最終同期: <strong>{new Date(settings.lastDriveSyncAt).toLocaleString('ja-JP')}</strong>
            </>
          )}
        </p>

        <div>
          <label htmlFor="drive-client-id-input" className="field-label">
            Google OAuth クライアントID
          </label>
          <input
            id="drive-client-id-input"
            type="text"
            className="field-input"
            placeholder="xxxxx.apps.googleusercontent.com"
            value={driveClientIdDraft}
            onChange={(e) => setDriveClientIdDraft(e.target.value)}
            autoComplete="off"
            spellCheck={false}
          />
        </div>

        <div>
          <label htmlFor="drive-scope-select" className="field-label">
            保存範囲（最小権限スコープ）
          </label>
          <select
            id="drive-scope-select"
            className="field-select"
            value={settings.driveSyncScope}
            onChange={(e) =>
              void updateSettings({ driveSyncScope: e.target.value as DriveSyncScope })
            }
          >
            <option value="appdata">アプリ専用領域（drive.appdata・非表示・推奨）</option>
            <option value="file">マイドライブに専用ファイル作成（drive.file）</option>
          </select>
        </div>

        <div className="review-btn-pair">
          <button
            id="drive-save-client-id-btn"
            type="button"
            className="btn-secondary"
            onClick={() => void handleSaveDriveClientId()}
          >
            IDを保存
          </button>
          <button
            id="drive-sync-now-btn"
            type="button"
            className="btn-sage"
            disabled={driveSyncing || !driveClientIdDraft.trim()}
            onClick={() => void handleDriveSync()}
          >
            {driveSyncing ? '同期中...' : '今すぐ同期'}
          </button>
        </div>

        {driveFeedback && (
          <div
            className={`alert-box ${driveFeedback.ok ? 'alert-box--ok' : 'alert-box--err'}`}
            role={driveFeedback.ok ? 'status' : 'alert'}
          >
            {driveFeedback.message}
          </div>
        )}

        <details className="settings-details">
          <summary>初回セットアップ手順（3ステップ）</summary>
          <ol className="field-helper" style={{ paddingLeft: 18, marginTop: 6, lineHeight: 1.55 }}>
            <li>Google Cloud ConsoleでGoogle Drive APIを有効化</li>
            <li>
              OAuth同意画面（外部・テストユーザーに自分のみ登録）とWebクライアントIDを作成
            </li>
            <li>
              「承認済みJavaScript生成元」に{' '}
              <code>{typeof window !== 'undefined' ? window.location.origin : 'https://totatake.github.io'}</code>{' '}
              を登録して上記に入力
            </li>
          </ol>
          <p className="field-helper" style={{ marginTop: 4 }}>
            ※各APIキー・アクセストークン・生音声はGoogle Driveへ一切送信されません。
          </p>
        </details>

        <details id="drive-advanced-details" className="settings-details">
          <summary>高度な同期オプション（この端末でDriveを上書き）</summary>
          <div className="stack-sm" style={{ marginTop: 8 }}>
            <p className="field-helper" style={{ margin: 0 }}>
              バックアップから過去時点へリストアした後など、Google Drive 上の同期ファイルもこの端末の内容で丸ごと置き換えたい場合のみ使用します（通常は上の「今すぐ同期」を使ってください）。
            </p>
            {!confirmDriveOverwrite ? (
              <button
                id="drive-overwrite-btn"
                type="button"
                className="btn-secondary"
                style={{ width: '100%' }}
                disabled={driveSyncing || !driveClientIdDraft.trim()}
                onClick={() => setConfirmDriveOverwrite(true)}
              >
                この端末の内容でDriveを上書き
              </button>
            ) : (
              <div className="alert-box alert-box--warn stack-sm" role="alertdialog" aria-label="Drive上書き確認">
                <p style={{ margin: 0, fontWeight: 700, fontSize: 12.5 }}>
                  Google Drive の内容を、この端末（フレーズ {phrases.length}件・履歴 {sessions.length}件・自作 {customScenarios.length}件）で上書きしますか？
                </p>
                <div className="review-btn-pair">
                  <button
                    id="drive-overwrite-cancel"
                    type="button"
                    className="btn-secondary"
                    onClick={() => setConfirmDriveOverwrite(false)}
                  >
                    キャンセル
                  </button>
                  <button
                    id="drive-overwrite-confirm"
                    type="button"
                    className="btn-primary"
                    style={{ background: 'var(--danger-ink)' }}
                    disabled={driveSyncing || !driveClientIdDraft.trim()}
                    onClick={() => void handleConfirmDriveOverwrite()}
                  >
                    本当にDriveを上書きする
                  </button>
                </div>
              </div>
            )}
          </div>
        </details>
      </section>

      {/* In-App Study Goal Settings */}
      <section className="settings-group" aria-label="学習目標">
        <h2 className="settings-group__title">学習目標（アプリ内管理）</h2>

        <div>
          <span className="field-label">1日の目標学習時間</span>
          <div className="segmented-control segmented-control--4">
            {[3, 5, 10, 15].map((mins) => {
              const active = settings.dailyGoalMinutes === mins;
              return (
                <button
                  key={mins}
                  id={`setting-goal-${mins}`}
                  type="button"
                  className={`segmented-control__item ${active ? 'segmented-control__item--active' : ''}`}
                  onClick={() => void updateSettings({ dailyGoalMinutes: mins })}
                >
                  {mins}分
                </button>
              );
            })}
          </div>
        </div>

        <div className="row-between" style={{ gap: 10 }}>
          <label htmlFor="setting-reminder-time" className="field-label" style={{ margin: 0 }}>
            目標学習時刻（目安）
          </label>
          <input
            id="setting-reminder-time"
            type="time"
            className="field-input"
            style={{ width: 'auto', minHeight: 36, padding: '5px 10px' }}
            value={settings.reminderTime}
            onChange={(e) => void updateSettings({ reminderTime: e.target.value })}
          />
        </div>
        <p className="field-helper" style={{ marginTop: 0 }}>
          外部カレンダーへは登録せず、アプリ内のホーム目標バーと「記録」タブのカレンダーだけで管理します。
        </p>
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

        <div className="stack-sm">
          <div className="row-between" style={{ gap: 8 }}>
            <span className="field-label" style={{ margin: 0 }}>AI 読み上げ音声</span>
            {settings.ttsEngine === 'ai' && (
              <span style={{ fontSize: 11.5, color: 'var(--coach-ink)', fontWeight: 600 }}>
                {getActiveTtsLabel(settings)}
              </span>
            )}
          </div>
          <div className="segmented-control">
            <button
              id="tts-engine-browser"
              type="button"
              className={`segmented-control__item ${
                settings.ttsEngine === 'browser' ? 'segmented-control__item--active' : ''
              }`}
              onClick={() => void updateSettings({ ttsEngine: 'browser' })}
            >
              標準音声（無料）
            </button>
            <button
              id="tts-engine-ai"
              type="button"
              className={`segmented-control__item ${
                settings.ttsEngine === 'ai' ? 'segmented-control__item--active' : ''
              }`}
              onClick={() => void updateSettings({ ttsEngine: 'ai' })}
            >
              高音質 AI 音声
            </button>
          </div>

          {settings.ttsEngine === 'browser' && (
            <div className="stack-sm" style={{ paddingTop: 2 }}>
              <ToggleRow
                id="setting-tts-prewarm"
                label="話し始めの音割れ対策（無音プリウォーム）"
                checked={settings.ttsAudioPrewarm}
                onChange={(checked) => void updateSettings({ ttsAudioPrewarm: checked })}
              />
              <div className="row-between" style={{ alignItems: 'center', gap: 8 }}>
                <p className="field-helper" style={{ margin: 0, flex: 1 }}>
                  標準音声の再生直前に約0.2秒の極小無音でスピーカーを先に起こします。冒頭が乱れる端末でONにしてお試しください。
                </p>
                <button
                  id="test-browser-tts-btn"
                  type="button"
                  className="msg-audio-btn"
                  style={{ flexShrink: 0 }}
                  onClick={() => handlePreviewTts('browser')}
                >
                  <VolumeIcon size={13} />
                  {ttsPreviewBusy === 'browser' ? '準備中...' : '試聴する'}
                </button>
              </div>
            </div>
          )}

          {settings.ttsEngine === 'ai' && (
            <div className="stack-sm" style={{ paddingTop: 2 }}>
              <div className="row-between" style={{ gap: 8 }}>
                <label htmlFor="setting-ai-tts-voice" className="field-label" style={{ margin: 0, flexShrink: 0 }}>
                  声のタイプ
                </label>
                <button
                  id="test-ai-tts-btn"
                  type="button"
                  className="msg-audio-btn"
                  onClick={() => handlePreviewTts('ai')}
                >
                  <VolumeIcon size={13} />
                  {ttsPreviewBusy === 'ai' ? '準備中...' : '試聴する'}
                </button>
              </div>
              <select
                id="setting-ai-tts-voice"
                className="field-select"
                value={settings.aiTtsVoice}
                onChange={(e) => void updateSettings({ aiTtsVoice: e.target.value })}
              >
                <option value="auto">おすすめ自動（Gemini: Kore / OpenAI: nova）</option>
                <optgroup label="Gemini 音声">
                  {GEMINI_TTS_VOICES.map((voice) => (
                    <option key={voice} value={voice}>
                      {voice}
                    </option>
                  ))}
                </optgroup>
                <optgroup label="OpenAI 音声">
                  {OPENAI_TTS_VOICES.map((voice) => (
                    <option key={voice} value={voice}>
                      {voice}
                    </option>
                  ))}
                </optgroup>
              </select>

              {(settings.aiProvider === 'openai_compatible' ||
                settings.customTtsBaseUrl.trim().length > 0) && (
                <div>
                  <label htmlFor="setting-ai-tts-custom-voice" className="field-label">
                    カスタム声ID（Kokoro / Piper等・任意）
                  </label>
                  <input
                    id="setting-ai-tts-custom-voice"
                    type="text"
                    className="field-input"
                    placeholder="例: af_heart"
                    value={settings.aiTtsVoice === 'auto' ? '' : settings.aiTtsVoice}
                    onChange={(e) =>
                      void updateSettings({ aiTtsVoice: e.target.value.trim() || 'auto' })
                    }
                  />
                </div>
              )}

              <details className="settings-details">
                <summary>自宅AI・互換TTSエンドポイント（任意）</summary>
                <div className="stack-sm" style={{ marginTop: 10 }}>
                  <div>
                    <label htmlFor="setting-custom-tts-url" className="field-label">
                      TTS Base URL（OpenAI互換 /audio/speech）
                    </label>
                    <input
                      id="setting-custom-tts-url"
                      type="url"
                      className="field-input"
                      placeholder="例: https://home.tailnet.ts.net/v1"
                      value={settings.customTtsBaseUrl}
                      onChange={(e) => void updateSettings({ customTtsBaseUrl: e.target.value })}
                    />
                  </div>
                  <div>
                    <label htmlFor="setting-custom-tts-model" className="field-label">
                      TTSモデル名
                    </label>
                    <input
                      id="setting-custom-tts-model"
                      type="text"
                      className="field-input"
                      placeholder="tts-1 / kokoro"
                      value={settings.customTtsModel}
                      onChange={(e) => void updateSettings({ customTtsModel: e.target.value })}
                    />
                  </div>
                </div>
              </details>
              <p className="field-helper" style={{ marginTop: 0 }}>
                英語セリフのみ AI 音声で再生し、同じ文はメモリキャッシュで再利用します。接続できない時や日本語は自動で標準音声に切り替わります。
              </p>
            </div>
          )}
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
        <div className="row-between" style={{ fontSize: 13 }}>
          <span style={{ color: 'var(--ink-secondary)', fontWeight: 600 }}>バージョン</span>
          <strong id="settings-app-version" style={{ fontFamily: 'var(--font-display)' }}>
            v{APP_VERSION}（キャッシュ {SW_CACHE_VERSION}）
          </strong>
        </div>
        <p className="field-helper" style={{ marginTop: 0 }}>
          LingoPaceはPorts &amp; Adapters設計（<code>src/core/</code>・<code>src/ports/</code>）で構築されているため、会話ロジック・マルチAI連携・FSRSフレーズ帳ロジックをそのままReact Native (Expo)アプリへ再利用できます。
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
