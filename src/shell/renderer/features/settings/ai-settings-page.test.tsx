// @vitest-environment jsdom

import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { TestNavigation } from '../../testing/navigation.js';
import { TooltipProvider } from '@nimiplatform/kit/ui';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { i18n } from '../../i18n/index.js';
import AiSettingsPage from './ai-settings-page.js';

const openCenter = vi.hoisted(() => vi.fn());
vi.mock('@nimiplatform/app-shell', () => ({
  getNimiShell: () => ({ scope: {}, openCenter }),
}));
const readParentosAIConfigMock = vi.fn();
vi.mock('./parentos-ai-config.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./parentos-ai-config.js')>()),
  readParentosAIConfig: (slotId?: string) => readParentosAIConfigMock(slotId),
}));

if (!window.HTMLElement.prototype.scrollIntoView) {
  Object.defineProperty(window.HTMLElement.prototype, 'scrollIntoView', { configurable: true, value: vi.fn() });
}

const OWNER = { owner: { oneofKind: 'app', app: { appId: 'nimi.parentos' } } };

const LOCAL_TEXT_INTENT = {
  capabilityContract: 'text.generate',
  requiredFeatures: [],
  route: { oneofKind: 'local', local: {} },
};

const CLOUD_TEXT_INTENT = {
  capabilityContract: 'text.generate',
  requiredFeatures: [],
  route: {
    oneofKind: 'cloud',
    cloud: {
      connectorRef: 'connector-work',
      target: { modelId: 'cloud-text-model', provider: 'provider-test' },
    },
  },
};

const EXTERNAL_TEXT_INTENT = {
  capabilityContract: 'text.generate',
  requiredFeatures: [],
  route: {
    oneofKind: 'external',
    external: {
      executorRef: 'ollama-local',
      targetRef: 'target-1',
    },
  },
};

const DECLARED_CONFIG = { owner: OWNER, capabilities: [LOCAL_TEXT_INTENT] };

const READY_LOCAL_TEXT = {
  capabilityContract: 'text.generate',
  state: 'ready',
  resource: {
    oneofKind: 'local',
    local: {
      loadoutRef: 'text-local',
      label: 'Text local',
      capabilityContract: 'text.generate',
      implementation: { implementationId: 'text-local', driverId: 'local', driverDialect: 'test/local/v1' },
      implementationSupportedFeatures: [],
      configuredFeatures: [],
      state: 'ready',
      reasons: [],
    },
  },
  reasons: [],
};

const READY_CLOUD_TEXT = {
  capabilityContract: 'text.generate',
  state: 'ready',
  resource: {
    oneofKind: 'cloud',
    cloud: {
      connector: { connectorRef: 'connector-work', label: 'Work account', provider: 'provider-test', state: 'ready', reasons: [] },
      target: {
        connectorRef: 'connector-work',
        label: 'Cloud text model',
        capabilityContract: 'text.generate',
        target: { modelId: 'cloud-text-model', provider: 'provider-test' },
        supportedFeatures: [],
        state: 'ready',
        reasons: [],
      },
    },
  },
  reasons: [],
};

const READY_EXTERNAL_TEXT = {
  capabilityContract: 'text.generate',
  state: 'ready',
  resource: {
    oneofKind: 'external',
    external: {
      executor: { executorRef: 'ollama-local', displayName: 'Local Service', adapterKind: 'ollama', locality: 'same_host', state: 'ready', reasons: [] },
      target: {
        executorRef: 'ollama-local',
        targetRef: 'target-1',
        displayName: 'Local Service Model',
        modelName: 'local-service-model',
        capabilityContract: 'text.generate',
        supportedFeatures: [],
        state: 'ready',
        reasons: [],
      },
    },
  },
  reasons: [],
};

const DECLARED_SNAPSHOT = {
  config: DECLARED_CONFIG,
  revision: '1',
  effectiveSelections: [READY_LOCAL_TEXT],
};

const NOT_CONFIGURED = {
  state: 'not-configured',
  reasonCode: 'ai-config-not-found',
  snapshot: { config: null, revision: '0', effectiveSelections: [] },
};

describe('AiSettingsPage', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('zh');
    openCenter.mockClear();
    readParentosAIConfigMock.mockReset().mockImplementation(async (slotId?: string) => (
      slotId === 'speech' ? NOT_CONFIGURED : { state: 'ready', snapshot: DECLARED_SNAPSHOT }
    ));
  });

  function renderPage() {
    return render(
      <TooltipProvider>
        <TestNavigation>
          <AiSettingsPage />
        </TestNavigation>
      </TooltipProvider>,
    );
  }

  it('shows feature readiness and points to the single Nimi control at the window edge', async () => {
    const { container } = renderPage();
    await screen.findByText('成长顾问');
    expect(container.textContent).toContain('云端');
    fireEvent.click(screen.getByRole('button', { name: '选择文字模型' }));
    fireEvent.click(screen.getByRole('button', { name: '选择转写模型' }));
    expect(openCenter.mock.calls).toEqual([
      [{ section: 'models', slotId: 'main' }],
      [{ section: 'models', slotId: 'speech' }],
    ]);
    expect(container.querySelector('nimi-model-pill, nimi-status-pill')).toBeNull();
  });

  it('refreshes feature availability when a model changes in the shell', async () => {
    renderPage();
    const advisor = await screen.findByText('成长顾问');
    await waitFor(() => expect(advisor.parentElement?.textContent).toContain('本地模型'));
    readParentosAIConfigMock.mockResolvedValue(NOT_CONFIGURED);
    await act(async () => {
      document.dispatchEvent(new CustomEvent('nimi:slot-change', { detail: { slotId: 'main' } }));
    });
    await waitFor(() => expect(advisor.parentElement?.textContent).toContain('尚未选择模型'));
  });

  it('distinguishes configured, configurable, and unsupported features and names the route', async () => {
    const { container } = renderPage();

    await waitFor(() => {
      expect(screen.getByText('AI 功能与数据使用')).toBeTruthy();
    });
    await waitFor(() => {
      expect(container.textContent).toContain('成长顾问');
      expect(container.textContent).toContain('报告图片识别');
      expect(container.textContent).toContain('语音转写');
      expect(container.textContent).toContain('可用');
      expect(container.textContent).toContain('尚未选择模型');
      expect(container.textContent).toContain('当前版本暂不支持');
      expect(container.textContent).toContain('无法手动开启');
    });
    const advisor = await screen.findByText('成长顾问');
    expect(advisor.parentElement?.textContent).toContain('本地模型');
  });

  it('shows a committed but missing Local route as unavailable instead of unconfigured', async () => {
    readParentosAIConfigMock.mockImplementation(async (slotId?: string) => (
      slotId === 'speech'
        ? NOT_CONFIGURED
        : {
          state: 'ready',
          snapshot: {
            ...DECLARED_SNAPSHOT,
            effectiveSelections: [{
              capabilityContract: 'text.generate',
              state: 'missing',
              resource: null,
              reasons: ['AI_LOCAL_SELECTION_NOT_FOUND'],
            }],
          },
        }
    ));
    renderPage();

    const advisor = await screen.findByText('成长顾问');
    await waitFor(() => expect(advisor.parentElement?.textContent).toContain('暂不可用'));
    expect(advisor.parentElement?.textContent).not.toContain('尚未选择模型');
  });

  it('treats ready Cloud and Local Service routes as available and names them for each feature', async () => {
    readParentosAIConfigMock.mockImplementation(async (slotId?: string) => (
      slotId === 'speech'
        ? NOT_CONFIGURED
        : {
          state: 'ready',
          snapshot: {
            config: { owner: OWNER, capabilities: [CLOUD_TEXT_INTENT] },
            revision: '3',
            effectiveSelections: [READY_CLOUD_TEXT],
          },
        }
    ));
    const { unmount } = renderPage();

    const advisor = await screen.findByText('成长顾问');
    await waitFor(() => expect(advisor.parentElement?.textContent).toContain('可用'));
    expect(advisor.parentElement?.textContent).toContain('云端模型');
    expect(advisor.parentElement?.textContent).not.toContain('暂不可用');
    expect(document.body.textContent).not.toMatch(/仅限本地|不提供新的云端选项|改为本地/u);
    unmount();

    readParentosAIConfigMock.mockImplementation(async (slotId?: string) => (
      slotId === 'speech'
        ? NOT_CONFIGURED
        : {
          state: 'ready',
          snapshot: {
            config: { owner: OWNER, capabilities: [EXTERNAL_TEXT_INTENT] },
            revision: '4',
            effectiveSelections: [READY_EXTERNAL_TEXT],
          },
        }
    ));
    renderPage();
    const externalAdvisor = await screen.findByText('成长顾问');
    await waitFor(() => expect(externalAdvisor.parentElement?.textContent).toContain('可用'));
    expect(externalAdvisor.parentElement?.textContent).toContain('本地服务');
  });

  it('keeps local feature descriptions visible without duplicating the shell access gate', async () => {
    readParentosAIConfigMock.mockResolvedValue({ state: 'unavailable', reasonCode: 'nimi-shell-runtime-bridge-unavailable' });
    const { container } = renderPage();
    await waitFor(() => expect(container.textContent).toContain('连接未就绪，待确认'));
    expect(screen.queryByRole('button', { name: '重试连接' })).toBeNull();
    expect(container.textContent).not.toContain('nimi-shell-runtime-bridge-unavailable');
  });

  it('does not confuse an unread configuration with an absent model', async () => {
    readParentosAIConfigMock.mockResolvedValue({ state: 'unavailable', reasonCode: 'runtime-permission-denied' });
    renderPage();
    const advisor = await screen.findByText('成长顾问');
    await waitFor(() => expect(advisor.parentElement?.textContent).toContain('配置未读取，待确认'));
    expect(advisor.parentElement?.textContent).not.toContain('尚未选择模型');
  });

  it('hides stale readiness when refresh fails', async () => {
    renderPage();
    const advisor = await screen.findByText('成长顾问');
    await waitFor(() => expect(advisor.parentElement?.textContent).toContain('本地模型'));
    readParentosAIConfigMock.mockResolvedValue({ state: 'unavailable', reasonCode: 'runtime-service-unavailable' });
    fireEvent.click(screen.getByRole('button', { name: '刷新状态' }));
    await waitFor(() => expect(advisor.parentElement?.textContent).toContain('配置未读取，待确认'));
    expect(advisor.parentElement?.textContent).not.toContain('本地模型');
  });

  it('ignores an older refresh that completes after a newer failed refresh', async () => {
    let completeOldRead!: (value: unknown) => void;
    const { container } = renderPage();
    await waitFor(() => expect(container.textContent).toContain('本地模型'));
    readParentosAIConfigMock.mockImplementationOnce(() => new Promise((resolve) => { completeOldRead = resolve; }));
    fireEvent.click(screen.getByRole('button', { name: '刷新状态' }));
    readParentosAIConfigMock.mockResolvedValue({ state: 'unavailable', reasonCode: 'runtime-service-unavailable' });
    fireEvent(window, new Event('focus'));
    await waitFor(() => expect(container.textContent).toContain('配置未读取，待确认'));
    await act(async () => { completeOldRead({ state: 'ready', snapshot: DECLARED_SNAPSHOT }); });
    expect(container.textContent).toContain('配置未读取，待确认');
  });
});
