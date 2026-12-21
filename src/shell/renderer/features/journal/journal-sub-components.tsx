import { journalObservationLabel } from './journal-page-helpers.js';
import { useEffect, useState } from 'react';
import { Button, DashedAddButton, DialogTitle, OverlayShell, StatusBadge, Surface, cn } from '@nimiplatform/kit/ui';
import type { JournalTagInsertRow } from '../../bridge/sqlite-bridge.js';
import { ulid } from '../../bridge/ulid.js';
import { catchLog } from '../../infra/telemetry/catch-log.js';
import { useParentOSScope } from '../../infra/parentos-nimi-client.js';
import type { ObservationDimension } from '../../knowledge-base/index.js';
import { suggestJournalTags } from './ai-journal-tagging.js';
import type { JournalTagSuggestion } from './ai-journal-tagging.js';
import type { ConfirmedJournalSelection, PhotoDraft, TagSuggestionStatus } from './journal-page-helpers.js';
import { i18nText } from '../../i18n/index.js';


/* ── AutoTagBar ── */

export interface AutoTagBarProps {
  status: TagSuggestionStatus;
  suggestion: JournalTagSuggestion | null;
  selectedTags: string[];
  selectedDimension: string | null;
  dimensions: Array<{ dimensionId: string; displayName: string; quickTags: string[] }>;
  onToggleTag: (tag: string) => void;
  onRetry: () => void;
}

export function AutoTagBar({ status, suggestion, selectedTags, selectedDimension, dimensions, onToggleTag, onRetry }: AutoTagBarProps) {
  if (status === 'idle') return null;

  if (status === 'suggesting') {
    return (
      <div className="flex items-center gap-2 py-1.5">
        <div className="h-3 w-3 animate-pulse rounded-full bg-[var(--nimi-action-primary-bg)]" />
        <span className="text-[13px] text-[var(--nimi-text-muted)]">{i18nText('Journal.tagging.analyzing')}</span>
      </div>
    );
  }

  if (status === 'failed') {
    return (
      <div className="flex items-center gap-2 py-1.5">
        <span className="text-[12px] text-[var(--nimi-text-muted)]">{i18nText('Journal.tagging.unavailable')}</span>
        <button onClick={onRetry} className="text-[12px] text-[var(--nimi-action-primary-bg)] underline">{i18nText('Journal.tagging.retry')}</button>
      </div>
    );
  }

  // status === 'ready'
  if (!suggestion?.dimensionId) return null;

  const dim = dimensions.find((d) => d.dimensionId === suggestion.dimensionId);
  const suggestedTags = suggestion.tags;

  if (!dim || suggestedTags.length === 0) return null;

  return (
    <div className="flex flex-wrap items-center gap-2 parentos-radius-sm border border-[color-mix(in_srgb,var(--nimi-action-primary-bg)_22%,var(--nimi-border-subtle))] bg-[color-mix(in_srgb,var(--nimi-action-primary-bg)_8%,var(--nimi-surface-card))] px-2 py-1.5">
      <span className="shrink-0 text-[12px] text-[var(--nimi-action-primary-bg)]">✨</span>
      {selectedDimension !== suggestion.dimensionId && (
        <span className="parentos-radius-full bg-[color-mix(in_srgb,var(--nimi-action-primary-bg)_14%,transparent)] px-1.5 py-0.5 text-[12px] font-medium text-[var(--nimi-action-primary-bg)]">
          {i18nText('Journal.tagging.dimension', { dimension: journalObservationLabel(dim.displayName) })}
        </span>
      )}
      {suggestedTags.map((tag) => (
        <button key={tag} onClick={() => onToggleTag(tag)}
          className={cn(
            'parentos-radius-full px-2 py-0.5 text-[12px] transition-colors',
            selectedTags.includes(tag)
              ? 'bg-[var(--nimi-action-primary-bg)] text-[var(--nimi-action-primary-text)]'
              : 'border border-[color-mix(in_srgb,var(--nimi-action-primary-bg)_30%,transparent)] bg-[var(--nimi-surface-card)] text-[var(--nimi-action-primary-bg)] hover:bg-[color-mix(in_srgb,var(--nimi-action-primary-bg)_8%,transparent)]',
          )}>
          {journalObservationLabel(tag)}
        </button>
      ))}
    </div>
  );
}

/* ── PhotoBar ── */

export interface PhotoBarProps {
  drafts: PhotoDraft[];
  onAdd: (files: FileList | null) => void;
  onRemove: (index: number) => void;
  inputRef: React.RefObject<HTMLInputElement | null>;
}

// @nimi-authority: rule.parentos.jour.r004
export function PhotoBar({ drafts, onAdd, onRemove, inputRef }: PhotoBarProps) {
  const [dragOver, setDragOver] = useState(false);
  return (
    <div
      className="grid grid-cols-3 gap-2"
      onDragOver={(event) => { event.preventDefault(); setDragOver(true); }}
      onDragLeave={() => setDragOver(false)}
      onDrop={(event) => {
        event.preventDefault();
        setDragOver(false);
        if (drafts.length < 9) onAdd(event.dataTransfer.files);
      }}
    >
      {/* Photo previews */}
      {drafts.map((d, i) => (
        <div key={i} className="relative">
          <img src={d.previewUrl} alt="" className="h-24 w-full rounded-2xl object-cover" />
          <button onClick={() => onRemove(i)}
            className="absolute -right-1 -top-1 flex h-4 w-4 items-center justify-center rounded-full bg-[var(--nimi-status-danger)] text-[12px] leading-none text-[var(--nimi-action-primary-text)]">
            ✕
          </button>
        </div>
      ))}

      {drafts.length < 9 && (
        <DashedAddButton
          shape="tile"
          active={dragOver}
          className={drafts.length === 0 ? 'col-span-3' : undefined}
          onClick={() => inputRef.current?.click()}
          label={drafts.length === 0 ? i18nText('Profile.photoGrid.uploadHint', { max: 9 }) : i18nText('Journal.photoBar.add')}
        />
      )}
    </div>
  );
}

/* ── SaveConfirmationModal ── */

export interface SaveConfirmationModalProps {
  textPreview: string;
  selectedDimension: string | null;
  selectedTags: string[];
  dimensions: readonly ObservationDimension[];
  draftTextForTagging: string;
  onConfirm: (selection: ConfirmedJournalSelection) => void;
  onCancel: () => void;
}

// @nimi-authority: rule.parentos.jour.r010
export function SaveConfirmationModal({
  textPreview, selectedDimension, selectedTags, dimensions,
  draftTextForTagging, onConfirm, onCancel,
}: SaveConfirmationModalProps) {
  const scope = useParentOSScope();
  const [aiStatus, setAiStatus] = useState<TagSuggestionStatus>('idle');
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiSuggestion, setAiSuggestion] = useState<JournalTagSuggestion | null>(null);
  const [selectedAiTags, setSelectedAiTags] = useState<Set<string>>(new Set());
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    setAiStatus('idle');
    setAiError(null);
    setAiSuggestion(null);
    setSelectedAiTags(new Set());
    if (draftTextForTagging.trim().length < 10) return;

    const candidateDimensions = selectedDimension
      ? dimensions.filter((d) => d.dimensionId === selectedDimension)
      : dimensions;
    if (candidateDimensions.length === 0) return;

    const controller = new AbortController();
    const onScopeAbort = () => controller.abort();
    const boundScopeSignal = scope?.signal;
    if (boundScopeSignal) {
      if (boundScopeSignal.aborted) {
        controller.abort();
      } else {
        boundScopeSignal.addEventListener('abort', onScopeAbort, { once: true });
      }
    }
    setAiStatus('suggesting');
    suggestJournalTags({ draftText: draftTextForTagging, candidateDimensions, signal: controller.signal })
      .then((suggestion) => {
        if (controller.signal.aborted) return;
        setAiSuggestion(suggestion);
        setSelectedAiTags(new Set(suggestion.tags));
        setAiStatus('ready');
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        const msg = err instanceof Error ? err.message : String(err);
        catchLog('journal', 'ai-tag-analysis-failed', 'warn')(err);
        setAiError(msg);
        setAiSuggestion(null);
        setAiStatus('failed');
      });
    return () => {
      boundScopeSignal?.removeEventListener('abort', onScopeAbort);
      controller.abort();
    };
  }, [draftTextForTagging, selectedDimension, dimensions, attempt, scope]);

  const handleToggleAiTag = (tag: string) => {
    setSelectedAiTags((prev) => {
      const next = new Set(prev);
      if (next.has(tag)) next.delete(tag); else next.add(tag);
      return next;
    });
  };

  const handleRetry = () => {
    setAttempt((value) => value + 1);
  };

  const handleConfirm = () => {
    const aiTags: JournalTagInsertRow[] = [];
    if (aiSuggestion?.dimensionId) {
      for (const tag of selectedAiTags) {
        if (aiSuggestion.tags.includes(tag)) {
          aiTags.push({ tagId: ulid(), domain: 'observation', tag, source: 'ai', confidence: null });
        }
      }
    }
    onConfirm({
      dimensionId: selectedDimension ?? (aiTags.length > 0 ? aiSuggestion!.dimensionId : null),
      tags: [...new Set([...selectedTags, ...aiTags.map((row) => row.tag)])],
      aiTags,
    });
  };

  const manualDim = selectedDimension ? dimensions.find((d) => d.dimensionId === selectedDimension) : null;
  const aiDim = aiSuggestion?.dimensionId ? dimensions.find((d) => d.dimensionId === aiSuggestion.dimensionId) : null;
  const aiReady = aiStatus === 'ready' && aiSuggestion?.dimensionId && aiDim && aiSuggestion.tags.length > 0;

  return (
    <OverlayShell
      open
      kind="dialog"
      onClose={onCancel}
      panelClassName="w-full max-w-[480px] parentos-radius-xl"
      contentClassName="!p-5"
    >
      <DialogTitle className="sr-only">{i18nText('Journal.saveConfirm.title')}</DialogTitle>
      <h3 aria-hidden="true" className="mb-4 text-[16px] font-semibold text-[var(--nimi-text-primary)]">{i18nText('Journal.saveConfirm.title')}</h3>

      {/* Text preview */}
      <Surface tone="card" elevation="base" padding="sm" className="mb-4 max-h-[160px] overflow-y-auto parentos-radius-sm p-3">
        <p className="whitespace-pre-wrap text-[14px] leading-relaxed text-[var(--nimi-text-muted)]">
          {textPreview || i18nText('Journal.saveConfirm.emptyPreview')}
        </p>
      </Surface>

      {/* Manual dimension + tags (display-only) */}
      {(manualDim || selectedTags.length > 0) && (
        <div className="mb-4">
          <p className="mb-1.5 text-[13px] font-medium text-[var(--nimi-text-muted)]">{i18nText('Journal.saveConfirm.selectedCategory')}</p>
          <div className="flex flex-wrap items-center gap-1.5">
            {manualDim && (
              <span className="parentos-radius-full bg-[color-mix(in_srgb,var(--nimi-action-primary-bg)_14%,transparent)] px-2 py-0.5 text-[12px] font-medium text-[var(--nimi-action-primary-bg)]">
                {manualDim.displayName}
              </span>
            )}
            {selectedTags.map((tag) => (
              <StatusBadge key={tag} tone="neutral" className="parentos-radius-full px-2 py-0.5 text-[12px] text-[var(--nimi-text-primary)]">
                {journalObservationLabel(tag)}
              </StatusBadge>
            ))}
          </div>
        </div>
      )}

      {/* AI tag analysis section */}
      <div className="mb-5">
        <p className="mb-1.5 text-[13px] font-medium text-[var(--nimi-text-muted)]">{i18nText('Journal.tagging.title')}</p>
        <p className="mb-2 text-[12px] text-[var(--nimi-text-muted)]">{i18nText('Journal.tagging.purpose')}</p>

        {aiStatus === 'suggesting' && (
          <div className="flex items-center gap-2 py-2">
            <div className="h-3 w-3 animate-pulse rounded-full bg-[var(--nimi-action-primary-bg)]" />
            <span className="text-[13px] text-[var(--nimi-text-muted)]">{i18nText('Journal.tagging.analyzingKeywords')}</span>
          </div>
        )}

        {aiStatus === 'failed' && (
          <div className="py-2">
            <div className="flex items-center gap-2">
              <span className="text-[12px] text-[var(--nimi-text-muted)]">{i18nText('Journal.tagging.analysisUnavailable')}</span>
              <button onClick={handleRetry} className="text-[12px] text-[var(--nimi-action-primary-bg)] underline">{i18nText('Journal.tagging.retry')}</button>
            </div>
            {aiError && (
              <p className="mt-1 break-all text-[12px] text-[var(--nimi-status-warning)]">{aiError}</p>
            )}
          </div>
        )}

        {aiStatus === 'ready' && !aiReady && (
          <p className="py-2 text-[12px] text-[var(--nimi-text-muted)]">{i18nText('Journal.tagging.noKeywords')}</p>
        )}

        {aiReady && (
          <div className="flex flex-wrap items-center gap-2 parentos-radius-sm border border-[color-mix(in_srgb,var(--nimi-action-primary-bg)_22%,var(--nimi-border-subtle))] bg-[color-mix(in_srgb,var(--nimi-action-primary-bg)_8%,var(--nimi-surface-card))] px-2 py-2">
            <span className="shrink-0 text-[12px] text-[var(--nimi-action-primary-bg)]">✨</span>
            {aiDim && selectedDimension !== aiSuggestion!.dimensionId && (
              <span className="parentos-radius-full bg-[color-mix(in_srgb,var(--nimi-action-primary-bg)_14%,transparent)] px-1.5 py-0.5 text-[12px] font-medium text-[var(--nimi-action-primary-bg)]">
                {i18nText('Journal.tagging.dimension', { dimension: journalObservationLabel(aiDim.displayName) })}
              </span>
            )}
            {aiSuggestion!.tags.map((tag) => (
              <button key={tag} aria-pressed={selectedAiTags.has(tag)} onClick={() => handleToggleAiTag(tag)}
                className={cn(
                  'parentos-radius-full px-2 py-0.5 text-[12px] transition-colors',
                  selectedAiTags.has(tag)
                    ? 'bg-[var(--nimi-action-primary-bg)] text-[var(--nimi-action-primary-text)]'
                    : 'border border-[color-mix(in_srgb,var(--nimi-action-primary-bg)_30%,transparent)] bg-[var(--nimi-surface-card)] text-[var(--nimi-action-primary-bg)] hover:bg-[color-mix(in_srgb,var(--nimi-action-primary-bg)_8%,transparent)]',
                )}>
                {journalObservationLabel(tag)}
              </button>
            ))}
          </div>
        )}

        {aiStatus === 'idle' && draftTextForTagging.trim().length < 10 && (
          <p className="py-2 text-[12px] text-[var(--nimi-text-muted)]">{i18nText('Journal.tagging.textTooShort')}</p>
        )}
        {aiStatus === 'idle' && draftTextForTagging.trim().length >= 10 && (
          <p className="py-2 text-[12px] text-[var(--nimi-text-muted)]">{i18nText('Journal.tagging.noCandidates')}</p>
        )}
      </div>

      {/* Footer */}
      <div className="flex items-center justify-end gap-2">
        <Button type="button" onClick={onCancel} tone="ghost" size="sm" className="parentos-radius-sm px-4 py-2 text-[14px]">
          {i18nText('Journal.saveConfirm.cancel')}
        </Button>
        <Button type="button" onClick={handleConfirm} tone="primary" size="sm" className="parentos-radius-sm px-4 py-2 text-[14px] font-medium">
          {aiStatus === 'suggesting' ? i18nText('Journal.saveConfirm.saveSkipAi') : i18nText('Journal.saveConfirm.save')}
        </Button>
      </div>
    </OverlayShell>
  );
}
