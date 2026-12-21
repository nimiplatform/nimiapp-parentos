// @vitest-environment jsdom

import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { MedicalEventRow } from '../../bridge/sqlite-bridge.js';
import type { ParentosTextGenerationInput, ParentosTextGenerateResult } from '../settings/parentos-ai-runtime.js';
import { useMedicalEventsInsights } from './medical-events-page-insights.js';

const {
  getAppSettingMock,
  setAppSettingMock,
  runParentosTextGenerateMock,
  shell,
} = vi.hoisted(() => ({
  getAppSettingMock: vi.fn().mockResolvedValue(null),
  setAppSettingMock: vi.fn().mockResolvedValue(undefined),
  runParentosTextGenerateMock: vi.fn(),
  shell: {
    scope: { signal: new AbortController().signal } as { signal: AbortSignal } | null,
  },
}));

vi.mock('../../bridge/sqlite-bridge.js', () => ({
  getAppSetting: getAppSettingMock,
  setAppSetting: setAppSettingMock,
}));

vi.mock('../settings/parentos-ai-runtime.js', () => ({
  runParentosTextGenerate: (input: ParentosTextGenerationInput) => runParentosTextGenerateMock(input),
}));

vi.mock('@nimiplatform/app-shell', () => ({
  getNimiShell: () => shell,
}));

function makeEvent(childId: string, eventId: string): MedicalEventRow {
  return {
    eventId,
    childId,
    eventType: 'visit',
    title: '上呼吸道感染复查',
    eventDate: '2026-10-01',
    endDate: null,
    ageMonths: 48,
    severity: 'mild',
    result: null,
    hospital: '儿童医院',
    medication: null,
    dosage: null,
    notes: null,
    photoPath: null,
    createdAt: '2026-10-01T08:00:00.000Z',
    updatedAt: '2026-10-01T08:00:00.000Z',
  };
}

const childA = { childId: 'child-a', displayName: '小安', gender: 'female' as const, birthDate: '2022-10-01' };
const childB = { childId: 'child-b', displayName: '小宁', gender: 'male' as const, birthDate: '2023-05-01' };

describe('useMedicalEventsInsights isolation', () => {
  beforeEach(() => {
    shell.scope = { signal: new AbortController().signal };
    getAppSettingMock.mockReset().mockResolvedValue(null);
    setAppSettingMock.mockReset().mockResolvedValue(undefined);
    runParentosTextGenerateMock.mockReset();
  });

  it('aborts in-flight aggregate insight and event analysis on child switch without cross-writing state or cache', async () => {
    let finishInsight!: (value: ParentosTextGenerateResult) => void;
    let finishEvent!: (value: ParentosTextGenerateResult) => void;
    let insightSignal: AbortSignal | undefined;
    let eventSignal: AbortSignal | undefined;

    runParentosTextGenerateMock.mockImplementation((input: ParentosTextGenerationInput) => {
      if (input.surfaceId === 'parentos.medical.smart-insight') {
        insightSignal = input.signal;
        return new Promise<ParentosTextGenerateResult>((resolve) => { finishInsight = resolve; });
      }
      eventSignal = input.signal;
      return new Promise<ParentosTextGenerateResult>((resolve) => { finishEvent = resolve; });
    });

    const eventA = makeEvent('child-a', 'evt-a');
    const eventB = makeEvent('child-b', 'evt-b');
    const { result, rerender } = renderHook(
      ({ child, events }) => useMedicalEventsInsights(child, events),
      { initialProps: { child: childA as typeof childA | typeof childB, events: [eventA] } },
    );

    void act(() => {
      void result.current.generateAIInsight(true);
      void result.current.analyzeEvent(eventA);
    });

    await waitFor(() => expect(runParentosTextGenerateMock).toHaveBeenCalledTimes(2));
    expect(insightSignal?.aborted).toBe(false);
    expect(eventSignal?.aborted).toBe(false);

    rerender({ child: childB, events: [eventB] });
    expect(insightSignal?.aborted).toBe(true);
    expect(eventSignal?.aborted).toBe(true);

    await act(async () => {
      finishInsight({ ok: true, text: '观察到小安近期有一次门诊记录。', finishReason: 'stop', traceId: 't1' });
      finishEvent({ ok: true, text: '观察到该次门诊记录信息完整。', finishReason: 'stop', traceId: 't2' });
    });

    expect(result.current.aiInsight).toBeNull();
    expect(result.current.eventAiResult).toEqual({});
    expect(setAppSettingMock).not.toHaveBeenCalled();
  });

  it('aborts in-flight medical AI requests when the Nimi session scope is invalidated', async () => {
    const scopeController = new AbortController();
    shell.scope = { signal: scopeController.signal };

    let capturedSignal: AbortSignal | undefined;
    let finish!: (value: ParentosTextGenerateResult) => void;
    runParentosTextGenerateMock.mockImplementation((input: ParentosTextGenerationInput) => {
      capturedSignal = input.signal;
      return new Promise<ParentosTextGenerateResult>((resolve) => { finish = resolve; });
    });

    const eventA = makeEvent('child-a', 'evt-a');
    const { result } = renderHook(() => useMedicalEventsInsights(childA, [eventA]));

    void act(() => {
      void result.current.generateAIInsight(true);
    });

    await waitFor(() => expect(runParentosTextGenerateMock).toHaveBeenCalledTimes(1));
    expect(capturedSignal?.aborted).toBe(false);

    act(() => {
      scopeController.abort();
    });
    expect(capturedSignal?.aborted).toBe(true);

    await act(async () => {
      finish({ ok: true, text: '观察到过期会话结果。', finishReason: 'stop', traceId: 't3' });
    });

    expect(result.current.aiInsight).toBeNull();
    expect(result.current.aiLoading).toBe(false);
    expect(setAppSettingMock).not.toHaveBeenCalled();
  });
});
