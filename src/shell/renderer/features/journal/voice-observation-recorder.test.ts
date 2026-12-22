// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { startVoiceRecording } from './voice-observation-recorder.js';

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
  static throwOnStart = false;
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
    if (FakeMediaRecorder.throwOnStart) {
      throw new Error('recorder start failed');
    }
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

describe('startVoiceRecording', () => {
  const getUserMediaMock = vi.fn<() => Promise<MediaStream>>();
  const audioCtxCloseMock = vi.fn<() => Promise<void>>();
  const audioCtxConstructSpy = vi.fn();
  const createObjectURLMock = vi.fn(() => 'blob:voice-preview');

  beforeEach(() => {
    FakeMediaRecorder.instances = [];
    FakeMediaRecorder.throwOnStart = false;
    FakeMediaRecorder.isTypeSupported.mockReset().mockReturnValue(true);
    getUserMediaMock.mockReset();
    audioCtxCloseMock.mockReset().mockResolvedValue(undefined);
    audioCtxConstructSpy.mockReset();
    createObjectURLMock.mockReset().mockReturnValue('blob:voice-preview');

    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: { getUserMedia: getUserMediaMock },
    });
    vi.stubGlobal('MediaRecorder', FakeMediaRecorder);
    vi.stubGlobal('AudioContext', class {
      constructor() {
        audioCtxConstructSpy();
      }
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
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('rejects immediately without calling getUserMedia when signal is already aborted', async () => {
    const controller = new AbortController();
    controller.abort();

    await expect(startVoiceRecording({ signal: controller.signal })).rejects.toMatchObject({
      name: 'AbortError',
    });
    expect(getUserMediaMock).not.toHaveBeenCalled();
    expect(FakeMediaRecorder.instances).toHaveLength(0);
  });

  it('stops every track on a late-resolving MediaStream when aborted during mic permission wait', async () => {
    let resolveMic!: (stream: MediaStream) => void;
    getUserMediaMock.mockImplementationOnce(
      () => new Promise<MediaStream>((resolve) => { resolveMic = resolve; }),
    );
    const controller = new AbortController();

    const startPromise = startVoiceRecording({ signal: controller.signal });
    expect(getUserMediaMock).toHaveBeenCalledTimes(1);

    controller.abort();
    await expect(startPromise).rejects.toMatchObject({ name: 'AbortError' });

    const { stream, tracks } = createFakeStream(3);
    resolveMic(stream);
    await Promise.resolve();
    await Promise.resolve();

    for (const track of tracks) {
      expect(track.stop).toHaveBeenCalledTimes(1);
    }
    expect(FakeMediaRecorder.instances).toHaveLength(0);
    expect(audioCtxConstructSpy).not.toHaveBeenCalled();
  });

  it('stops recorder, tracks, analyser, and pending stop() synchronously when signal aborts during active recording', async () => {
    const { stream, tracks } = createFakeStream(2);
    getUserMediaMock.mockResolvedValueOnce(stream);
    const controller = new AbortController();

    const session = await startVoiceRecording({ signal: controller.signal });
    const recorder = FakeMediaRecorder.instances[0]!;
    recorder.autoEmitStop = false;
    recorder.emitData(new Uint8Array([1, 2, 3, 4]));

    const pendingStop = session.stop();
    expect(recorder.stopSpy).toHaveBeenCalledTimes(1);

    controller.abort();

    for (const track of tracks) {
      expect(track.stop).toHaveBeenCalledTimes(1);
    }
    expect(audioCtxCloseMock).toHaveBeenCalledTimes(1);
    await expect(pendingStop).rejects.toMatchObject({ name: 'AbortError' });

    // Even if the native MediaRecorder fires stop afterward, nothing is produced.
    recorder.emitStop();
    expect(createObjectURLMock).not.toHaveBeenCalled();
  });

  it('stops all microphone tracks and closes AudioContext when MediaRecorder.start throws', async () => {
    const { stream, tracks } = createFakeStream(2);
    getUserMediaMock.mockResolvedValueOnce(stream);
    FakeMediaRecorder.throwOnStart = true;

    await expect(startVoiceRecording()).rejects.toThrow('recorder start failed');
    for (const track of tracks) {
      expect(track.stop).toHaveBeenCalledTimes(1);
    }
    expect(audioCtxCloseMock).toHaveBeenCalledTimes(1);
  });
});
