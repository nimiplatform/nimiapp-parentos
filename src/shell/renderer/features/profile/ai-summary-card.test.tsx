// @vitest-environment jsdom

import { fireEvent, render, screen } from '@testing-library/react';
import { TestNavigation, NavigationProbe } from '../../testing/navigation.js';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AISummaryCard } from './ai-summary-card.js';

const textGenerateMock = vi.fn();

vi.mock('../../bridge/sqlite-bridge.js', () => ({
  getAppSetting: vi.fn().mockResolvedValue(null),
  setAppSetting: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('../settings/parentos-ai-runtime.js', () => ({
  runParentosTextGenerate: (input: unknown) => textGenerateMock(input),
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
    textGenerateMock.mockReset();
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
});
