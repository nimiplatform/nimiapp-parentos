// @vitest-environment jsdom

import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NimiAppScope, NimiAppWebView } from '@nimiplatform/app-shell';
import { TestNavigation } from '../../testing/navigation.js';
import { useAppStore } from '../../app-shell/app-store.js';
import { bindDesktopSessionInvalidation } from '../../infra/desktop-session-invalidation.js';
import { ParentOSWebView } from '../../infra/web-workspace.js';
import { transcribeVoiceObservation } from './voice-observation-runtime.js';
import JournalPage from './journal-page.js';

const {
  getJournalEntriesMock,
  insertJournalEntryWithTagsMock,
  updateJournalEntryWithTagsMock,
  updateJournalKeepsakeMock,
  deleteJournalEntryMock,
  shell,
  shellState,
} = vi.hoisted(() => {
  const shellObj = {
    scope: null as NimiAppScope | null,
  };
  return {
    getJournalEntriesMock: vi.fn().mockResolvedValue([]),
    insertJournalEntryWithTagsMock: vi.fn().mockResolvedValue(undefined),
    updateJournalEntryWithTagsMock: vi.fn().mockResolvedValue(undefined),
    updateJournalKeepsakeMock: vi.fn().mockResolvedValue(undefined),
    deleteJournalEntryMock: vi.fn().mockResolvedValue(undefined),
    shell: shellObj,
    shellState: {
      mounted: true,
    },
  };
});

vi.mock('@nimiplatform/app-shell', () => ({
  getNimiShell: () => (shellState.mounted ? shell : null),
}));

vi.mock('../../bridge/sqlite-bridge.js', () => ({
  getJournalEntries: getJournalEntriesMock,
  insertJournalEntryWithTags: insertJournalEntryWithTagsMock,
  updateJournalEntryWithTags: updateJournalEntryWithTagsMock,
  updateJournalKeepsake: updateJournalKeepsakeMock,
  deleteJournalEntry: deleteJournalEntryMock,
}));

vi.mock('../../bridge/journal-audio-bridge.js', () => ({
  saveJournalVoiceAudio: vi.fn().mockResolvedValue({ path: 'C:/voice/entry-1.webm' }),
  deleteJournalVoiceAudio: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('../../bridge/journal-photo-bridge.js', () => ({
  saveJournalPhoto: vi.fn().mockResolvedValue({ path: 'C:/photos/journal-1.jpg' }),
  deleteJournalPhoto: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('../../bridge/media-src.js', () => ({ toMediaSrc: (path: string) => path }));

vi.mock('../../engine/observation-matcher.js', () => ({
  getActiveDimensions: (dimensions: unknown) => dimensions,
}));

vi.mock('../../knowledge-base/index.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../knowledge-base/index.js')>()),
  REMINDER_RULES: [],
  OBSERVATION_DIMENSIONS: [
    {
      dimensionId: 'PO-OBS-SOCL-001',
      displayName: 'Social interaction',
      description: '',
      ageRange: { startMonths: 0, endMonths: -1 },
      parentQuestion: 'How did the child relate to others?',
      observableSignals: [],
      guidedQuestions: [],
      quickTags: ['Shared toys'],
      source: 'test',
    },
  ],
}));

vi.mock('./voice-observation-runtime.js', () => ({
  hasVoiceTranscriptionRuntime: vi.fn().mockResolvedValue(true),
  transcribeVoiceObservation: vi.fn(),
}));

vi.mock('./ai-journal-tagging.js', () => ({
  hasJournalTaggingRuntime: vi.fn().mockResolvedValue(true),
  suggestJournalTags: vi.fn().mockResolvedValue({ dimensionId: null, tags: [] }),
}));

vi.mock('../../engine/reminder-actions.js', () => ({
  completeReminderByRule: vi.fn().mockResolvedValue(undefined),
}));

interface MockTrack {
  stop: ReturnType<typeof vi.fn>;
}

function createFakeStream(trackCount = 2): { stream: MediaStream; tracks: MockTrack[] } {
  const tracks: MockTrack[] = Array.from({ length: trackCount }, () => ({ stop: vi.fn() }));
  const stream = {
    getTracks: () => tracks,
  } as unknown as MediaStream;
  return { stream, tracks };
}

class FakeMediaRecorder extends EventTarget {
  static instances: FakeMediaRecorder[] = [];
  static isTypeSupported = vi.fn(() => true);

  readonly stream: MediaStream;
  readonly mimeType: string;
  state: 'inactive' | 'recording' | 'paused' = 'inactive';
  readonly startSpy = vi.fn();
  readonly stopSpy = vi.fn();
  autoEmitStop = true;

  constructor(stream: MediaStream, options?: MediaRecorderOptions) {
    super();
    this.stream = stream;
    this.mimeType = options?.mimeType ?? 'audio/webm';
    FakeMediaRecorder.instances.push(this);
  }

  start(): void {
    this.startSpy();
    this.state = 'recording';
  }

  stop(): void {
    this.stopSpy();
    this.state = 'inactive';
    if (this.autoEmitStop) {
      this.dispatchEvent(new Event('stop'));
    }
  }

  emitData(bytes: Uint8Array<ArrayBuffer>): void {
    const event = new Event('dataavailable') as BlobEvent;
    Object.defineProperty(event, 'data', {
      value: new Blob([bytes], { type: this.mimeType }),
    });
    this.dispatchEvent(event);
  }

  emitStop(): void {
    this.dispatchEvent(new Event('stop'));
  }
}

function makeScope(controller: AbortController, viewKey = 'connection-1'): NimiAppScope {
  return {
    client: {} as NimiAppScope['client'],
    features: {} as NimiAppScope['features'],
    signal: controller.signal,
    viewKey,
  };
}

function installMockLocalStorage() {
  const storage = new Map<string, string>();
  Object.defineProperty(window, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key: string) => (storage.has(key) ? storage.get(key)! : null),
      setItem: (key: string, value: string) => { storage.set(key, value); },
      removeItem: (key: string) => { storage.delete(key); },
      clear: () => { storage.clear(); },
    },
  });
}

function createSavedEntry() {
  return {
    entryId: 'saved-entry-1',
    childId: 'child-1',
    recordedAt: '2026-04-05T09:48:00.000Z',
    contentType: 'text',
    textContent: '已保存的成长随记，不应受录音中断影响。',
    voicePath: null,
    transcriptionText: null,
    dimensionId: 'PO-OBS-SOCL-001',
    selectedTags: JSON.stringify(['Shared toys']),
    moodTag: null,
    recorderId: 'rec-1',
    observationMode: 'quick-capture',
    keepsake: 0,
    keepsakeTitle: null,
    keepsakeReason: null,
    guidedAnswers: null,
    aiSuggestedDimensionId: null,
    aiSuggestedTags: null,
    aiSuggestionAccepted: 0,
    subjectiveNotes: null,
    photoPaths: null,
    createdAt: '2026-04-05T09:48:00.000Z',
    updatedAt: '2026-04-05T09:48:00.000Z',
  };
}

describe('JournalPage voice recording session invalidation (P1-03)', () => {
  const getUserMediaMock = vi.fn<() => Promise<MediaStream>>();
  const audioCtxCloseMock = vi.fn<() => Promise<void>>();
  const createObjectURLMock = vi.fn(() => 'blob:voice-preview');
  const revokeObjectURLMock = vi.fn();

  beforeEach(() => {
    installMockLocalStorage();
    FakeMediaRecorder.instances = [];
    FakeMediaRecorder.isTypeSupported.mockReset().mockReturnValue(true);
    getUserMediaMock.mockReset();
    audioCtxCloseMock.mockReset().mockResolvedValue(undefined);
    createObjectURLMock.mockReset().mockReturnValue('blob:voice-preview');
    revokeObjectURLMock.mockReset();
    getJournalEntriesMock.mockReset().mockResolvedValue([]);
    insertJournalEntryWithTagsMock.mockClear();
    vi.mocked(transcribeVoiceObservation).mockReset();
    shellState.mounted = true;
    shell.scope = null;

    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: { getUserMedia: getUserMediaMock },
    });
    vi.stubGlobal('MediaRecorder', FakeMediaRecorder);
    vi.stubGlobal('AudioContext', class {
      createMediaStreamSource() {
        return { connect: vi.fn() };
      }
      createAnalyser() {
        return {
          fftSize: 1024,
          smoothingTimeConstant: 0.7,
          getByteTimeDomainData: vi.fn(),
        };
      }
      close = audioCtxCloseMock;
    });
    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      value: createObjectURLMock,
    });
    Object.defineProperty(URL, 'revokeObjectURL', {
      configurable: true,
      value: revokeObjectURLMock,
    });
    window.scrollTo = vi.fn();
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
      configurable: true,
      value: vi.fn(),
    });

    useAppStore.setState({
      activeChildId: 'child-1',
      familyId: 'family-1',
      bootstrapReady: true,
      children: [
        {
          childId: 'child-1',
          familyId: 'family-1',
          displayName: 'Mimi',
          gender: 'female',
          birthDate: '2024-01-15',
          birthWeightKg: null,
          birthHeightCm: null,
          birthHeadCircCm: null,
          avatarPath: null,
          nurtureMode: 'balanced',
          nurtureModeOverrides: null,
          allergies: null,
          medicalNotes: null,
          recorderProfiles: [{ id: 'rec-1', name: 'Mom' }],
          createdAt: '2025-01-01T00:00:00.000Z',
          updatedAt: '2025-01-01T00:00:00.000Z',
        },
        {
          childId: 'child-2',
          familyId: 'family-1',
          displayName: 'Nana',
          gender: 'female',
          birthDate: '2023-06-01',
          birthWeightKg: null,
          birthHeightCm: null,
          birthHeadCircCm: null,
          avatarPath: null,
          nurtureMode: 'balanced',
          nurtureModeOverrides: null,
          allergies: null,
          medicalNotes: null,
          recorderProfiles: [{ id: 'rec-1', name: 'Mom' }],
          createdAt: '2025-01-01T00:00:00.000Z',
          updatedAt: '2025-01-01T00:00:00.000Z',
        },
      ],
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('Scenario A: synchronously stops active recording, mic tracks, and in-flight transcription on Home session invalidation without unmounting JournalPage', async () => {
    getJournalEntriesMock.mockResolvedValue([createSavedEntry()]);
    const scopeController = new AbortController();
    shell.scope = makeScope(scopeController);

    let triggerHostInvalidation: (() => void) | null = null;
    const stopInvalidationBinding = bindDesktopSessionInvalidation(
      {
        onSessionInvalidated(listener) {
          triggerHostInvalidation = listener;
          return () => { triggerHostInvalidation = null; };
        },
      },
      {
        disconnectRuntime() {
          scopeController.abort();
          shellState.mounted = true;
    shell.scope = null;
          document.dispatchEvent(new CustomEvent('nimi:scope-change', {
            detail: { scope: null, viewKey: null, retained: false, reason: 'manual-disconnect' },
          }));
        },
        recheck: vi.fn().mockResolvedValue(undefined),
      },
    );

    const { stream, tracks } = createFakeStream(2);
    getUserMediaMock.mockResolvedValueOnce(stream);

    render(
      <TestNavigation initial={{ id: '/journal' }}>
        <JournalPage />
      </TestNavigation>,
    );

    expect(await screen.findByText('已保存的成长随记，不应受录音中断影响。')).toBeTruthy();

    await act(async () => { fireEvent.click(screen.getByRole('button', { name: '语音记事' })); });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: '开始语音记录' })); });
    expect(await screen.findByRole('button', { name: '完成' })).toBeTruthy();

    const recorder = FakeMediaRecorder.instances[0]!;
    recorder.autoEmitStop = false;
    expect(recorder.state).toBe('recording');
    expect(tracks.every((track) => track.stop.mock.calls.length === 0)).toBe(true);

    // Home invalidates the desktop session while JournalPage stays mounted (inert under Shell gate).
    act(() => {
      triggerHostInvalidation?.();
    });

    // Synchronously cancelled: recorder stopped, all mic tracks stopped, analyser closed.
    expect(recorder.stopSpy).toHaveBeenCalledTimes(1);
    for (const track of tracks) {
      expect(track.stop).toHaveBeenCalledTimes(1);
    }
    expect(audioCtxCloseMock).toHaveBeenCalledTimes(1);

    // Recording UI cleared cleanly; unrelated saved entry untouched.
    expect(screen.queryByRole('button', { name: '完成' })).toBeNull();
    expect(screen.getByRole('button', { name: '开始语音记录' })).toBeTruthy();
    expect(screen.getByText('已保存的成长随记，不应受录音中断影响。')).toBeTruthy();

    // Late native recorder events produce zero audio draft or journal writes.
    act(() => {
      recorder.emitData(new Uint8Array([9, 8, 7]));
      recorder.emitStop();
    });
    expect(createObjectURLMock).not.toHaveBeenCalled();
    expect(insertJournalEntryWithTagsMock).not.toHaveBeenCalled();

    stopInvalidationBinding?.();
  });

  it('Scenario A (transcription): aborts in-flight transcription on scope abort without unmounting and discards late transcript', async () => {
    const scopeController = new AbortController();
    shell.scope = makeScope(scopeController);

    const { stream } = createFakeStream(1);
    getUserMediaMock.mockResolvedValueOnce(stream);

    let capturedSignal: AbortSignal | undefined;
    let finishTranscribe!: (value: { transcript: string; artifacts: []; trace: Record<string, never> }) => void;
    vi.mocked(transcribeVoiceObservation).mockImplementationOnce((input) => {
      capturedSignal = input.signal;
      return new Promise((resolve) => { finishTranscribe = resolve; });
    });

    render(
      <TestNavigation initial={{ id: '/journal' }}>
        <JournalPage />
      </TestNavigation>,
    );

    await act(async () => { fireEvent.click(await screen.findByRole('button', { name: '语音记事' })); });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: '开始语音记录' })); });
    expect(await screen.findByRole('button', { name: '完成' })).toBeTruthy();

    const recorder = FakeMediaRecorder.instances[0]!;
    recorder.emitData(new Uint8Array([1, 2, 3, 4]));
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: '完成' })); });
    await act(async () => { fireEvent.click(await screen.findByRole('button', { name: '转为文字' })); });

    await waitFor(() => expect(transcribeVoiceObservation).toHaveBeenCalledTimes(1));
    expect(capturedSignal?.aborted).toBe(false);

    act(() => {
      scopeController.abort();
    });

    expect(capturedSignal?.aborted).toBe(true);
    expect(screen.queryByRole('button', { name: '转为文字' })).toBeNull();
    expect(screen.getByRole('button', { name: '开始语音记录' })).toBeTruthy();

    await act(async () => {
      finishTranscribe({ transcript: '失效会话迟到的语音转写', artifacts: [], trace: {} });
    });

    expect(screen.queryByDisplayValue('失效会话迟到的语音转写')).toBeNull();
    expect(insertJournalEntryWithTagsMock).not.toHaveBeenCalled();
  });

  it('Scenario B: stops every track on a late-resolving getUserMedia MediaStream after session invalidation without unmounting or polluting subsequent child/session state', async () => {
    const scopeController = new AbortController();
    shell.scope = makeScope(scopeController, 'connection-1');

    let resolveMic!: (stream: MediaStream) => void;
    getUserMediaMock.mockImplementationOnce(
      () => new Promise<MediaStream>((resolve) => { resolveMic = resolve; }),
    );

    render(
      <TestNavigation initial={{ id: '/journal' }}>
        <JournalPage />
      </TestNavigation>,
    );

    await act(async () => { fireEvent.click(await screen.findByRole('button', { name: '语音记事' })); });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: '开始语音记录' })); });
    expect(getUserMediaMock).toHaveBeenCalledTimes(1);

    // Session invalidation occurs while still waiting on the OS/browser microphone permission prompt.
    act(() => {
      scopeController.abort();
      shellState.mounted = true;
    shell.scope = null;
      document.dispatchEvent(new CustomEvent('nimi:scope-change', {
        detail: { scope: null, viewKey: null, retained: false, reason: 'signed-out' },
      }));
    });

    // Even if a new session & child become active later while JournalPage stays mounted:
    const nextScopeController = new AbortController();
    act(() => {
      shell.scope = makeScope(nextScopeController, 'connection-2');
      document.dispatchEvent(new CustomEvent('nimi:scope-change', {
        detail: { scope: shell.scope, viewKey: 'connection-2', retained: false, reason: 'connected' },
      }));
      useAppStore.setState({ activeChildId: 'child-2' });
    });

    // Now the stale getUserMedia permission prompt finally resolves with live mic tracks.
    const { stream, tracks } = createFakeStream(2);
    await act(async () => {
      resolveMic(stream);
      await Promise.resolve();
      await Promise.resolve();
    });

    for (const track of tracks) {
      expect(track.stop).toHaveBeenCalledTimes(1);
    }
    expect(FakeMediaRecorder.instances).toHaveLength(0);
    expect(screen.queryByRole('button', { name: '完成' })).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(createObjectURLMock).not.toHaveBeenCalled();
    expect(insertJournalEntryWithTagsMock).not.toHaveBeenCalled();
  });

  it('Scenario C: cancels pending MediaRecorder stop finalization on invalidation so late stop events never populate voiceDraft', async () => {
    const scopeController = new AbortController();
    shell.scope = makeScope(scopeController);

    const { stream, tracks } = createFakeStream(2);
    getUserMediaMock.mockResolvedValueOnce(stream);

    render(
      <TestNavigation initial={{ id: '/journal' }}>
        <JournalPage />
      </TestNavigation>,
    );

    await act(async () => { fireEvent.click(await screen.findByRole('button', { name: '语音记事' })); });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: '开始语音记录' })); });
    expect(await screen.findByRole('button', { name: '完成' })).toBeTruthy();

    const recorder = FakeMediaRecorder.instances[0]!;
    recorder.autoEmitStop = false;
    recorder.emitData(new Uint8Array([5, 6, 7, 8]));

    // User clicks Finish; MediaRecorder has not emitted its async `stop` event yet.
    act(() => { fireEvent.click(screen.getByRole('button', { name: '完成' })); });
    expect(recorder.stopSpy).toHaveBeenCalledTimes(1);

    // Session invalidation fires before `stop` event resolves.
    act(() => {
      scopeController.abort();
    });

    for (const track of tracks) {
      expect(track.stop).toHaveBeenCalledTimes(1);
    }
    expect(screen.queryByRole('button', { name: '完成' })).toBeNull();

    // Late stop event must be ignored completely.
    await act(async () => {
      recorder.emitStop();
      await Promise.resolve();
    });
    expect(createObjectURLMock).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: '转为文字' })).toBeNull();
  });

  it('Scenario D: preserves active local recording across a retained Web transient disconnect, then stops it immediately on true Web revocation', async () => {
    const scopeController = new AbortController();
    const initialScope = makeScope(scopeController, 'connection-1');
    shell.scope = initialScope;
    const webView: NimiAppWebView = { viewKey: 'web-1-1', scope: initialScope };

    const { stream, tracks } = createFakeStream(2);
    getUserMediaMock.mockResolvedValueOnce(stream);

    const view = render(
      <ParentOSWebView.Provider value={webView}>
        <TestNavigation initial={{ id: '/journal' }}>
          <JournalPage />
        </TestNavigation>
      </ParentOSWebView.Provider>,
    );

    await act(async () => { fireEvent.click(await screen.findByRole('button', { name: '语音记事' })); });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: '开始语音记录' })); });
    expect(await screen.findByRole('button', { name: '完成' })).toBeTruthy();

    const recorder = FakeMediaRecorder.instances[0]!;

    // Transient WebRTC disconnect: runtimeScope aborts and shell dispatches retained transient-disconnect synchronously.
    await act(async () => {
      scopeController.abort();
      shellState.mounted = true;
    shell.scope = null;
      document.dispatchEvent(new CustomEvent('nimi:scope-change', {
        detail: { scope: null, viewKey: 'web-1-1', retained: true, reason: 'transient-disconnect' },
      }));
      view.rerender(
        <ParentOSWebView.Provider value={{ viewKey: 'web-1-1', scope: null }}>
          <TestNavigation initial={{ id: '/journal' }}>
            <JournalPage />
          </TestNavigation>
        </ParentOSWebView.Provider>,
      );
      await Promise.resolve();
    });

    // Recording survives the brief transient disconnect while the Web view remains retained.
    expect(recorder.stopSpy).not.toHaveBeenCalled();
    for (const track of tracks) {
      expect(track.stop).not.toHaveBeenCalled();
    }
    expect(screen.getByRole('button', { name: '完成' })).toBeTruthy();

    // True session revocation while still mounted stops the active recording synchronously.
    act(() => {
      document.dispatchEvent(new CustomEvent('nimi:scope-change', {
        detail: { scope: null, viewKey: null, retained: false, reason: 'revoked' },
      }));
    });

    expect(recorder.stopSpy).toHaveBeenCalledTimes(1);
    for (const track of tracks) {
      expect(track.stop).toHaveBeenCalledTimes(1);
    }
    expect(screen.queryByRole('button', { name: '完成' })).toBeNull();
  });

  it('Scenario E: fails closed on Desktop when <nimi-shell> is mounted with scope === null (initially and after invalidation re-render)', async () => {
    // Part 1: already disconnected Desktop (<nimi-shell> mounted with scope === null).
    shellState.mounted = true;
    shell.scope = null;

    render(
      <TestNavigation initial={{ id: '/journal' }}>
        <JournalPage />
      </TestNavigation>,
    );

    await act(async () => { fireEvent.click(await screen.findByRole('button', { name: '语音记事' })); });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: '开始语音记录' })); });
    expect(getUserMediaMock).not.toHaveBeenCalled();

    // Part 2: connected Desktop -> onDesktopSessionInvalidated -> React re-renders scope as null -> click Start Recording.
    const scopeController = new AbortController();
    const hostListeners = new Set<() => void>();
    const stopInvalidationBinding = bindDesktopSessionInvalidation(
      {
        onSessionInvalidated(listener) {
          hostListeners.add(listener);
          return () => { hostListeners.delete(listener); };
        },
      },
      {
        disconnectRuntime() {
          scopeController.abort();
          shell.scope = null;
          document.dispatchEvent(new CustomEvent('nimi:scope-change', {
            detail: { scope: null, viewKey: null, retained: false, reason: 'manual-disconnect' },
          }));
        },
        recheck: vi.fn().mockResolvedValue(undefined),
      },
    );

    act(() => {
      shell.scope = makeScope(scopeController, 'connection-1');
      document.dispatchEvent(new CustomEvent('nimi:scope-change', {
        detail: { scope: shell.scope, viewKey: 'connection-1', retained: false, reason: 'connected' },
      }));
    });

    act(() => {
      for (const listener of [...hostListeners]) {
        listener();
      }
    });

    // After React re-renders with scope === null, clicking Start Recording must still fail closed.
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: '开始语音记录' })); });
    expect(getUserMediaMock).not.toHaveBeenCalled();
    expect(FakeMediaRecorder.instances).toHaveLength(0);
    expect(screen.queryByRole('button', { name: '完成' })).toBeNull();

    stopInvalidationBinding?.();
  });

  it('Scenario F: stops late getUserMedia tracks when Desktop onDesktopSessionInvalidated fires while scope === null', async () => {
    // No mounted <nimi-shell> scope (`scope === null`), so scope.signal has no listener and
    // teardown relies on the desktop session invalidation subscriber.
    shellState.mounted = false;
    shell.scope = null;

    const hostListeners = new Set<() => void>();
    const stopInvalidationBinding = bindDesktopSessionInvalidation(
      {
        onSessionInvalidated(listener) {
          hostListeners.add(listener);
          return () => { hostListeners.delete(listener); };
        },
      },
      {
        disconnectRuntime: vi.fn(),
        recheck: vi.fn().mockResolvedValue(undefined),
      },
    );

    let resolveMic!: (stream: MediaStream) => void;
    getUserMediaMock.mockImplementationOnce(
      () => new Promise<MediaStream>((resolve) => { resolveMic = resolve; }),
    );

    render(
      <TestNavigation initial={{ id: '/journal' }}>
        <JournalPage />
      </TestNavigation>,
    );

    await act(async () => { fireEvent.click(await screen.findByRole('button', { name: '语音记事' })); });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: '开始语音记录' })); });
    expect(getUserMediaMock).toHaveBeenCalledTimes(1);

    act(() => {
      for (const listener of [...hostListeners]) {
        listener();
      }
    });

    const { stream, tracks } = createFakeStream(2);
    await act(async () => {
      resolveMic(stream);
      await Promise.resolve();
      await Promise.resolve();
    });

    for (const track of tracks) {
      expect(track.stop).toHaveBeenCalledTimes(1);
    }
    expect(FakeMediaRecorder.instances).toHaveLength(0);
    expect(screen.queryByRole('button', { name: '完成' })).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(insertJournalEntryWithTagsMock).not.toHaveBeenCalled();

    stopInvalidationBinding?.();
  });

  it('Scenario G: stops late getUserMedia tracks in Web mode when nimi:revoked fires during mic permission wait', async () => {
    const scopeController = new AbortController();
    const initialScope = makeScope(scopeController, 'connection-1');
    shellState.mounted = true;
    shell.scope = initialScope;
    const webView: NimiAppWebView = { viewKey: 'web-1-1', scope: initialScope };

    let resolveMic!: (stream: MediaStream) => void;
    getUserMediaMock.mockImplementationOnce(
      () => new Promise<MediaStream>((resolve) => { resolveMic = resolve; }),
    );

    render(
      <ParentOSWebView.Provider value={webView}>
        <TestNavigation initial={{ id: '/journal' }}>
          <JournalPage />
        </TestNavigation>
      </ParentOSWebView.Provider>,
    );

    await act(async () => { fireEvent.click(await screen.findByRole('button', { name: '语音记事' })); });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: '开始语音记录' })); });
    expect(getUserMediaMock).toHaveBeenCalledTimes(1);

    // Web revocation fires while awaiting OS/browser mic permission without unmounting JournalPage.
    act(() => {
      document.dispatchEvent(new CustomEvent('nimi:revoked', {
        detail: { reasonCode: 'RUNTIME_CLIENT_SOURCE_PAUSED' },
      }));
    });

    const { stream, tracks } = createFakeStream(2);
    await act(async () => {
      resolveMic(stream);
      await Promise.resolve();
      await Promise.resolve();
    });

    for (const track of tracks) {
      expect(track.stop).toHaveBeenCalledTimes(1);
    }
    expect(FakeMediaRecorder.instances).toHaveLength(0);
    expect(screen.queryByRole('button', { name: '完成' })).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(insertJournalEntryWithTagsMock).not.toHaveBeenCalled();
  });

  it('Scenario H: stops late getUserMedia tracks in Web mode when non-retained nimi:scope-change fires during mic permission wait', async () => {
    const scopeController = new AbortController();
    const initialScope = makeScope(scopeController, 'connection-1');
    shellState.mounted = true;
    shell.scope = initialScope;
    const webView: NimiAppWebView = { viewKey: 'web-1-1', scope: initialScope };

    let resolveMic!: (stream: MediaStream) => void;
    getUserMediaMock.mockImplementationOnce(
      () => new Promise<MediaStream>((resolve) => { resolveMic = resolve; }),
    );

    render(
      <ParentOSWebView.Provider value={webView}>
        <TestNavigation initial={{ id: '/journal' }}>
          <JournalPage />
        </TestNavigation>
      </ParentOSWebView.Provider>,
    );

    await act(async () => { fireEvent.click(await screen.findByRole('button', { name: '语音记事' })); });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: '开始语音记录' })); });
    expect(getUserMediaMock).toHaveBeenCalledTimes(1);

    // Non-retained scope loss fires while awaiting OS/browser mic permission without unmounting JournalPage.
    act(() => {
      scopeController.abort();
      shell.scope = null;
      document.dispatchEvent(new CustomEvent('nimi:scope-change', {
        detail: { scope: null, viewKey: null, retained: false, reason: 'signed-out' },
      }));
    });

    const { stream, tracks } = createFakeStream(2);
    await act(async () => {
      resolveMic(stream);
      await Promise.resolve();
      await Promise.resolve();
    });

    for (const track of tracks) {
      expect(track.stop).toHaveBeenCalledTimes(1);
    }
    expect(FakeMediaRecorder.instances).toHaveLength(0);
    expect(screen.queryByRole('button', { name: '完成' })).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(insertJournalEntryWithTagsMock).not.toHaveBeenCalled();
  });
});
