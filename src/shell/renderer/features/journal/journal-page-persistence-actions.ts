import type { Dispatch, MutableRefObject, SetStateAction } from 'react';
import { getNimiShell } from '@nimiplatform/app-shell';
import {
  deleteJournalEntry,
  insertCustomTodo,
  insertJournalEntryWithTags,
  updateJournalEntryWithTags,
  updateJournalKeepsake,
  type JournalEntryRow,
} from '../../bridge/sqlite-bridge.js';
import { deleteJournalVoiceAudio, saveJournalVoiceAudio } from '../../bridge/journal-audio-bridge.js';
import { deleteJournalPhoto, saveJournalPhoto } from '../../bridge/journal-photo-bridge.js';
import { isoNow, ulid } from '../../bridge/ulid.js';
import {
  revokeVoicePreviewUrl,
  startVoiceRecording,
  type VoiceRecordingSession,
} from './voice-observation-recorder.js';
import { transcribeVoiceObservation } from './voice-observation-runtime.js';
import { SilentVoiceRecordingError } from './voice-observation-audio.js';
import { resolveVoiceObservationPayload } from './voice-observation.js';
import { resolveJournalContentType } from './journal-content-type.js';
import {
  EMPTY_VOICE_DRAFT,
  blobToBase64,
  fileToBase64,
  parseSelectedTags,
  type KeepsakeReason,
  type PhotoDraft,
  type VoiceDraft,
  type ConfirmedJournalSelection,
} from './journal-page-helpers.js';
import { catchLog } from '../../infra/telemetry/catch-log.js';
import { REMINDER_RULES } from '../../knowledge-base/index.js';
import { completeReminderByRule } from '../../engine/reminder-actions.js';
import { getExperimentSuggestion, type ExperimentTemplate } from './journal-experiment-templates.js';
import { clearJournalLocalDraft, type JournalLocalDraftRecord } from './journal-page-local-draft.js';
import { i18nText } from '../../i18n/index.js';


type SetOptionalString = Dispatch<SetStateAction<string | null>>;
type SetOptionalEntry = Dispatch<SetStateAction<JournalEntryRow | null>>;
type SetVoiceDraft = Dispatch<SetStateAction<VoiceDraft>>;

export function createJournalPersistenceActions(input: {
  childId: string;
  ageMonths: number;
  activeMode: string;
  selectedDimension: string | null;
  selectedTags: string[];
  subjectiveNotes: string;
  keepsake: boolean;
  keepsakeTitle: string;
  keepsakeReason: KeepsakeReason | null;
  suggestsKeepsake: boolean;
  moodTag: string | null;
  selectedRecorderId: string | null;
  editingEntryId: string | null;
  editingEntry: JournalEntryRow | null;
  captureMode: 'text' | 'voice';
  textContent: string;
  voiceDraft: VoiceDraft;
  photoDrafts: PhotoDraft[];
  recordedAt: string | null;
  reminder?: import('../../app-shell/navigation-destinations.js').ReminderReference;
  recorderSessionRef: MutableRefObject<VoiceRecordingSession | null>;
  recordStartAbortRef: MutableRefObject<AbortController | null>;
  transcribeAbortRef: MutableRefObject<AbortController | null>;
  voiceGenerationRef: MutableRefObject<number>;
  mountedRef: MutableRefObject<boolean>;
  activeChildIdRef: MutableRefObject<string | null>;
  scopeSignalRef?: MutableRefObject<AbortSignal | null>;
  isWebWorkspace?: boolean;
  skipLocalDraftPersistRef: MutableRefObject<boolean>;
  setSubmitError: SetOptionalString;
  setSaving: (value: boolean) => void;
  setAddingTodo: (value: boolean) => void;
  setDeleting: (value: boolean) => void;
  setDeleteTarget: SetOptionalEntry;
  setPendingKeepsakePromptEntry: SetOptionalEntry;
  setPromptKeepsakeTitle: (value: string) => void;
  setPromptKeepsakeReason: (value: KeepsakeReason | null) => void;
  setPromptKeepsakeMode: (value: 'enrich' | 'confirm') => void;
  setSavingKeepsakePrompt: (value: boolean) => void;
  setPostSaveExperiment: Dispatch<SetStateAction<ExperimentTemplate | null>>;
  setRestorableDraft: Dispatch<SetStateAction<JournalLocalDraftRecord | null>>;
  setLastAutosavedAt: SetOptionalString;
  setLastSavedDraftSignature: SetOptionalString;
  setVoiceDraft: SetVoiceDraft;
  reloadEntries: () => Promise<void>;
  resetComposer: () => void;
  clearReminderContext: () => void;
  closeKeepsakePrompt: () => void;
  clearVoiceDraft: () => void;
  deleteTarget: JournalEntryRow | null;
  pendingKeepsakePromptEntry: JournalEntryRow | null;
  promptKeepsakeTitle: string;
  promptKeepsakeReason: KeepsakeReason | null;
  postSaveExperiment: ExperimentTemplate | null;
}) {
  const persistPhotos = async (entryId: string): Promise<string | null> => {
    if (input.photoDrafts.length === 0) {
      return null;
    }
    const savedPaths: string[] = [];
    for (let i = 0; i < input.photoDrafts.length; i += 1) {
      const draft = input.photoDrafts[i]!;
      const base64 = await fileToBase64(draft.file);
      const result = await saveJournalPhoto({
        childId: input.childId,
        entryId,
        index: i,
        mimeType: draft.file.type,
        imageBase64: base64,
      });
      savedPaths.push(result.path);
    }
    return JSON.stringify(savedPaths);
  };

  const rollbackPhotos = async (photoPaths: string | null) => {
    if (!photoPaths) {
      return;
    }
    try {
      const paths = JSON.parse(photoPaths) as string[];
      for (const path of paths) {
        await deleteJournalPhoto(path).catch(catchLog('journal', 'action:rollback-delete-photo-failed', 'warn'));
      }
    } catch {
      /* ignore invalid photo path json */
    }
  };

  // @nimi-authority: rule.parentos.jour.r010
  const saveJournalEntry = async (payload: {
    entryId: string;
    contentType: string;
    textContent: string | null;
    voicePath: string | null;
    photoPaths: string | null;
    recordedAt: string;
    now: string;
    selection: ConfirmedJournalSelection;
  }) => {
    const params = {
      entryId: payload.entryId,
      childId: input.childId,
      contentType: payload.contentType,
      textContent: payload.textContent,
      voicePath: payload.voicePath,
      photoPaths: payload.photoPaths,
      recordedAt: payload.recordedAt,
      ageMonths: input.ageMonths,
      observationMode: input.activeMode,
      dimensionId: payload.selection.dimensionId,
      selectedTags: payload.selection.tags.length > 0 ? JSON.stringify(payload.selection.tags) : null,
      guidedAnswers: input.subjectiveNotes.trim()
        ? JSON.stringify({ _subjective: input.subjectiveNotes.trim() })
        : null,
      observationDuration: null,
      keepsake: input.keepsake ? 1 : 0,
      moodTag: input.moodTag,
      recorderId: input.selectedRecorderId,
      keepsakeTitle: input.keepsake ? input.keepsakeTitle.trim() || null : null,
      keepsakeReason: input.keepsake ? input.keepsakeReason : null,
      aiTags: payload.selection.aiTags,
      now: payload.now,
    };
    if (input.editingEntryId) {
      await updateJournalEntryWithTags(params);
      return;
    }
    await insertJournalEntryWithTags(params);
  };

  const mergePhotoPathJson = (existing: string | null, added: string | null) => {
    const merged: string[] = [];
    for (const raw of [existing, added]) {
      if (!raw) {
        continue;
      }
      try {
        for (const path of JSON.parse(raw) as string[]) {
          if (!merged.includes(path)) {
            merged.push(path);
          }
        }
      } catch {
        /* ignore invalid photo path json */
      }
    }
    return merged.length > 0 ? JSON.stringify(merged) : null;
  };

  const handleToggleKeepsake = async (entry: JournalEntryRow) => {
    try {
      const nextKeepsake = entry.keepsake === 1 ? 0 : 1;
      await updateJournalKeepsake(entry.entryId, nextKeepsake, isoNow());
      await input.reloadEntries();
      if (nextKeepsake === 1 && !entry.keepsakeTitle && !entry.keepsakeReason) {
        input.setPromptKeepsakeTitle('');
        input.setPromptKeepsakeReason(null);
        input.setPromptKeepsakeMode('enrich');
        input.setPendingKeepsakePromptEntry({ ...entry, keepsake: 1 });
        return;
      }
      input.closeKeepsakePrompt();
    } catch {
      /* bridge unavailable */
    }
  };

  const handleSaveKeepsakePrompt = async () => {
    if (!input.pendingKeepsakePromptEntry) {
      return;
    }
    input.setSavingKeepsakePrompt(true);
    try {
      await updateJournalKeepsake(
        input.pendingKeepsakePromptEntry.entryId,
        1,
        isoNow(),
        input.promptKeepsakeTitle.trim() || null,
        input.promptKeepsakeReason,
      );
      await input.reloadEntries();
      input.closeKeepsakePrompt();
    } catch {
      input.setSavingKeepsakePrompt(false);
    }
  };

  const handleAddExperimentTodo = async () => {
    if (!input.postSaveExperiment) {
      return;
    }
    input.setAddingTodo(true);
    try {
      await insertCustomTodo({
        todoId: ulid(),
        childId: input.childId,
        title: input.postSaveExperiment.title,
        dueDate: null,
        recurrenceRule: null,
        reminderOffsetMinutes: null,
        now: isoNow(),
      });
      input.setPostSaveExperiment(null);
    } catch {
      /* non-critical */
    } finally {
      input.setAddingTodo(false);
    }
  };

  const handleDeleteEntry = async () => {
    if (!input.deleteTarget) {
      return;
    }
    input.setSubmitError(null);
    input.setDeleting(true);
    try {
      await deleteJournalEntry(input.deleteTarget.entryId);
      if (input.deleteTarget.voicePath) {
        await deleteJournalVoiceAudio(input.deleteTarget.voicePath).catch(catchLog('journal', 'action:cleanup-delete-voice-failed', 'warn'));
      }
      for (const photoPath of parseSelectedTags(input.deleteTarget.photoPaths)) {
        await deleteJournalPhoto(photoPath).catch(catchLog('journal', 'action:cleanup-delete-photo-failed', 'warn'));
      }
      if (input.editingEntryId === input.deleteTarget.entryId) {
        input.resetComposer();
      }
      input.setDeleteTarget(null);
      await input.reloadEntries();
    } catch {
      input.setSubmitError(i18nText('Journal.error.deleteFailed'));
    } finally {
      input.setDeleting(false);
    }
  };

  const handleSubmit = async (selection: ConfirmedJournalSelection = {
    dimensionId: input.selectedDimension, tags: input.selectedTags, aiTags: [],
  }): Promise<boolean> => {
    const now = isoNow();
    input.setSubmitError(null);
    input.setSaving(true);

    const savedKeepsake = input.keepsake;
    const savedKeepsakeTitle = input.keepsakeTitle.trim();
    const savedKeepsakeReason = input.keepsakeReason;
    const savedSuggestsKeepsake = input.suggestsKeepsake;

    try {
      const entryId = input.editingEntryId ?? ulid();
      let savedPhotoPaths: string | null = null;

      try {
        savedPhotoPaths = await persistPhotos(entryId);
        const mergedPhotoPaths = mergePhotoPathJson(input.editingEntry?.photoPaths ?? null, savedPhotoPaths);
        const preservedVoicePath = input.editingEntry?.voicePath ?? null;
        const recordedAt = input.recordedAt ?? input.editingEntry?.recordedAt ?? now;

        if (input.captureMode === 'text') {
          if (!input.textContent.trim() && !mergedPhotoPaths && !preservedVoicePath) {
            input.setSaving(false);
            return false;
          }
          const textContent = input.textContent.trim() || null;
          const contentType = resolveJournalContentType({
            textContent,
            voicePath: preservedVoicePath,
            photoPaths: mergedPhotoPaths,
          });
          await saveJournalEntry({
            entryId,
            contentType,
            textContent,
            voicePath: preservedVoicePath,
            photoPaths: mergedPhotoPaths,
            recordedAt,
            now,
            selection,
          });
        } else {
          if (!input.voiceDraft.blob || !input.voiceDraft.mimeType || input.voiceDraft.status === 'recording' || input.voiceDraft.status === 'transcribing') {
            input.setSaving(false);
            return false;
          }
          let savedVoicePath: string | null = null;
          try {
            const audioBase64 = await blobToBase64(input.voiceDraft.blob);
            const savedAudio = await saveJournalVoiceAudio({
              childId: input.childId,
              // A replacement must use a fresh file until the entry update commits.
              entryId: preservedVoicePath ? ulid() : entryId,
              mimeType: input.voiceDraft.mimeType,
              audioBase64,
            });
            savedVoicePath = savedAudio.path;
            const payload = resolveVoiceObservationPayload({
              voicePath: savedVoicePath,
              transcript: input.voiceDraft.transcript,
            });
            await saveJournalEntry({
              entryId,
              contentType: resolveJournalContentType({
                textContent: payload.textContent,
                voicePath: payload.voicePath,
                photoPaths: mergedPhotoPaths,
              }),
              textContent: payload.textContent,
              voicePath: payload.voicePath,
              photoPaths: mergedPhotoPaths,
              recordedAt,
              now,
              selection,
            });
          } catch (error) {
            if (savedVoicePath) {
              await deleteJournalVoiceAudio(savedVoicePath).catch(catchLog('journal', 'action:rollback-delete-voice-failed', 'warn'));
            }
            throw error;
          }
          if (preservedVoicePath) {
            await deleteJournalVoiceAudio(preservedVoicePath).catch(catchLog('journal', 'action:cleanup-delete-voice-failed', 'warn'));
          }
        }
      } catch (error) {
        await rollbackPhotos(savedPhotoPaths);
        throw error;
      }

      await input.reloadEntries();
      const reminderRuleId = input.reminder?.ruleId;
      if (reminderRuleId) {
        // Journal completions historically marked the paired reminder as handled.
        // The journal flow is opened by both guide-kind and practice-kind reminders
        // (see timeline-page-panels.tsx#reminderPrimaryLink); W4b will refine this
        // into the correct per-kind action (acknowledge vs start_practicing) once
        // the progression state machine ships. For W4a we pass the practice kind as
        // a conservative default — it matches the legacy `acknowledge` semantics
        // in reminder-actions.ts without regressing existing behavior.
        const rule = REMINDER_RULES.find((candidate) => candidate.ruleId === reminderRuleId);
        await completeReminderByRule({
          childId: input.childId,
          ruleId: reminderRuleId,
          repeatIndex: input.reminder?.repeatIndex ?? 0,
          kind: rule?.kind ?? 'practice',
        }).catch(catchLog('journal', 'action:complete-reminder-after-journal-failed', 'warn'));
        input.clearReminderContext();
      }
      const savedDimensionId = selection.dimensionId;
      if (!input.editingEntryId) {
        input.skipLocalDraftPersistRef.current = true;
        clearJournalLocalDraft(input.childId);
        input.setRestorableDraft(null);
        input.setLastAutosavedAt(null);
        input.setLastSavedDraftSignature(null);
      }
      const wasEditing = input.editingEntryId !== null;
      input.resetComposer();
      if (!wasEditing) {
        input.setPostSaveExperiment(getExperimentSuggestion(savedDimensionId));

        const promptMode: 'enrich' | 'confirm' | null = savedKeepsake
          ? (!savedKeepsakeTitle && !savedKeepsakeReason ? 'enrich' : null)
          : (savedSuggestsKeepsake ? 'confirm' : null);

        if (promptMode) {
          const stubEntry: JournalEntryRow = {
            entryId,
            childId: input.childId,
            contentType: 'text',
            textContent: null,
            voicePath: null,
            photoPaths: null,
            recordedAt: now,
            ageMonths: input.ageMonths,
            observationMode: null,
            dimensionId: null,
            selectedTags: null,
            guidedAnswers: null,
            observationDuration: null,
            keepsake: savedKeepsake ? 1 : 0,
            keepsakeTitle: savedKeepsakeTitle || null,
            keepsakeReason: savedKeepsakeReason,
            moodTag: null,
            recorderId: null,
            createdAt: now,
            updatedAt: now,
          };
          input.setPromptKeepsakeTitle(savedKeepsakeTitle);
          input.setPromptKeepsakeReason(savedKeepsakeReason);
          input.setPromptKeepsakeMode(promptMode);
          input.setPendingKeepsakePromptEntry(stubEntry);
        }
      }
      return true;
    } catch {
      input.setSubmitError(i18nText('Journal.error.saveFailed'));
      return false;
    } finally {
      input.setSaving(false);
    }
  };

  const isDesktopScopeBlocked = () => {
    if (input.isWebWorkspace) {
      return false;
    }
    const shell = getNimiShell();
    return Boolean((shell && (!shell.scope || shell.scope.signal.aborted)) || input.scopeSignalRef?.current?.aborted);
  };

  const handleStartRecording = async () => {
    if (isDesktopScopeBlocked()) {
      return;
    }
    input.setSubmitError(null);
    input.clearVoiceDraft();
    const token = input.voiceGenerationRef.current;
    const targetChildId = input.childId;
    const controller = new AbortController();
    input.recordStartAbortRef.current = controller;
    try {
      const session = await startVoiceRecording({ signal: controller.signal });
      if (
        !input.mountedRef.current
        || controller.signal.aborted
        || input.voiceGenerationRef.current !== token
        || input.activeChildIdRef.current !== targetChildId
        || isDesktopScopeBlocked()
      ) {
        if (input.recordStartAbortRef.current === controller) {
          input.recordStartAbortRef.current = null;
        }
        session.cancel();
        return;
      }
      input.recorderSessionRef.current = session;
      input.setVoiceDraft({
        status: 'recording',
        blob: null,
        mimeType: null,
        previewUrl: null,
        transcript: '',
        error: null,
        levelSamples: [],
        durationMs: 0,
      });
    } catch {
      if (input.recordStartAbortRef.current === controller) {
        input.recordStartAbortRef.current = null;
      }
      if (
        !input.mountedRef.current
        || controller.signal.aborted
        || input.voiceGenerationRef.current !== token
        || input.activeChildIdRef.current !== targetChildId
      ) {
        return;
      }
      input.setVoiceDraft({
        ...EMPTY_VOICE_DRAFT,
        status: 'transcription-failed',
        error: i18nText('Journal.error.recordingStartFailed'),
      });
    }
  };

  const handleStopRecording = async () => {
    const session = input.recorderSessionRef.current;
    if (!session) {
      return;
    }
    const token = input.voiceGenerationRef.current;
    const targetChildId = input.childId;
    input.setSubmitError(null);
    try {
      const result = await session.stop();
      if (input.recorderSessionRef.current === session) {
        input.recorderSessionRef.current = null;
        input.recordStartAbortRef.current = null;
      }
      if (
        !input.mountedRef.current
        || input.voiceGenerationRef.current !== token
        || input.activeChildIdRef.current !== targetChildId
      ) {
        revokeVoicePreviewUrl(result.previewUrl);
        return;
      }
      input.setVoiceDraft({
        status: 'ready',
        blob: result.blob,
        mimeType: result.mimeType,
        previewUrl: result.previewUrl,
        transcript: '',
        error: null,
        levelSamples: result.levelSamples,
        durationMs: result.durationMs,
      });
    } catch {
      if (input.recorderSessionRef.current === session) {
        input.recorderSessionRef.current = null;
        input.recordStartAbortRef.current = null;
      }
      if (
        !input.mountedRef.current
        || input.voiceGenerationRef.current !== token
        || input.activeChildIdRef.current !== targetChildId
      ) {
        return;
      }
      input.setVoiceDraft({
        ...EMPTY_VOICE_DRAFT,
        status: 'transcription-failed',
        error: i18nText('Journal.error.recordingFailed'),
      });
    }
  };

  const handleTranscribe = async () => {
    const { blob, mimeType } = input.voiceDraft;
    if (!blob || !mimeType) {
      return;
    }
    input.transcribeAbortRef.current?.abort();
    const controller = new AbortController();
    input.transcribeAbortRef.current = controller;
    const token = input.voiceGenerationRef.current;
    const targetChildId = input.childId;
    const isCurrent = () => input.mountedRef.current
      && input.voiceGenerationRef.current === token
      && input.activeChildIdRef.current === targetChildId;

    input.setSubmitError(null);
    input.setVoiceDraft((current) => ({ ...current, status: 'transcribing', error: null }));
    try {
      const result = await transcribeVoiceObservation({
        audioBlob: blob,
        mimeType,
        signal: controller.signal,
      });
      if (!isCurrent()) {
        return;
      }
      if (controller.signal.aborted) {
        input.setVoiceDraft((current) => current.blob !== blob ? current : ({
          ...current,
          status: current.transcript.trim().length > 0 ? 'transcribed' : 'ready',
          error: null,
        }));
        return;
      }
      input.setVoiceDraft((current) => current.blob !== blob ? current : ({
        ...current,
        status: 'transcribed',
        transcript: result.transcript,
        error: null,
      }));
    } catch (error) {
      if (!isCurrent()) {
        return;
      }
      if (controller.signal.aborted || (error instanceof DOMException && error.name === 'AbortError')) {
        input.setVoiceDraft((current) => current.blob !== blob ? current : ({
          ...current,
          status: current.transcript.trim().length > 0 ? 'transcribed' : 'ready',
          error: null,
        }));
        return;
      }
      input.setVoiceDraft((current) => current.blob !== blob ? current : ({
        ...current,
        status: 'transcription-failed',
        transcript: '',
        error: i18nText(error instanceof SilentVoiceRecordingError
          ? 'Journal.error.recordingSilent'
          : 'Journal.error.transcriptionFailed'),
      }));
    } finally {
      if (input.transcribeAbortRef.current === controller) {
        input.transcribeAbortRef.current = null;
      }
    }
  };

  return {
    handleAddExperimentTodo,
    handleDeleteEntry,
    handleSaveKeepsakePrompt,
    handleStartRecording,
    handleStopRecording,
    handleSubmit,
    handleToggleKeepsake,
    handleTranscribe,
  };
}
