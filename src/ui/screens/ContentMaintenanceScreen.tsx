import { useMemo, useState } from 'react';
import { getActiveModelDisplayLabel, getActiveModelId } from '../../core/ai/clientFactory';
import {
  MAX_PHRASES_PER_AUDIT,
  POLISH_CATEGORY_LABELS,
  POLISH_PRIORITY_LABELS,
  applyScenarioPolishProposals,
  selectPhrasesForAudit,
  type PhrasePolishField,
  type PhrasePolishProposal,
  type ScenarioPolishProposal,
} from '../../core/maintenance/contentPolish';
import {
  applyPhraseContentUpdate,
  isReactionPhrase,
  markPhrasesAudited,
} from '../../core/phrasebook/phrasebook';
import { LEVEL_LABELS } from '../../core/scenarios/scenarios';
import { useApp } from '../context/appContextStore';
import {
  CheckIcon,
  ChevronLeftIcon,
  SparklesIcon,
  VolumeIcon,
} from '../components/Icons';

type ContentMaintenanceScreenProps = {
  initialTab?: 'phrases' | 'scenarios';
  focusScenarioId?: string;
  onBack: () => void;
  onOpenSettings: () => void;
};

const FIELD_LABEL_JA: Record<PhrasePolishField, string> = {
  english: '英語表現',
  japanese: '日本語',
  simpleAlternative: 'シンプル版',
  nuanceNote: 'メモ・解説',
  promptEn: '相手の発言（英語）',
};

function formatShortModelLabel(modelId?: string): string {
  if (!modelId) return '不明';
  const idx = modelId.indexOf(':');
  return idx >= 0 ? modelId.slice(idx + 1) : modelId;
}

export function ContentMaintenanceScreen({
  initialTab = 'phrases',
  focusScenarioId,
  onBack,
  onOpenSettings,
}: ContentMaintenanceScreenProps) {
  const {
    phrases,
    customScenarios,
    settings,
    isLiveMode,
    providerLabel,
    getAiClient,
    savePhrasesBatch,
    saveCustomScenario,
    player,
  } = useApp();

  const [activeTab, setActiveTab] = useState<'phrases' | 'scenarios'>(initialTab);
  const [includeAudited, setIncludeAudited] = useState(false);

  // Phrase tab state
  const [phraseBusy, setPhraseBusy] = useState(false);
  const [phraseError, setPhraseError] = useState<string | null>(null);
  const [phraseNotice, setPhraseNotice] = useState<string | null>(null);
  const [phraseCheckedCount, setPhraseCheckedCount] = useState<number | null>(null);
  const [phraseProposals, setPhraseProposals] = useState<PhrasePolishProposal[]>([]);
  const [selectedPhraseIds, setSelectedPhraseIds] = useState<string[]>([]);
  const [showMediumPhrases, setShowMediumPhrases] = useState(false);

  // Custom scenario tab state
  const [selectedScenarioId, setSelectedScenarioId] = useState<string>(
    () => focusScenarioId ?? customScenarios[0]?.id ?? ''
  );
  const [scenarioBusy, setScenarioBusy] = useState(false);
  const [scenarioError, setScenarioError] = useState<string | null>(null);
  const [scenarioNotice, setScenarioNotice] = useState<string | null>(null);
  const [auditedScenarioId, setAuditedScenarioId] = useState<string | null>(null);
  const [scenarioProposals, setScenarioProposals] = useState<ScenarioPolishProposal[]>([]);
  const [selectedScenarioProposalIds, setSelectedScenarioProposalIds] = useState<string[]>([]);
  const [showMediumScenarios, setShowMediumScenarios] = useState(false);

  const activeModelId = getActiveModelId(settings);
  const activeModelDisplay = getActiveModelDisplayLabel(settings);

  const phraseSelection = useMemo(
    () =>
      selectPhrasesForAudit(phrases, activeModelId, {
        includeAlreadyAudited: includeAudited,
        limit: MAX_PHRASES_PER_AUDIT,
      }),
    [phrases, activeModelId, includeAudited]
  );

  const phraseById = useMemo(
    () => new Map(phrases.map((item) => [item.id, item])),
    [phrases]
  );

  const highPhraseProposals = useMemo(
    () => phraseProposals.filter((p) => p.priority === 'high'),
    [phraseProposals]
  );
  const mediumPhraseProposals = useMemo(
    () => phraseProposals.filter((p) => p.priority === 'medium'),
    [phraseProposals]
  );
  const selectedPhraseSet = useMemo(() => new Set(selectedPhraseIds), [selectedPhraseIds]);

  const activeScenario = useMemo(
    () => customScenarios.find((s) => s.id === selectedScenarioId) ?? customScenarios[0] ?? null,
    [customScenarios, selectedScenarioId]
  );

  const activeScenarioProposals = useMemo(
    () => (activeScenario && auditedScenarioId === activeScenario.id ? scenarioProposals : []),
    [activeScenario, auditedScenarioId, scenarioProposals]
  );
  const highScenarioProposals = useMemo(
    () => activeScenarioProposals.filter((p) => p.priority === 'high'),
    [activeScenarioProposals]
  );
  const mediumScenarioProposals = useMemo(
    () => activeScenarioProposals.filter((p) => p.priority === 'medium'),
    [activeScenarioProposals]
  );
  const selectedScenarioProposalSet = useMemo(
    () => new Set(selectedScenarioProposalIds),
    [selectedScenarioProposalIds]
  );

  const togglePhraseSelection = (id: string) => {
    setSelectedPhraseIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const toggleScenarioProposalSelection = (id: string) => {
    setSelectedScenarioProposalIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleSelectScenario = (id: string) => {
    setSelectedScenarioId(id);
    setScenarioError(null);
    setScenarioNotice(null);
    if (auditedScenarioId !== id) {
      setScenarioProposals([]);
      setSelectedScenarioProposalIds([]);
      setShowMediumScenarios(false);
    }
  };

  const handleRunPhraseAudit = async () => {
    if (phraseBusy) return;
    setPhraseError(null);
    setPhraseNotice(null);

    const batch = phraseSelection.batch;
    if (batch.length === 0) {
      setPhraseNotice('チェック対象の未校正フレーズはありません。');
      return;
    }

    setPhraseBusy(true);
    try {
      const client = getAiClient();
      if (!client.auditPhrases) {
        setPhraseNotice(
          '表現の AI 校正を利用するには、設定画面で AI プロバイダを接続してください。'
        );
        return;
      }

      const result = await client.auditPhrases({
        phrases: batch,
        modelLabel: activeModelId,
      });

      if (result.source === 'unavailable') {
        setPhraseProposals([]);
        setSelectedPhraseIds([]);
        setPhraseCheckedCount(null);
        setPhraseNotice(
          result.noticeJa ??
            'AI 接続時に校正を実行できます。設定画面でモデルを選択してください。'
        );
        return;
      }

      const proposedIds = new Set(result.proposals.map((p) => p.phraseId));
      const cleanIds = result.checkedIds.filter((id) => !proposedIds.has(id));
      if (cleanIds.length > 0) {
        const stamped = markPhrasesAudited(phrases, cleanIds, activeModelId, Date.now());
        if (stamped.changed.length > 0) {
          await savePhrasesBatch(stamped.changed);
        }
      }

      setPhraseCheckedCount(result.checkedIds.length);
      setPhraseProposals(result.proposals);
      setSelectedPhraseIds(
        result.proposals.filter((p) => p.priority === 'high').map((p) => p.phraseId)
      );
      setShowMediumPhrases(false);

      if (result.proposals.length === 0) {
        setPhraseNotice(
          `${result.checkedIds.length} 件をチェックしましたが、修正が必要な表現は見つかりませんでした。`
        );
      }
    } catch (err) {
      setPhraseError(
        err instanceof Error
          ? err.message
          : 'フレーズの AI チェックに失敗しました。通信環境と API 設定を確認してください。'
      );
    } finally {
      setPhraseBusy(false);
    }
  };

  const handleApplyPhraseProposals = async () => {
    const toApply = phraseProposals.filter((p) => selectedPhraseSet.has(p.phraseId));
    if (toApply.length === 0) return;

    const now = Date.now();
    let working = phrases;
    const touchedIds = new Set<string>();
    const deleteIds: string[] = [];

    for (const proposal of toApply) {
      const res = applyPhraseContentUpdate(
        working,
        proposal.phraseId,
        {
          english: proposal.after.english,
          japanese: proposal.after.japanese,
          simpleAlternative: proposal.after.simpleAlternative,
          nuanceNote: proposal.after.nuanceNote,
          ...(proposal.after.promptEn !== undefined
            ? { promptEn: proposal.after.promptEn }
            : {}),
          polishedAt: now,
          polishedByModel: activeModelId,
        },
        now
      );
      working = res.phrases;
      if (res.updated) {
        touchedIds.add(res.updated.id);
      }
      if (res.removedDuplicateId) {
        deleteIds.push(res.removedDuplicateId);
        touchedIds.delete(res.removedDuplicateId);
      }
    }

    const updatedItems = working.filter((item) => touchedIds.has(item.id));
    await savePhrasesBatch(updatedItems, deleteIds);

    const appliedIdSet = new Set(toApply.map((p) => p.phraseId));
    setPhraseProposals((prev) => prev.filter((p) => !appliedIdSet.has(p.phraseId)));
    setSelectedPhraseIds([]);
    setPhraseError(null);
    const dupSuffix =
      deleteIds.length > 0 ? `（重複した ${deleteIds.length} 件を安全に統合）` : '';
    setPhraseNotice(
      `${toApply.length} 件を更新しました${dupSuffix}。FSRS の復習予定・定着度はそのまま維持されています。`
    );
  };

  const handleRunScenarioAudit = async () => {
    if (scenarioBusy || !activeScenario) return;
    setScenarioError(null);
    setScenarioNotice(null);
    setScenarioBusy(true);

    try {
      const client = getAiClient();
      if (!client.auditCustomScenario) {
        setScenarioNotice(
          '自作シーンの AI 校正を利用するには、設定画面で AI プロバイダを接続してください。'
        );
        return;
      }

      const result = await client.auditCustomScenario({
        scenario: activeScenario,
        modelLabel: activeModelId,
      });

      if (result.source === 'unavailable') {
        setScenarioProposals([]);
        setSelectedScenarioProposalIds([]);
        setAuditedScenarioId(null);
        setScenarioNotice(
          result.noticeJa ??
            'AI 接続時に校正を実行できます。設定画面でモデルを選択してください。'
        );
        return;
      }

      setAuditedScenarioId(activeScenario.id);
      setScenarioProposals(result.proposals);
      setSelectedScenarioProposalIds(
        result.proposals.filter((p) => p.priority === 'high').map((p) => p.id)
      );
      setShowMediumScenarios(false);

      if (result.proposals.length === 0) {
        await saveCustomScenario({
          ...activeScenario,
          polishedAt: Date.now(),
          polishedByModel: activeModelId,
        });
        setScenarioNotice(
          `「${activeScenario.titleJa}」をチェックしましたが、修正が必要な表現は見つかりませんでした。`
        );
      }
    } catch (err) {
      setScenarioError(
        err instanceof Error
          ? err.message
          : '自作シーンの AI チェックに失敗しました。通信環境と API 設定を確認してください。'
      );
    } finally {
      setScenarioBusy(false);
    }
  };

  const handleApplyScenarioProposals = async () => {
    if (!activeScenario) return;
    const { scenario: nextScenario, appliedCount } = applyScenarioPolishProposals(
      activeScenario,
      activeScenarioProposals,
      selectedScenarioProposalSet,
      activeModelId,
      Date.now()
    );
    if (appliedCount === 0) return;

    await saveCustomScenario(nextScenario);
    setScenarioProposals((prev) =>
      prev.filter((p) => !selectedScenarioProposalSet.has(p.id))
    );
    setSelectedScenarioProposalIds([]);
    setScenarioError(null);
    setScenarioNotice(
      `「${activeScenario.titleJa}」の ${appliedCount} 項目を更新しました。過去の会話履歴との紐づけはそのまま維持されています。`
    );
  };

  const renderPhraseProposalCard = (proposal: PhrasePolishProposal) => {
    const checked = selectedPhraseSet.has(proposal.phraseId);
    const original = phraseById.get(proposal.phraseId);
    const isReaction = original ? isReactionPhrase(original) : Boolean(proposal.before.promptEn);

    return (
      <article
        key={proposal.phraseId}
        className={`polish-card ${checked ? 'polish-card--selected' : ''}`}
      >
        <div className="polish-card__head">
          <label className="polish-check">
            <input
              type="checkbox"
              data-polish-phrase-check={proposal.phraseId}
              checked={checked}
              onChange={() => togglePhraseSelection(proposal.phraseId)}
            />
            <span
              className={`polish-priority-badge polish-priority-badge--${proposal.priority}`}
            >
              {POLISH_PRIORITY_LABELS[proposal.priority]}
            </span>
          </label>
          <div className="polish-card__tags">
            {isReaction && (
              <span className="review-kind-badge review-kind-badge--reaction">
                リアクション返答
              </span>
            )}
            <span className="level-badge">{POLISH_CATEGORY_LABELS[proposal.category]}</span>
          </div>
        </div>

        <p className="polish-card__reason">{proposal.reasonJa}</p>

        <div className="polish-diff-list">
          {proposal.changedFields.map((field) => {
            const beforeVal = proposal.before[field] ?? '';
            const afterVal = proposal.after[field] ?? '';
            return (
              <div key={field} className="polish-diff-box">
                <span className="polish-diff-label">{FIELD_LABEL_JA[field]}</span>
                {beforeVal && <p className="polish-diff-before">前: {beforeVal}</p>}
                <p className="polish-diff-after">後: {afterVal}</p>
              </div>
            );
          })}
        </div>

        <div className="polish-card__foot">
          <button
            type="button"
            className="msg-audio-btn"
            onClick={() => {
              player.unlock?.();
              void player.speakText(proposal.after.english, 'en-US', {
                rate: settings.speechRate,
              });
            }}
          >
            <VolumeIcon size={13} />
            聞く（更新後）
          </button>
        </div>
      </article>
    );
  };

  const renderScenarioProposalCard = (proposal: ScenarioPolishProposal) => {
    const checked = selectedScenarioProposalSet.has(proposal.id);
    const showEnglishDiff =
      proposal.after.english !== undefined &&
      proposal.after.english !== (proposal.before.english ?? '');
    const showJapaneseDiff =
      proposal.after.japanese !== undefined &&
      proposal.after.japanese !== (proposal.before.japanese ?? '');
    const showTipDiff =
      proposal.after.tipJa !== undefined &&
      proposal.after.tipJa !== (proposal.before.tipJa ?? '');
    const showTextDiff =
      proposal.after.text !== undefined &&
      proposal.after.text !== (proposal.before.text ?? '');

    return (
      <article
        key={proposal.id}
        className={`polish-card ${checked ? 'polish-card--selected' : ''}`}
      >
        <div className="polish-card__head">
          <label className="polish-check">
            <input
              type="checkbox"
              data-polish-scenario-check={proposal.id}
              checked={checked}
              onChange={() => toggleScenarioProposalSelection(proposal.id)}
            />
            <span
              className={`polish-priority-badge polish-priority-badge--${proposal.priority}`}
            >
              {POLISH_PRIORITY_LABELS[proposal.priority]}
            </span>
          </label>
          <div className="polish-card__tags">
            <span className="review-kind-badge review-kind-badge--reaction">
              {proposal.fieldLabelJa}
            </span>
            <span className="level-badge">{POLISH_CATEGORY_LABELS[proposal.category]}</span>
          </div>
        </div>

        <p className="polish-card__reason">{proposal.reasonJa}</p>

        <div className="polish-diff-list">
          {showEnglishDiff && (
            <div className="polish-diff-box">
              <span className="polish-diff-label">英語表現</span>
              {proposal.before.english && (
                <p className="polish-diff-before">前: {proposal.before.english}</p>
              )}
              <p className="polish-diff-after">後: {proposal.after.english}</p>
            </div>
          )}
          {showJapaneseDiff && (
            <div className="polish-diff-box">
              <span className="polish-diff-label">日本語訳</span>
              {proposal.before.japanese && (
                <p className="polish-diff-before">前: {proposal.before.japanese}</p>
              )}
              <p className="polish-diff-after">後: {proposal.after.japanese}</p>
            </div>
          )}
          {showTipDiff && (
            <div className="polish-diff-box">
              <span className="polish-diff-label">ワンポイント</span>
              {proposal.before.tipJa && (
                <p className="polish-diff-before">前: {proposal.before.tipJa}</p>
              )}
              <p className="polish-diff-after">後: {proposal.after.tipJa}</p>
            </div>
          )}
          {showTextDiff && (
            <div className="polish-diff-box">
              <span className="polish-diff-label">ミッション</span>
              {proposal.before.text && (
                <p className="polish-diff-before">前: {proposal.before.text}</p>
              )}
              <p className="polish-diff-after">後: {proposal.after.text}</p>
            </div>
          )}
        </div>

        {proposal.after.english && (
          <div className="polish-card__foot">
            <button
              type="button"
              className="msg-audio-btn"
              onClick={() => {
                player.unlock?.();
                void player.speakText(proposal.after.english ?? '', 'en-US', {
                  rate: settings.speechRate,
                });
              }}
            >
              <VolumeIcon size={13} />
              聞く（更新後）
            </button>
          </div>
        )}
      </article>
    );
  };

  return (
    <main className="screen-scroll">
      <header className="maintenance-header">
        <button
          id="maintenance-back-btn"
          type="button"
          className="icon-btn"
          aria-label="戻る"
          onClick={onBack}
        >
          <ChevronLeftIcon size={18} />
        </button>
        <div className="maintenance-header__titles">
          <h1 className="home-title" style={{ fontSize: 19 }}>
            表現メンテナンス
          </h1>
          <p className="home-subtitle">おすすめ度の高い改善だけを選択式で更新</p>
        </div>
        <span className={`mode-tag ${isLiveMode ? 'mode-tag--live' : 'mode-tag--demo'}`}>
          <span aria-hidden="true">●</span>
          {providerLabel}
        </span>
      </header>

      <section className="maintenance-model-card" aria-label="使用するAIモデル">
        <div className="row-between" style={{ gap: 8, alignItems: 'flex-start' }}>
          <div style={{ minWidth: 0 }}>
            <span className="maintenance-model-card__eyebrow">校正に使う現在のモデル</span>
            <p id="maintenance-active-model" className="maintenance-model-card__name">
              {activeModelDisplay}
            </p>
          </div>
          <button
            id="maintenance-switch-model-btn"
            type="button"
            className="btn-secondary maintenance-switch-btn"
            onClick={onOpenSettings}
          >
            モデル変更
          </button>
        </div>
        <p className="maintenance-model-card__desc">
          普段の軽いモデルで作った表現を、強いモデルへ切り替えてまとめて見直せます。すでに自然な表現は提案されません。
        </p>
      </section>

      <div
        className="segmented-control"
        style={{ marginBottom: 14 }}
        role="tablist"
        aria-label="メンテナンス対象"
      >
        <button
          id="maintenance-tab-phrases"
          type="button"
          role="tab"
          aria-selected={activeTab === 'phrases'}
          className={`segmented-control__item ${
            activeTab === 'phrases' ? 'segmented-control__item--active' : ''
          }`}
          onClick={() => setActiveTab('phrases')}
        >
          保存フレーズ ({phrases.length})
        </button>
        <button
          id="maintenance-tab-scenarios"
          type="button"
          role="tab"
          aria-selected={activeTab === 'scenarios'}
          className={`segmented-control__item ${
            activeTab === 'scenarios' ? 'segmented-control__item--active' : ''
          }`}
          onClick={() => setActiveTab('scenarios')}
        >
          自作シーン ({customScenarios.length})
        </button>
      </div>

      {activeTab === 'phrases' ? (
        <div className="stack-md">
          {phrases.length === 0 ? (
            <div className="empty-state">
              <p style={{ fontWeight: 700, color: 'var(--ink-primary)' }}>
                保存されたフレーズがまだありません
              </p>
              <p style={{ fontSize: 12.5 }}>
                会話やフレーズ帳で表現が貯まると、ここでまとめて校正できます。
              </p>
            </div>
          ) : (
            <>
              <section className="maintenance-control-card" aria-label="フレーズチェック設定">
                <div className="row-between" style={{ gap: 8, flexWrap: 'wrap' }}>
                  <p className="maintenance-count-text">
                    未チェック・別モデル{' '}
                    <strong>{phraseSelection.pendingCount}</strong> 件 / 全{' '}
                    <strong>{phrases.length}</strong> 件
                  </p>
                  {phraseSelection.auditedByCurrentCount > 0 && (
                    <span className="level-badge">
                      校正済 {phraseSelection.auditedByCurrentCount} 件
                    </span>
                  )}
                </div>

                <label className="maintenance-checkbox-row" htmlFor="maintenance-include-audited">
                  <input
                    id="maintenance-include-audited"
                    type="checkbox"
                    checked={includeAudited}
                    onChange={(e) => setIncludeAudited(e.target.checked)}
                  />
                  <span>今のモデルでチェック済みのフレーズも含める</span>
                </label>

                {!isLiveMode && (
                  <div className="alert-box alert-box--warn" role="status">
                    デモモード中は誤検知を防ぐため自動校正を停止しています。設定画面で Gemini・OpenAI・Claude・互換 AI（または対応端末の内蔵 AI）を接続してから実行してください。
                  </div>
                )}

                <button
                  id="maintenance-run-phrases-btn"
                  type="button"
                  className="btn-primary"
                  style={{ width: '100%' }}
                  disabled={phraseBusy || !isLiveMode || phraseSelection.batch.length === 0}
                  onClick={() => void handleRunPhraseAudit()}
                >
                  <SparklesIcon size={16} />
                  {phraseBusy
                    ? `AIチェック中...（${phraseSelection.batch.length}件）`
                    : phraseSelection.batch.length > 0
                      ? `AIでチェックする（最大${Math.min(MAX_PHRASES_PER_AUDIT, phraseSelection.batch.length)}件）`
                      : 'チェック対象なし'}
                </button>
                <p className="field-helper" style={{ margin: 0 }}>
                  ※1回の呼び出しで最大 {MAX_PHRASES_PER_AUDIT} 件ずつ診断します。更新しても FSRS の復習予定・定着度はそのまま残ります。
                </p>
              </section>

              {phraseError && (
                <div className="alert-box alert-box--err" role="alert">
                  {phraseError}
                </div>
              )}

              {phraseNotice && (
                <div className="alert-box alert-box--ok" role="status">
                  {phraseNotice}
                </div>
              )}

              {phraseProposals.length > 0 && (
                <section className="stack-md" aria-label="更新候補一覧">
                  <div className="maintenance-result-bar">
                    <span style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--ink-secondary)' }}>
                      {phraseCheckedCount ? `${phraseCheckedCount}件中 ` : ''}
                      おすすめ更新 {phraseProposals.length} 件（高 {highPhraseProposals.length} / 中{' '}
                      {mediumPhraseProposals.length}）
                    </span>
                    <div style={{ display: 'flex', gap: 10 }}>
                      <button
                        type="button"
                        className="btn-text"
                        style={{ fontSize: 11.5, padding: 0 }}
                        onClick={() =>
                          setSelectedPhraseIds(highPhraseProposals.map((p) => p.phraseId))
                        }
                      >
                        高のみ選択
                      </button>
                      <button
                        type="button"
                        className="btn-text"
                        style={{ fontSize: 11.5, padding: 0, color: 'var(--ink-tertiary)' }}
                        onClick={() => setSelectedPhraseIds([])}
                      >
                        すべて解除
                      </button>
                    </div>
                  </div>

                  {highPhraseProposals.length > 0 ? (
                    <div className="stack-sm">
                      {highPhraseProposals.map(renderPhraseProposalCard)}
                    </div>
                  ) : (
                    <div className="empty-state" style={{ padding: '16px 14px' }}>
                      <p style={{ fontSize: 13, fontWeight: 700, color: 'var(--coach-ink)' }}>
                        おすすめ度「高」の修正はありません
                      </p>
                      <p style={{ fontSize: 12 }}>
                        必要に応じて下の「おすすめ度：中」も確認できます。
                      </p>
                    </div>
                  )}

                  {mediumPhraseProposals.length > 0 && (
                    <div className="stack-sm">
                      <button
                        id="maintenance-toggle-medium-phrases"
                        type="button"
                        className="btn-secondary"
                        style={{ width: '100%' }}
                        aria-expanded={showMediumPhrases}
                        onClick={() => setShowMediumPhrases((prev) => !prev)}
                      >
                        {showMediumPhrases
                          ? `おすすめ度「中」を閉じる（${mediumPhraseProposals.length}件）`
                          : `おすすめ度「中（任意）」を表示（${mediumPhraseProposals.length}件）`}
                      </button>
                      {showMediumPhrases && (
                        <div className="stack-sm">
                          {mediumPhraseProposals.map(renderPhraseProposalCard)}
                        </div>
                      )}
                    </div>
                  )}

                  <div className="maintenance-apply-bar">
                    <button
                      id="maintenance-apply-phrases-btn"
                      type="button"
                      className="btn-sage"
                      style={{ width: '100%' }}
                      disabled={selectedPhraseIds.length === 0}
                      onClick={() => void handleApplyPhraseProposals()}
                    >
                      <CheckIcon size={16} />
                      選択した {selectedPhraseIds.length} 件を更新
                    </button>
                  </div>
                </section>
              )}
            </>
          )}
        </div>
      ) : (
        <div className="stack-md">
          {customScenarios.length === 0 ? (
            <div className="empty-state">
              <p style={{ fontWeight: 700, color: 'var(--ink-primary)' }}>
                自作シーンがまだありません
              </p>
              <p style={{ fontSize: 12.5 }}>
                ホームの「＋ 自分専用シーン」で作成したシーンを、後から強いモデルで校正できます。
              </p>
            </div>
          ) : (
            <>
              <section className="maintenance-control-card" aria-label="校正する自作シーンの選択">
                <span className="field-label" style={{ margin: 0 }}>
                  校正するシーンを選択
                </span>
                <div className="maintenance-scenario-list" role="radiogroup" aria-label="自作シーン一覧">
                  {customScenarios.map((sc) => {
                    const selected = activeScenario?.id === sc.id;
                    return (
                      <button
                        key={sc.id}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        data-maintenance-scenario={sc.id}
                        className={`maintenance-scenario-item ${
                          selected ? 'maintenance-scenario-item--active' : ''
                        }`}
                        onClick={() => handleSelectScenario(sc.id)}
                      >
                        <span className="maintenance-scenario-item__title">{sc.titleJa}</span>
                        <div className="maintenance-scenario-item__meta">
                          <span className={`level-badge level-badge--${sc.level}`}>
                            {LEVEL_LABELS[sc.level]}
                          </span>
                          {sc.polishedAt ? (
                            <span className="retention-pill">
                              校正済: {formatShortModelLabel(sc.polishedByModel)}
                            </span>
                          ) : (
                            <span className="retention-pill retention-pill--due">未チェック</span>
                          )}
                          {sc.createdByModel && (
                            <span className="level-badge">
                              作成: {formatShortModelLabel(sc.createdByModel)}
                            </span>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>

                {!isLiveMode && (
                  <div className="alert-box alert-box--warn" role="status">
                    デモモード中は誤検知を防ぐため自動校正を停止しています。設定画面で Gemini・OpenAI・Claude・互換 AI（または対応端末の内蔵 AI）を接続してから実行してください。
                  </div>
                )}

                <button
                  id="maintenance-run-scenario-btn"
                  type="button"
                  className="btn-primary"
                  style={{ width: '100%' }}
                  disabled={scenarioBusy || !isLiveMode || !activeScenario}
                  onClick={() => void handleRunScenarioAudit()}
                >
                  <SparklesIcon size={16} />
                  {scenarioBusy ? 'シーンをAIチェック中...' : 'このシーンをAIチェック'}
                </button>
                <p className="field-helper" style={{ margin: 0 }}>
                  ※最初の一言・返答ヒント・事前フレーズ・ミッションを点検します。更新しても過去の会話履歴との紐づけは維持されます。
                </p>
              </section>

              {scenarioError && (
                <div className="alert-box alert-box--err" role="alert">
                  {scenarioError}
                </div>
              )}

              {scenarioNotice && (
                <div className="alert-box alert-box--ok" role="status">
                  {scenarioNotice}
                </div>
              )}

              {activeScenarioProposals.length > 0 && (
                <section className="stack-md" aria-label="シーン更新候補一覧">
                  <div className="maintenance-result-bar">
                    <span style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--ink-secondary)' }}>
                      おすすめ更新 {activeScenarioProposals.length} 項目（高{' '}
                      {highScenarioProposals.length} / 中 {mediumScenarioProposals.length}）
                    </span>
                    <div style={{ display: 'flex', gap: 10 }}>
                      <button
                        type="button"
                        className="btn-text"
                        style={{ fontSize: 11.5, padding: 0 }}
                        onClick={() =>
                          setSelectedScenarioProposalIds(
                            highScenarioProposals.map((p) => p.id)
                          )
                        }
                      >
                        高のみ選択
                      </button>
                      <button
                        type="button"
                        className="btn-text"
                        style={{ fontSize: 11.5, padding: 0, color: 'var(--ink-tertiary)' }}
                        onClick={() => setSelectedScenarioProposalIds([])}
                      >
                        すべて解除
                      </button>
                    </div>
                  </div>

                  {highScenarioProposals.length > 0 ? (
                    <div className="stack-sm">
                      {highScenarioProposals.map(renderScenarioProposalCard)}
                    </div>
                  ) : (
                    <div className="empty-state" style={{ padding: '16px 14px' }}>
                      <p style={{ fontSize: 13, fontWeight: 700, color: 'var(--coach-ink)' }}>
                        おすすめ度「高」の修正はありません
                      </p>
                      <p style={{ fontSize: 12 }}>
                        必要に応じて下の「おすすめ度：中」も確認できます。
                      </p>
                    </div>
                  )}

                  {mediumScenarioProposals.length > 0 && (
                    <div className="stack-sm">
                      <button
                        id="maintenance-toggle-medium-scenarios"
                        type="button"
                        className="btn-secondary"
                        style={{ width: '100%' }}
                        aria-expanded={showMediumScenarios}
                        onClick={() => setShowMediumScenarios((prev) => !prev)}
                      >
                        {showMediumScenarios
                          ? `おすすめ度「中」を閉じる（${mediumScenarioProposals.length}項目）`
                          : `おすすめ度「中（任意）」を表示（${mediumScenarioProposals.length}項目）`}
                      </button>
                      {showMediumScenarios && (
                        <div className="stack-sm">
                          {mediumScenarioProposals.map(renderScenarioProposalCard)}
                        </div>
                      )}
                    </div>
                  )}

                  <div className="maintenance-apply-bar">
                    <button
                      id="maintenance-apply-scenario-btn"
                      type="button"
                      className="btn-sage"
                      style={{ width: '100%' }}
                      disabled={selectedScenarioProposalIds.length === 0}
                      onClick={() => void handleApplyScenarioProposals()}
                    >
                      <CheckIcon size={16} />
                      選択した {selectedScenarioProposalIds.length} 項目を更新
                    </button>
                  </div>
                </section>
              )}
            </>
          )}
        </div>
      )}
    </main>
  );
}
