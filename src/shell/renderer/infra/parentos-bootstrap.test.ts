import { beforeEach, describe, expect, it, vi } from 'vitest';

const dbInitMock = vi.fn();
const getAppSettingMock = vi.fn();
const getChildMock = vi.fn();
const getFamilyMock = vi.fn();
const getChildrenMock = vi.fn();
const loadAndApplyPersistedAppLanguageMock = vi.fn();

vi.mock('../bridge/sqlite-bridge.js', () => ({
  dbInit: dbInitMock,
  getAppSetting: getAppSettingMock,
  getChild: getChildMock,
  getFamily: getFamilyMock,
  getChildren: getChildrenMock,
}));

vi.mock('../bridge/mappers.js', () => ({ mapChildRow: vi.fn((row) => row) }));
vi.mock('./parentos-nimi-client.js', () => ({
  createParentOSNimiClient: vi.fn(() => null),
  isParentOSWebMode: vi.fn(() => false),
  setParentOSNimiClient: vi.fn(),
}));
vi.mock('../i18n/app-language.js', () => ({
  loadAndApplyPersistedAppLanguage: loadAndApplyPersistedAppLanguageMock,
}));

let useAppStore: typeof import('../app-shell/app-store.js').useAppStore;
let runParentOSBootstrap: typeof import('./parentos-bootstrap.js').runParentOSBootstrap;

describe('ParentOS app-owned data bootstrap', () => {
  beforeEach(async () => {
    vi.resetModules();
    dbInitMock.mockReset().mockResolvedValue(undefined);
    getAppSettingMock.mockReset().mockResolvedValue(null);
    getChildMock.mockReset().mockResolvedValue(null);
    getFamilyMock.mockReset().mockResolvedValue(null);
    getChildrenMock.mockReset().mockResolvedValue([]);
    loadAndApplyPersistedAppLanguageMock.mockReset().mockResolvedValue(undefined);

    ({ useAppStore } = await import('../app-shell/app-store.js'));
    ({ runParentOSBootstrap } = await import('./parentos-bootstrap.js'));
    useAppStore.setState({
      bootstrapReady: false,
      bootstrapError: null,
      bootstrapFailure: null,
      familyId: null,
      children: [],
      activeChildId: null,
    });
  });

  it('opens the device-local SQLite scope independent of Nimi App Access posture', async () => {
    await runParentOSBootstrap();

    expect(dbInitMock).toHaveBeenCalledTimes(1);
    expect(dbInitMock).toHaveBeenCalledWith(
      null,
      expect.arrayContaining(['PO-REM-VAC-001']),
    );
    const admittedRuleIds = dbInitMock.mock.calls[0]?.[1] as string[];
    expect(admittedRuleIds).toContain('PO-REM-VAC-052');
    expect(admittedRuleIds).toContain('PO-REM-VIS-003');
    expect(loadAndApplyPersistedAppLanguageMock).toHaveBeenCalledOnce();
    expect(useAppStore.getState()).toMatchObject({
      bootstrapReady: true,
      bootstrapError: null,
      bootstrapFailure: null,
    });
  });

  it('ignores a previous identity finishing hydration after sign-out', async () => {
    let finish!: (rows: unknown[]) => void;
    let started!: () => void;
    const reading = new Promise<void>(resolve => { started = resolve; });
    getFamilyMock.mockResolvedValue({ familyId: 'previous-family' });
    getChildrenMock.mockImplementation(() => new Promise(resolve => { finish = resolve; started(); }));
    const previous = runParentOSBootstrap();
    await reading;
    const { resetParentOSBootstrapState } = await import('./parentos-bootstrap.js');
    resetParentOSBootstrapState();
    finish([]);
    await previous;
    expect(useAppStore.getState().familyId).toBeNull();
    expect(useAppStore.getState().bootstrapReady).toBe(false);
  });

  it('hydrates family and child state from the app-owned database', async () => {
    getAppSettingMock.mockImplementation(async (key: string) => (
      key === 'activeChildId' ? 'child-2' : null
    ));
    getChildMock.mockResolvedValue({ childId: 'child-2', familyId: 'family-1' });
    getChildrenMock.mockResolvedValue([
      { childId: 'child-1', familyId: 'family-1' },
      { childId: 'child-2', familyId: 'family-1' },
    ]);

    await runParentOSBootstrap();

    expect(getChildrenMock).toHaveBeenCalledTimes(1);
    expect(getChildrenMock).toHaveBeenCalledWith('family-1');
    expect(useAppStore.getState()).toMatchObject({
      familyId: 'family-1',
      activeChildId: 'child-2',
      children: [
        { childId: 'child-1', familyId: 'family-1' },
        { childId: 'child-2', familyId: 'family-1' },
      ],
    });
  });

  it('locks only when the app-owned data host itself fails', async () => {
    dbInitMock.mockRejectedValue(Object.assign(new Error('sidecar missing'), {
      reasonCode: 'parentos-electron-sidecar-binary-unavailable',
      actionHint: 'build_parentos_host_sidecar_before_launching_electron',
    }));

    await runParentOSBootstrap({ force: true });

    expect(useAppStore.getState()).toMatchObject({
      bootstrapReady: false,
      bootstrapError: 'sidecar missing',
      bootstrapFailure: {
        state: 'app-data-unavailable',
        reasonCode: 'parentos-electron-sidecar-binary-unavailable',
      },
    });
  });
});
