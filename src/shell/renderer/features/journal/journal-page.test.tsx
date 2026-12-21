// @vitest-environment jsdom

import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ParentOSDestination } from '../../app-shell/navigation-destinations.js';
import { NavigationProbe, TestNavigation } from '../../testing/navigation.js';
import { useParentOSNavigation } from '../../app-shell/app-navigation.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import JournalPage from './journal-page.js';
import { useAppStore } from '../../app-shell/app-store.js';
import { deleteJournalVoiceAudio, saveJournalVoiceAudio } from '../../bridge/journal-audio-bridge.js';
import { startVoiceRecording } from './voice-observation-recorder.js';
import { transcribeVoiceObservation } from './voice-observation-runtime.js';
import { SilentVoiceRecordingError } from './voice-observation-audio.js';

const {
  getJournalEntriesMock,
  insertJournalEntryWithTagsMock,
  updateJournalEntryWithTagsMock,
  updateJournalKeepsakeMock,
  deleteJournalEntryMock,
  completeReminderByRuleMock,
  hasJournalTaggingRuntimeMock,
  suggestJournalTagsMock,
} = vi.hoisted(() => ({
  getJournalEntriesMock: vi.fn().mockResolvedValue([]),
  insertJournalEntryWithTagsMock: vi.fn().mockResolvedValue(undefined),
  updateJournalEntryWithTagsMock: vi.fn().mockResolvedValue(undefined),
  updateJournalKeepsakeMock: vi.fn().mockResolvedValue(undefined),
  deleteJournalEntryMock: vi.fn().mockResolvedValue(undefined),
  completeReminderByRuleMock: vi.fn().mockResolvedValue(undefined),
  hasJournalTaggingRuntimeMock: vi.fn().mockResolvedValue(true),
  suggestJournalTagsMock: vi.fn(),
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

vi.mock('../../knowledge-base/index.js', async importOriginal => ({
  ...(await importOriginal<typeof import('../../knowledge-base/index.js')>()),
  REMINDER_RULES: [
    {
      ruleId: 'PO-REM-GUIDE-001',
      title: 'Observe response to others',
      description: 'Test practice rule for journal linking.',
      domain: 'language',
      priority: 'P2',
      category: 'stage',
      kind: 'practice',
      actionType: 'observe',
      triggerAge: { startMonths: 0, endMonths: 3 },
      delivery: {
        relaxed: 'card',
        balanced: 'card',
        advanced: 'card',
      },
    },
  ],
  OBSERVATION_MODES: [
    {
      modeId: 'quick-capture',
      displayName: 'Quick Capture',
      duration: '< 1 min',
      guidancePrompt: 'Capture a quick note.',
    },
  ],
  OBSERVATION_DIMENSIONS: [
    {
      dimensionId: 'PO-OBS-SOCL-001',
      displayName: 'Social interaction',
      description: '',
      ageRange: { startMonths: 0, endMonths: -1 },
      parentQuestion: 'How did the child relate to others?',
      observableSignals: [],
      guidedQuestions: ['Who did the child interact with?'],
      quickTags: ['Shared toys', 'Asked for help'],
      source: 'test',
    },
  ],
  JOURNAL_GUIDED_PROMPTS: [
    {
      ruleId: 'PO-REM-GUIDE-001',
      prompts: ['What did you observe?', 'How did the child respond?'],
    },
  ],
  JOURNAL_GUIDED_PROMPT_FALLBACK: {
    observedChangeTemplate: 'What changed for {{title}}?',
    responseEffect: 'What did you adjust?',
  },
}));

vi.mock('./voice-observation-recorder.js', () => ({
  supportsVoiceRecording: vi.fn(() => true),
  startVoiceRecording: vi.fn(),
  revokeVoicePreviewUrl: vi.fn(),
}));

vi.mock('./voice-observation-runtime.js', () => ({
  hasVoiceTranscriptionRuntime: vi.fn().mockResolvedValue(true),
  transcribeVoiceObservation: vi.fn(),
}));

vi.mock('./ai-journal-tagging.js', () => ({
  hasJournalTaggingRuntime: hasJournalTaggingRuntimeMock,
  suggestJournalTags: suggestJournalTagsMock,
}));

vi.mock('../../engine/reminder-actions.js', () => ({
  completeReminderByRule: completeReminderByRuleMock,
}));

function renderPage(initial: ParentOSDestination = { id: '/journal' }) {
  return render(
    <TestNavigation initial={initial}>
      <JournalPage />
    </TestNavigation>,
  );
}

function JournalLeaveControls() {
  const owner = useParentOSNavigation();
  return <>
    <button onClick={() => void owner.open({ id: '/timeline' })}>Leave journal</button>
    <button onClick={() => void owner.switchChild('child-2')}>Switch child</button>
    <NavigationProbe />
  </>;
}

function renderPageWithLeaveControls() {
  return render(<TestNavigation initial={{ id: '/journal' }}><JournalPage /><JournalLeaveControls /></TestNavigation>);
}

function getComposerTextarea() {
  return screen.getByPlaceholderText(/[他她]刚刚做了什么|参考上面的引导问题/i);
}

function createJournalEntry(overrides: Record<string, unknown> = {}) {
  return {
    entryId: 'entry-1',
    childId: 'child-1',
    recordedAt: '2026-04-05T09:48:00.000Z',
    contentType: 'text',
    textContent: '刚才孩子看明朝那些事专注了30分钟。',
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
    ...overrides,
  };
}

function installMockLocalStorage() {
  const storage = new Map<string, string>();
  const localStorageMock = {
    getItem(key: string) {
      return storage.has(key) ? storage.get(key)! : null;
    },
    setItem(key: string, value: string) {
      storage.set(key, value);
    },
    removeItem(key: string) {
      storage.delete(key);
    },
    clear() {
      storage.clear();
    },
  };
  Object.defineProperty(window, 'localStorage', {
    configurable: true,
    value: localStorageMock,
  });
  return localStorageMock;
}

describe('JournalPage', () => {
  beforeEach(() => {
    installMockLocalStorage().clear();
    getJournalEntriesMock.mockResolvedValue([]);
    insertJournalEntryWithTagsMock.mockClear();
    updateJournalEntryWithTagsMock.mockClear();
    updateJournalKeepsakeMock.mockClear();
    deleteJournalEntryMock.mockClear();
    completeReminderByRuleMock.mockClear();
    hasJournalTaggingRuntimeMock.mockResolvedValue(true);
    suggestJournalTagsMock.mockReset();
    suggestJournalTagsMock.mockResolvedValue({
      dimensionId: 'PO-OBS-SOCL-001',
      tags: ['Shared toys'],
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
      ],
    });
  });

  afterEach(() => {
    installMockLocalStorage().clear();
    useAppStore.setState({
      activeChildId: null,
      familyId: null,
      bootstrapReady: false,
      children: [],
    });
    vi.useRealTimers();
    vi.clearAllMocks();
  });

  it('explains silent input without replacing the recording or inventing a transcript', async () => {
    vi.mocked(startVoiceRecording).mockResolvedValueOnce({
      stop: vi.fn().mockResolvedValue({
        blob: new Blob(['silent-recording'], { type: 'audio/webm' }),
        mimeType: 'audio/webm',
        previewUrl: 'blob:silent-recording',
        levelSamples: [0, 0],
        durationMs: 1000,
      }),
      cancel: vi.fn(),
      getLevel: () => 0,
      getDurationMs: () => 1000,
    });
    vi.mocked(transcribeVoiceObservation).mockRejectedValueOnce(new SilentVoiceRecordingError());
    renderPage();
    await act(async () => { fireEvent.click(await screen.findByRole('button', { name: '语音记事' })); });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: '开始语音记录' })); });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: '完成' })); });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: '转为文字' })); });
    expect(await screen.findByText(/这段录音没有检测到声音/)).toBeTruthy();
    expect(screen.getByRole('button', { name: '播放' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '保存' }).hasAttribute('disabled')).toBe(false);
    expect(screen.queryByPlaceholderText('转写结果可以在这里继续修改...')).toBeNull();
    expect(insertJournalEntryWithTagsMock).not.toHaveBeenCalled();
  });

  it('renders the current journal composer shell', async () => {
    renderPage();

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /语音记事/i })).toBeTruthy();
    });

    expect(screen.getByRole('button', { name: /^保存$/i })).toBeTruthy();
    expect(getComposerTextarea()).toBeTruthy();
    expect(screen.queryByRole('button', { name: /专项观察/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /阶段复盘/i })).toBeNull();
  });

  it('saves a text journal entry via the confirmation modal', async () => {
    renderPage();

    fireEvent.change(getComposerTextarea(), {
      target: { value: '她刚刚主动把积木递给了朋友。' },
    });

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /^保存$/i }));
    });

    // Modal opens with text preview
    await waitFor(() => {
      expect(screen.getByRole('dialog', { name: /保存随记/i })).toBeTruthy();
    });

    // Confirm save inside the modal
    await act(async () => {
      const modalSaveButtons = screen.getAllByRole('button', { name: /^保存/ });
      const confirmBtn = modalSaveButtons.find((btn) => btn.closest('[role="dialog"]'));
      fireEvent.click(confirmBtn!);
    });

    await waitFor(() => {
      expect(insertJournalEntryWithTagsMock).toHaveBeenCalledTimes(1);
    });

    expect(insertJournalEntryWithTagsMock.mock.calls[0]?.[0]).toMatchObject({
      childId: 'child-1',
      contentType: 'text',
      textContent: '她刚刚主动把积木递给了朋友。',
      recorderId: 'rec-1',
    });
  });

  it('does not interrupt writing with an inline keepsake prompt', async () => {
    renderPage();

    fireEvent.change(getComposerTextarea(), {
      target: { value: '这是第一次独立完成早餐，我们想记下来。' },
    });

    expect(screen.queryByText(/可以顺手标记为珍藏/)).toBeNull();
    expect(screen.queryByPlaceholderText('比如：第一次独立完成早餐')).toBeNull();
  });

  it('prompts to add the entry to keepsake after save when content matches the suggestion', async () => {
    renderPage();

    fireEvent.change(getComposerTextarea(), {
      target: { value: '这是第一次独立完成早餐，我们想记下来。' },
    });

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /^保存$/i }));
    });

    // Confirm the save-confirmation modal first
    await waitFor(() => {
      expect(screen.getByRole('dialog', { name: /保存随记/i })).toBeTruthy();
    });

    await act(async () => {
      const modalSaveButtons = screen.getAllByRole('button', { name: /^保存/ });
      const confirmBtn = modalSaveButtons.find((btn) => btn.closest('[role="dialog"]'));
      fireEvent.click(confirmBtn!);
    });

    await waitFor(() => {
      expect(insertJournalEntryWithTagsMock).toHaveBeenCalledTimes(1);
    });
    expect(insertJournalEntryWithTagsMock.mock.calls[0]?.[0]).toMatchObject({ keepsake: 0 });

    // Keepsake suggestion modal appears post-save
    let dialog!: HTMLElement;
    await waitFor(() => {
      dialog = screen.getByRole('dialog', { name: '建议加入珍藏' });
      expect(dialog).toBeTruthy();
    });

    fireEvent.change(screen.getByPlaceholderText('比如：第一次独自上台分享'), {
      target: { value: '第一次独立完成早餐' },
    });
    fireEvent.change(screen.getByRole('combobox'), {
      target: { value: 'first-time' },
    });

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: '加入珍藏' }));
    });

    await waitFor(() => {
      expect(updateJournalKeepsakeMock).toHaveBeenCalledWith(
        expect.any(String),
        1,
        expect.any(String),
        '第一次独立完成早餐',
        'first-time',
      );
    });
  });

  it('prompts to enrich title and reason after saving an entry already marked as keepsake', async () => {
    renderPage();

    fireEvent.change(getComposerTextarea(), {
      target: { value: '她今天主动分享了积木。' },
    });

    fireEvent.click(screen.getByRole('button', { name: '标记为珍藏' }));

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /^保存$/i }));
    });

    await waitFor(() => {
      expect(screen.getByRole('dialog', { name: /保存随记/i })).toBeTruthy();
    });
    await act(async () => {
      const modalSaveButtons = screen.getAllByRole('button', { name: /^保存/ });
      const confirmBtn = modalSaveButtons.find((btn) => btn.closest('[role="dialog"]'));
      fireEvent.click(confirmBtn!);
    });

    await waitFor(() => {
      expect(insertJournalEntryWithTagsMock).toHaveBeenCalledTimes(1);
    });
    expect(insertJournalEntryWithTagsMock.mock.calls[0]?.[0]).toMatchObject({ keepsake: 1 });

    await waitFor(() => {
      expect(screen.getByRole('dialog', { name: '补充珍藏信息' })).toBeTruthy();
    });
  });

  it('completes the linked reminder after save when reminder context is present', async () => {
    renderPage({ id: '/journal', reminder: { ruleId: 'PO-REM-GUIDE-001', repeatIndex: 2 } });

    fireEvent.change(getComposerTextarea(), {
      target: { value: '今天留意到她会主动回应别人。' },
    });

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /^保存$/i }));
    });

    // Confirm in modal
    await waitFor(() => {
      expect(screen.getByRole('dialog', { name: /保存随记/i })).toBeTruthy();
    });
    await act(async () => {
      const modalSaveButtons = screen.getAllByRole('button', { name: /^保存/ });
      const confirmBtn = modalSaveButtons.find((btn) => btn.closest('[role="dialog"]'));
      fireEvent.click(confirmBtn!);
    });

    await waitFor(() => {
      expect(insertJournalEntryWithTagsMock).toHaveBeenCalledTimes(1);
      expect(completeReminderByRuleMock).toHaveBeenCalledWith({
        childId: 'child-1',
        ruleId: 'PO-REM-GUIDE-001',
        repeatIndex: 2,
        kind: 'practice',
      });
    });
  });

  it('triggers AI tag analysis in save confirmation modal, not during writing', async () => {
    renderPage();

    fireEvent.change(getComposerTextarea(), {
      target: { value: '她刚刚主动把玩具递给了朋友，并且耐心等待对方回应。' },
    });

    // AI should NOT be triggered while typing
    expect(suggestJournalTagsMock).not.toHaveBeenCalled();

    // Click save — modal opens
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /^保存$/i }));
    });

    await waitFor(() => {
      expect(screen.getByRole('dialog', { name: /保存随记/i })).toBeTruthy();
    });

    // AI analysis is triggered inside the modal
    await waitFor(() => {
      expect(suggestJournalTagsMock).toHaveBeenCalledTimes(1);
    });

    expect(suggestJournalTagsMock.mock.calls[0]?.[0]).toMatchObject({
      draftText: '她刚刚主动把玩具递给了朋友，并且耐心等待对方回应。',
    });
  });

  it('persists confirmed AI tags on the entry and shows them after reloading', async () => {
    const text = '她刚刚主动把玩具递给了朋友，并且耐心等待对方回应。';
    insertJournalEntryWithTagsMock.mockImplementationOnce(async (payload) => {
      getJournalEntriesMock.mockResolvedValue([createJournalEntry(payload)]);
    });
    const view = renderPage();
    fireEvent.change(getComposerTextarea(), { target: { value: text } });
    fireEvent.click(screen.getByRole('button', { name: /^保存$/ }));
    const dialog = await screen.findByRole('dialog', { name: '保存随记' });
    await within(dialog).findByRole('button', { name: 'Shared toys', pressed: true });
    fireEvent.click(within(dialog).getByRole('button', { name: /^保存$/ }));
    await waitFor(() => expect(insertJournalEntryWithTagsMock).toHaveBeenCalledWith(expect.objectContaining({
      textContent: text, dimensionId: 'PO-OBS-SOCL-001', selectedTags: '["Shared toys"]',
      aiTags: [expect.objectContaining({ domain: 'observation', source: 'ai', tag: 'Shared toys' })],
    })));
    view.unmount();
    renderPage();
    expect(await screen.findByText('Shared toys', { selector: 'span' })).toBeTruthy();
    expect(screen.getByText(/观察 · Social interaction/)).toBeTruthy();
  });

  it('does not persist a deselected AI tag or its inferred dimension', async () => {
    renderPage();
    fireEvent.change(getComposerTextarea(), { target: { value: '她刚刚主动把玩具递给了朋友。' } });
    fireEvent.click(screen.getByRole('button', { name: /^保存$/ }));
    const dialog = await screen.findByRole('dialog', { name: '保存随记' });
    fireEvent.click(await within(dialog).findByRole('button', { name: 'Shared toys', pressed: true }));
    fireEvent.click(within(dialog).getByRole('button', { name: /^保存$/ }));
    await waitFor(() => expect(insertJournalEntryWithTagsMock).toHaveBeenCalledWith(expect.objectContaining({
      dimensionId: null, selectedTags: null, aiTags: [],
    })));
  });

  it('distinguishes a failed request from no match and allows retry', async () => {
    suggestJournalTagsMock.mockRejectedValueOnce(new Error('Invalid tag response')).mockResolvedValueOnce({ dimensionId: null, tags: [] });
    renderPage();
    fireEvent.change(getComposerTextarea(), { target: { value: '这是一条普通的日常记录，没有观察孩子的行为。' } });
    fireEvent.click(screen.getByRole('button', { name: /^保存$/ }));
    const dialog = await screen.findByRole('dialog', { name: '保存随记' });
    await within(dialog).findByText('成长关键词识别失败，可重试或直接保存随记');
    expect(within(dialog).queryByText('未匹配到合适的成长标签，可直接保存随记')).toBeNull();
    fireEvent.click(within(dialog).getByRole('button', { name: '重试' }));
    await within(dialog).findByText('未匹配到合适的成长标签，可直接保存随记');
    expect(within(dialog).queryByText('成长关键词识别失败，可重试或直接保存随记')).toBeNull();
    fireEvent.click(within(dialog).getByRole('button', { name: /^保存$/ }));
    await waitFor(() => expect(insertJournalEntryWithTagsMock).toHaveBeenCalledWith(expect.objectContaining({ selectedTags: null, aiTags: [] })));
  });

  it('aborts skipped analysis and never backfills its late response', async () => {
    let finish!: (value: { dimensionId: string; tags: string[] }) => void;
    suggestJournalTagsMock.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    renderPage();
    fireEvent.change(getComposerTextarea(), { target: { value: '她刚刚主动把玩具递给了朋友。' } });
    fireEvent.click(screen.getByRole('button', { name: /^保存$/ }));
    const dialog = await screen.findByRole('dialog', { name: '保存随记' });
    fireEvent.click(await within(dialog).findByRole('button', { name: '保存（跳过 AI 分析）' }));
    await waitFor(() => expect(insertJournalEntryWithTagsMock).toHaveBeenCalledTimes(1));
    expect(suggestJournalTagsMock.mock.calls[0]?.[0].signal.aborted).toBe(true);
    await act(async () => { finish({ dimensionId: 'PO-OBS-SOCL-001', tags: ['Shared toys'] }); });
    expect(insertJournalEntryWithTagsMock).toHaveBeenCalledTimes(1);
    expect(updateJournalEntryWithTagsMock).not.toHaveBeenCalled();
    expect(insertJournalEntryWithTagsMock).toHaveBeenCalledWith(expect.objectContaining({ selectedTags: null, aiTags: [] }));
  });

  it('does not persist or restore journal draft bodies in localStorage', async () => {
    vi.useFakeTimers();
    const view = renderPage();

    fireEvent.change(getComposerTextarea(), {
      target: { value: '先记下来' },
    });

    await act(async () => {
      vi.advanceTimersByTime(2100);
    });

    expect(screen.queryByText(/已自动保存/i)).toBeNull();
    expect(window.localStorage.getItem('parentos:journal-draft:child-1')).toBeNull();

    vi.useRealTimers();

    await act(async () => {
      view.unmount();
    });

    renderPage();

    expect(screen.queryByRole('button', { name: /继续编辑/i })).toBeNull();
    expect((getComposerTextarea() as HTMLTextAreaElement).value).toBe('');
  });

  it('asks before leaving a new draft, keeps it on cancel and leaves without saving on discard', async () => {
    renderPageWithLeaveControls();
    fireEvent.change(getComposerTextarea(), { target: { value: '尚未保存的新随记。' } });
    fireEvent.click(screen.getByRole('button', { name: 'Leave journal' }));
    await screen.findByRole('dialog', { name: '把这段成长留下来？' });
    expect(insertJournalEntryWithTagsMock).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: '继续编辑' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect((getComposerTextarea() as HTMLTextAreaElement).value).toBe('尚未保存的新随记。');
    expect(screen.getByTestId('navigation-probe').textContent).toContain('/journal');
    fireEvent.click(await screen.findByRole('button', { name: 'Leave journal' }));
    await screen.findByRole('dialog', { name: '把这段成长留下来？' });
    fireEvent.click(screen.getByRole('button', { name: '放弃修改' }));
    await waitFor(() => expect(screen.getByTestId('navigation-probe').textContent).toContain('/timeline'));
    expect(insertJournalEntryWithTagsMock).not.toHaveBeenCalled();
    expect(window.localStorage.getItem('parentos:journal-draft:child-1')).toBeNull();
  });

  it('waits for a new draft to be saved before leaving', async () => {
    let finishSave!: () => void;
    insertJournalEntryWithTagsMock.mockImplementationOnce(() => new Promise<void>(resolve => { finishSave = resolve; }));
    renderPageWithLeaveControls();
    fireEvent.change(getComposerTextarea(), { target: { value: '明确保存后再离开。' } });
    fireEvent.click(screen.getByRole('button', { name: 'Leave journal' }));
    await screen.findByRole('dialog', { name: '把这段成长留下来？' });
    fireEvent.click(screen.getByRole('button', { name: '保存并离开' }));
    await waitFor(() => expect(insertJournalEntryWithTagsMock).toHaveBeenCalledTimes(1));
    expect(screen.getByTestId('navigation-probe').textContent).toContain('/journal');
    expect(insertJournalEntryWithTagsMock.mock.calls[0]?.[0]).toMatchObject({ childId: 'child-1', textContent: '明确保存后再离开。' });
    await act(async () => { finishSave(); });
    await waitFor(() => expect(screen.getByTestId('navigation-probe').textContent).toContain('/timeline'));
  });

  it('keeps the original child and new draft when a child switch is cancelled or its save fails', async () => {
    const firstChild = useAppStore.getState().children[0]!;
    useAppStore.setState({ children: [firstChild, { ...firstChild, childId: 'child-2', displayName: 'Second child' }] });
    renderPageWithLeaveControls();
    fireEvent.change(getComposerTextarea(), { target: { value: '属于第一个孩子的草稿。' } });
    fireEvent.click(screen.getByRole('button', { name: 'Switch child' }));
    await screen.findByRole('dialog', { name: '把这段成长留下来？' });
    fireEvent.click(screen.getByRole('button', { name: '继续编辑' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(useAppStore.getState().activeChildId).toBe('child-1');
    insertJournalEntryWithTagsMock.mockRejectedValueOnce(new Error('SQLite write failed'));
    fireEvent.click(await screen.findByRole('button', { name: 'Switch child' }));
    await screen.findByRole('dialog', { name: '把这段成长留下来？' });
    fireEvent.click(screen.getByRole('button', { name: '保存并离开' }));
    await screen.findByText('未能保存这条随记，请保留当前内容并重试。');
    expect(useAppStore.getState().activeChildId).toBe('child-1');
    expect((getComposerTextarea() as HTMLTextAreaElement).value).toBe('属于第一个孩子的草稿。');
    expect(screen.getByTestId('navigation-probe').textContent).toContain('/journal');
  });

  it('clears legacy localStorage journal draft keys instead of restoring them', async () => {
    window.localStorage.setItem('parentos:journal-draft:child-1', JSON.stringify({
      version: 1,
      childId: 'child-1',
      textContent: '很久前的草稿',
      selectedDimension: null,
      selectedTags: [],
      selectedRecorderId: 'rec-1',
      keepsake: false,
      moodTag: null,
      subjectiveNotes: '',
      updatedAt: new Date(Date.now() - 10 * 60 * 1000).toISOString(),
    }));

    renderPage();

    expect(screen.queryByRole('button', { name: /继续编辑/i })).toBeNull();
    expect((getComposerTextarea() as HTMLTextAreaElement).value).toBe('');
    expect(window.localStorage.getItem('parentos:journal-draft:child-1')).toBeNull();
  });

  it('clears legacy localStorage journal draft keys when the page regains focus', async () => {
    renderPage();

    window.localStorage.setItem('parentos:journal-draft:child-1', JSON.stringify({
      version: 1,
      childId: 'child-1',
      textContent: '被打断前的随手记',
      selectedDimension: null,
      selectedTags: [],
      selectedRecorderId: 'rec-1',
      keepsake: false,
      moodTag: null,
      subjectiveNotes: '',
      updatedAt: '2026-04-14T07:30:00.000Z',
    }));

    await act(async () => {
      window.dispatchEvent(new Event('focus'));
    });

    expect(screen.queryByRole('button', { name: /继续编辑/i })).toBeNull();
    expect((getComposerTextarea() as HTMLTextAreaElement).value).toBe('');
    expect(window.localStorage.getItem('parentos:journal-draft:child-1')).toBeNull();
  });

  it('clears the local draft after a successful save', async () => {
    vi.useFakeTimers();
    renderPage();

    fireEvent.change(getComposerTextarea(), {
      target: { value: '先记下来' },
    });

    await act(async () => {
      vi.advanceTimersByTime(2100);
    });

    expect(window.localStorage.getItem('parentos:journal-draft:child-1')).toBeNull();
    vi.useRealTimers();

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /^保存$/i }));
    });

    // Confirm in modal
    await waitFor(() => {
      expect(screen.getByRole('dialog', { name: /保存随记/i })).toBeTruthy();
    });
    await act(async () => {
      const modalSaveButtons = screen.getAllByRole('button', { name: /^保存/ });
      const confirmBtn = modalSaveButtons.find((btn) => btn.closest('[role="dialog"]'));
      fireEvent.click(confirmBtn!);
    });

    await waitFor(() => {
      expect(insertJournalEntryWithTagsMock).toHaveBeenCalledTimes(1);
    });

    expect(window.localStorage.getItem('parentos:journal-draft:child-1')).toBeNull();
  });

  it('loads an entry into the composer when editing and saves updates in place', async () => {
    getJournalEntriesMock.mockResolvedValue([createJournalEntry({
      contentType: 'mixed',
      voicePath: 'C:/voice/original.webm',
      selectedTags: JSON.stringify(['Shared toys', 'Asked for help']),
    })]);

    renderPage();

    await waitFor(() => {
      expect(screen.getByText(/刚才孩子看明朝那些事专注了30分钟/i)).toBeTruthy();
    });

    fireEvent.click(screen.getByRole('button', { name: /更多操作/i }));
    fireEvent.click(screen.getByText('编辑'));

    await waitFor(() => {
      expect(screen.getByText(/正在编辑 2026-04-05 09:48 的记录/i)).toBeTruthy();
      expect(screen.getByRole('button', { name: /保存修改/i })).toBeTruthy();
      expect(screen.getAllByLabelText('录音回听')).toHaveLength(2);
    });

    await waitFor(() => {
      expect(document.activeElement).toBe(getComposerTextarea());
    });

    fireEvent.change(getComposerTextarea(), {
      target: { value: '更新后的随手记内容。' },
    });
    const removedTag = screen.getByRole('button', { name: 'Asked for help', pressed: true });
    fireEvent.click(removedTag);
    expect(removedTag.getAttribute('aria-pressed')).toBe('false');

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /保存修改/i }));
    });

    await waitFor(() => {
      expect(updateJournalEntryWithTagsMock).toHaveBeenCalledTimes(1);
    });

    expect(updateJournalEntryWithTagsMock.mock.calls[0]?.[0]).toMatchObject({
      entryId: 'entry-1',
      childId: 'child-1',
      textContent: '更新后的随手记内容。',
      contentType: 'mixed',
      voicePath: 'C:/voice/original.webm',
      selectedTags: JSON.stringify(['Shared toys']),
      recorderId: 'rec-1',
      observationMode: 'quick-capture',
    });
  });

  it('keeps the original recording through a failed replacement and cleans it up after retry', async () => {
    const originalPath = 'C:/voice/entry-1.webm';
    getJournalEntriesMock.mockResolvedValue([createJournalEntry({ voicePath: originalPath, contentType: 'mixed' })]);
    vi.mocked(saveJournalVoiceAudio).mockImplementation(async ({ entryId }) => ({ path: `C:/voice/${entryId}.webm` }));
    updateJournalEntryWithTagsMock.mockRejectedValueOnce(new Error('save failed'));
    vi.mocked(startVoiceRecording).mockResolvedValueOnce({
      stop: vi.fn().mockResolvedValue({
        blob: new Blob(['new recording'], { type: 'audio/webm' }), mimeType: 'audio/webm',
        previewUrl: 'blob:new-recording', levelSamples: [], durationMs: 1000,
      }),
      cancel: vi.fn(), getLevel: () => 0, getDurationMs: () => 1000,
    });
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: '更多操作' }));
    fireEvent.click(screen.getByText('编辑'));
    fireEvent.click(screen.getByRole('button', { name: '语音记事' }));
    fireEvent.click(screen.getByRole('button', { name: '开始语音记录' }));
    fireEvent.click(await screen.findByRole('button', { name: '完成' }));
    fireEvent.click(await screen.findByRole('button', { name: '保存修改' }));

    await screen.findByText('未能保存这条随记，请保留当前内容并重试。');
    const failedPath = updateJournalEntryWithTagsMock.mock.calls[0]?.[0].voicePath;
    expect(failedPath).toBeTruthy();
    expect(failedPath).not.toBe(originalPath);
    expect(vi.mocked(deleteJournalVoiceAudio).mock.calls).toEqual([[failedPath]]);

    fireEvent.click(screen.getByRole('button', { name: '保存修改' }));
    await waitFor(() => expect(deleteJournalVoiceAudio).toHaveBeenCalledWith(originalPath));
    const replacement = updateJournalEntryWithTagsMock.mock.calls[1]?.[0];
    expect(replacement.entryId).toBe('entry-1');
    expect([originalPath, failedPath]).not.toContain(replacement.voicePath);
  });

  it('opens a lightweight keepsake prompt after toggling an existing entry into keepsake', async () => {
    getJournalEntriesMock
      .mockResolvedValueOnce([createJournalEntry()])
      .mockResolvedValueOnce([createJournalEntry({ keepsake: 1 })]);

    renderPage();

    await waitFor(() => {
      expect(screen.getByRole('button', { name: '标记珍藏' })).toBeTruthy();
    });

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: '标记珍藏' }));
    });

    await waitFor(() => {
      expect(updateJournalKeepsakeMock).toHaveBeenCalledWith('entry-1', 1, expect.any(String));
    });

    await waitFor(() => {
      expect(screen.getByRole('dialog', { name: '补充珍藏信息' })).toBeTruthy();
    });

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: '跳过' }));
    });

    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: '补充珍藏信息' })).toBeNull();
    });
  });

  it('shows a keepsake empty-state hint when the keepsake filter has no entries', async () => {
    getJournalEntriesMock.mockResolvedValue([createJournalEntry()]);

    renderPage({ id: '/journal', filter: 'keepsake' });

    await waitFor(() => {
      expect(screen.getByText('还没有珍藏的成长瞬间')).toBeTruthy();
    });
  });

  it('saves a backdated entry when the recordedAt picker chooses a preset', async () => {
    renderPage();

    fireEvent.change(getComposerTextarea(), {
      target: { value: '昨天她第一次自己穿好鞋子。' },
    });

    fireEvent.click(screen.getByRole('button', { name: /调整记录时间/i }));

    await waitFor(() => {
      expect(screen.getByRole('dialog', { name: /选择记录时间/i })).toBeTruthy();
    });

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /^昨天 19:00$/ }));
    });

    expect(screen.getByRole('button', { name: /调整记录时间/i }).textContent).toMatch(/昨天/);

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /^保存$/i }));
    });

    await waitFor(() => {
      expect(screen.getByRole('dialog', { name: /保存随记/i })).toBeTruthy();
    });
    await act(async () => {
      const modalSaveButtons = screen.getAllByRole('button', { name: /^保存/ });
      const confirmBtn = modalSaveButtons.find((btn) => btn.closest('[role="dialog"]'));
      fireEvent.click(confirmBtn!);
    });

    await waitFor(() => {
      expect(insertJournalEntryWithTagsMock).toHaveBeenCalledTimes(1);
    });

    const passedRecordedAt = insertJournalEntryWithTagsMock.mock.calls[0]?.[0]?.recordedAt as string;
    expect(typeof passedRecordedAt).toBe('string');
    const yesterdayLocal = new Date();
    yesterdayLocal.setDate(yesterdayLocal.getDate() - 1);
    yesterdayLocal.setHours(19, 0, 0, 0);
    expect(new Date(passedRecordedAt).getTime()).toBe(yesterdayLocal.getTime());
  });

  it('confirms before deleting an entry and removes it from the timeline', async () => {
    getJournalEntriesMock
      .mockResolvedValueOnce([createJournalEntry()])
      .mockResolvedValueOnce([]);

    renderPage();

    await waitFor(() => {
      expect(screen.getByText(/刚才孩子看明朝那些事专注了30分钟/i)).toBeTruthy();
    });

    fireEvent.click(screen.getByRole('button', { name: /更多操作/i }));
    fireEvent.click(screen.getByText('删除'));

    await waitFor(() => {
      expect(screen.getByRole('dialog', { name: /删除随记/i })).toBeTruthy();
    });

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /确认删除/i }));
    });

    await waitFor(() => {
      expect(deleteJournalEntryMock).toHaveBeenCalledWith('entry-1');
    });

    await waitFor(() => {
      expect(screen.getByText(/还没有随记，先写下一条吧/i)).toBeTruthy();
    });
  });

  it('cancels a microphone session that resolves after switching to another child profile', async () => {
    const firstChild = useAppStore.getState().children[0]!;
    useAppStore.setState({
      children: [firstChild, { ...firstChild, childId: 'child-2', displayName: 'Second child' }],
    });
    let resolveMic!: (session: Awaited<ReturnType<typeof startVoiceRecording>>) => void;
    const cancelSpy = vi.fn();
    vi.mocked(startVoiceRecording).mockImplementationOnce(() => new Promise((resolve) => { resolveMic = resolve; }));

    renderPage();
    await act(async () => { fireEvent.click(await screen.findByRole('button', { name: '语音记事' })); });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: '开始语音记录' })); });

    act(() => { useAppStore.setState({ activeChildId: 'child-2' }); });

    await act(async () => {
      resolveMic({
        stop: vi.fn(),
        cancel: cancelSpy,
        getLevel: () => 0,
        getDurationMs: () => 0,
      });
    });

    expect(cancelSpy).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('button', { name: '完成' })).toBeNull();
  });

  it('aborts in-flight voice transcription on child switch and never writes stale transcript into the next child', async () => {
    const firstChild = useAppStore.getState().children[0]!;
    useAppStore.setState({
      children: [firstChild, { ...firstChild, childId: 'child-2', displayName: 'Second child' }],
    });
    vi.mocked(startVoiceRecording).mockResolvedValueOnce({
      stop: vi.fn().mockResolvedValue({
        blob: new Blob(['child-1-voice'], { type: 'audio/webm' }),
        mimeType: 'audio/webm',
        previewUrl: 'blob:child-1-voice',
        levelSamples: [0.2, 0.4],
        durationMs: 1200,
      }),
      cancel: vi.fn(),
      getLevel: () => 0.2,
      getDurationMs: () => 1200,
    });
    let capturedSignal: AbortSignal | undefined;
    let finishTranscribe!: (value: { transcript: string; artifacts: []; trace: Record<string, never> }) => void;
    vi.mocked(transcribeVoiceObservation).mockImplementationOnce((input) => {
      capturedSignal = input.signal;
      return new Promise((resolve) => { finishTranscribe = resolve; });
    });

    renderPage();
    await act(async () => { fireEvent.click(await screen.findByRole('button', { name: '语音记事' })); });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: '开始语音记录' })); });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: '完成' })); });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: '转为文字' })); });

    await waitFor(() => expect(transcribeVoiceObservation).toHaveBeenCalledTimes(1));
    expect(capturedSignal?.aborted).toBe(false);

    act(() => { useAppStore.setState({ activeChildId: 'child-2' }); });
    expect(capturedSignal?.aborted).toBe(true);

    await act(async () => {
      finishTranscribe({ transcript: '旧档案的语音转写文本', artifacts: [], trace: {} });
    });

    expect(screen.queryByDisplayValue('旧档案的语音转写文本')).toBeNull();
    expect(insertJournalEntryWithTagsMock).not.toHaveBeenCalled();
  });
});
