// @vitest-environment jsdom

import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { TestNavigation, NavigationProbe } from '../../testing/navigation.js';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AISummaryCard } from './ai-summary-card.js';
import { setAppSetting } from '../../bridge/sqlite-bridge.js';
import type { ParentosTextGenerationInput, ParentosTextGenerateResult } from '../settings/parentos-ai-runtime.js';

const textGenerateMock = vi.fn();

vi.mock('../../bridge/sqlite-bridge.js', () => ({
  getAppSetting: vi.fn().mockResolvedValue(null),
  setAppSetting: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('../settings/parentos-ai-runtime.js', () => ({
  runParentosTextGenerate: (input: ParentosTextGenerationInput) => textGenerateMock(input),
}));

function failWith(reasonCode: string) {
  textGenerateMock.mockResolvedValue({ ok: false, error: { message: reasonCode, reasonCode } });
}

function renderCard() {
  return render(
    <TestNavigation>
      <AISummaryCard
        domain="overview"
        childName="Mimi"
        childId="child-1"
        ageLabel="4岁11个月"
        gender="female"
        dataContext="身高 110.8 cm"
      />
    <NavigationProbe /></TestNavigation>,
  );
}

const shell = vi.hoisted(() => ({
  scope: { signal: new AbortController().signal },
  openCenter: vi.fn(),
}));
vi.mock('@nimiplatform/app-shell', () => ({ getNimiShell: () => shell }));

describe('AISummaryCard unavailable guidance (PO-PROF-016)', () => {
  beforeEach(() => {
    shell.scope = { signal: new AbortController().signal };
    textGenerateMock.mockReset();
    vi.mocked(setAppSetting).mockClear();
  });

  it('opens model selection in place when the text model is missing', async () => {
    failWith('parentos-ai-capability-not-configured');
    renderCard();

    expect(await screen.findByText('要生成分析，请点侧边的 Nimi 按钮选择文字模型。')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '选择文字模型' }));
    expect(shell.openCenter).toHaveBeenLastCalledWith({ section: 'models', slotId: 'main' });
    expect(screen.getByTestId('navigation-probe').textContent).not.toContain('/settings/ai');
    expect(screen.queryByRole('button', { name: '重试' })).toBeNull();
    expect(screen.queryByRole('button', { name: '重新生成' })).toBeNull();
  });

  it('asks to open ParentOS from Nimi Desktop and keeps retry when the host bridge is absent', async () => {
    failWith('nimi-shell-runtime-bridge-unavailable');
    renderCard();

    expect(await screen.findByText('请从 Nimi 桌面端的「应用」中打开 ParentOS 后查看智能分析')).toBeTruthy();
    expect(screen.getByRole('button', { name: '重试' })).toBeTruthy();
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('keeps retry next to the model action on other runtime failures', async () => {
    failWith('runtime-service-unavailable');
    renderCard();

    const retry = await screen.findByRole('button', { name: '重试' });
    expect(screen.getByText('这次未能生成分析。可以重试，或点侧边的 Nimi 按钮检查文字模型。')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '检查文字模型' }));
    expect(shell.openCenter).toHaveBeenLastCalledWith({ section: 'models', slotId: 'main' });
    expect(screen.getByTestId('navigation-probe').textContent).not.toContain('/settings/ai');

    textGenerateMock.mockResolvedValue({ ok: true, text: '观察到身高稳步增长。', finishReason: 'stop', traceId: 'trace-1' });
    fireEvent.click(retry);

    expect(await screen.findByText('观察到身高稳步增长。')).toBeTruthy();
    expect(screen.queryByRole('button', { name: '重试' })).toBeNull();
  });

  it('aborts in-flight generation on child switch and never writes the old child summary into state or cache', async () => {
    let finishOld!: (value: ParentosTextGenerateResult) => void;
    let firstSignal: AbortSignal | undefined;
    textGenerateMock
      .mockImplementationOnce((input: ParentosTextGenerationInput) => {
        firstSignal = input.signal;
        return new Promise<ParentosTextGenerateResult>((resolve) => { finishOld = resolve; });
      })
      .mockResolvedValueOnce({ ok: true, text: '观察到小宁近期身高平稳记录。', finishReason: 'stop', traceId: 't-child-2' });

    const view = render(
      <TestNavigation>
        <AISummaryCard
          domain="overview"
          childName="Mimi"
          childId="child-1"
          ageLabel="4岁11个月"
          gender="female"
          dataContext="身高 110.8 cm"
        />
      </TestNavigation>,
    );

    await waitFor(() => expect(textGenerateMock).toHaveBeenCalledTimes(1));
    expect(firstSignal?.aborted).toBe(false);

    view.rerender(
      <TestNavigation>
        <AISummaryCard
          domain="overview"
          childName="Nana"
          childId="child-2"
          ageLabel="3岁2个月"
          gender="female"
          dataContext="身高 96.4 cm"
        />
      </TestNavigation>,
    );

    expect(firstSignal?.aborted).toBe(true);
    expect(await screen.findByText('观察到小宁近期身高平稳记录。')).toBeTruthy();

    await act(async () => {
      finishOld({ ok: true, text: '观察到旧档案过期分析。', finishReason: 'stop', traceId: 't-child-1' });
    });

    expect(screen.queryByText('观察到旧档案过期分析。')).toBeNull();
    expect(screen.getByText('观察到小宁近期身高平稳记录。')).toBeTruthy();
    expect(vi.mocked(setAppSetting).mock.calls.every(([key]) => key === 'ai_summary_v5_child-2_overview')).toBe(true);
  });

  it('aborts in-flight generation and skips cache write when the Nimi scope is invalidated', async () => {
    const scopeController = new AbortController();
    shell.scope = { signal: scopeController.signal };

    let finish!: (value: ParentosTextGenerateResult) => void;
    let capturedSignal: AbortSignal | undefined;
    textGenerateMock.mockImplementationOnce((input: ParentosTextGenerationInput) => {
      capturedSignal = input.signal;
      return new Promise<ParentosTextGenerateResult>((resolve) => { finish = resolve; });
    });

    renderCard();
    await waitFor(() => expect(textGenerateMock).toHaveBeenCalledTimes(1));
    expect(capturedSignal?.aborted).toBe(false);

    act(() => {
      scopeController.abort();
    });
    expect(capturedSignal?.aborted).toBe(true);

    await act(async () => {
      finish({ ok: true, text: '观察到失效会话返回。', finishReason: 'stop', traceId: 't-stale' });
    });

    expect(screen.queryByText('观察到失效会话返回。')).toBeNull();
    expect(setAppSetting).not.toHaveBeenCalled();
  });
});
