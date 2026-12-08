import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const {
  createScenarioClientMock,
  uploadArtifactMock,
  getParentOSNimiClientMock,
  hasCapabilityMock,
  requireCapabilityMock,
  runRuntimeSpeechTranscribeMock,
} = vi.hoisted(() => {
  const uploadArtifactMock = vi.fn();
  return {
    createScenarioClientMock: vi.fn(() => ({ scenario: 'adapter' })),
    uploadArtifactMock,
    getParentOSNimiClientMock: vi.fn(() => ({
      ai: { scenarioJobs: {}, artifacts: { upload: uploadArtifactMock } },
    })),
    hasCapabilityMock: vi.fn(),
    requireCapabilityMock: vi.fn(),
    runRuntimeSpeechTranscribeMock: vi.fn(),
  };
});

vi.mock('@nimiplatform/sdk/app', () => ({
  createNimiLocalAppRuntimeScenarioJobClient: createScenarioClientMock,
}));

vi.mock('@nimiplatform/kit/features/generation/runtime', () => ({
  runRuntimeSpeechTranscribe: runRuntimeSpeechTranscribeMock,
}));

vi.mock('../../infra/parentos-nimi-client.js', () => ({
  getParentOSNimiClient: getParentOSNimiClientMock,
}));

vi.mock('../settings/parentos-ai-config.js', () => ({
  hasParentosAIConfigCapability: hasCapabilityMock,
  PARENTOS_AUDIO_TRANSCRIBE_CAPABILITY_CONTRACT: 'audio.transcribe',
  PARENTOS_SPEECH_SLOT_ID: 'speech',
  requireParentosAIConfigCapability: requireCapabilityMock,
}));

import { hasVoiceTranscriptionRuntime, transcribeVoiceObservation } from './voice-observation-runtime.js';
import { SilentVoiceRecordingError } from './voice-observation-audio.js';

const decodeAudioDataMock = vi.fn();
const closeAudioContextMock = vi.fn();

describe('voice observation runtime (Nimi App Access Scenario Job STT)', () => {
  beforeEach(() => {
    decodeAudioDataMock.mockReset().mockResolvedValue({
      numberOfChannels: 1,
      sampleRate: 16000,
      getChannelData: () => new Float32Array([0, 0.2, -0.1]),
    });
    closeAudioContextMock.mockReset().mockResolvedValue(undefined);
    vi.stubGlobal('AudioContext', class {
      decodeAudioData = decodeAudioDataMock;
      close = closeAudioContextMock;
    });
    createScenarioClientMock.mockClear();
    uploadArtifactMock.mockReset().mockResolvedValue({
      artifactId: 'art-audio-1',
      mimeType: 'audio/wav',
      sizeBytes: 50,
    });
    getParentOSNimiClientMock.mockClear();
    hasCapabilityMock.mockReset().mockResolvedValue(true);
    requireCapabilityMock.mockReset().mockResolvedValue(undefined);
    runRuntimeSpeechTranscribeMock.mockReset().mockResolvedValue({
      ok: true,
      output: { text: '孩子今天专注地搭积木。' },
      trace: { traceId: 'trace-stt-1', modelResolved: 'local-stt' },
    });
  });

  afterEach(() => vi.unstubAllGlobals());

  it('reports availability only when audio.transcribe is configured', async () => {
    await expect(hasVoiceTranscriptionRuntime()).resolves.toBe(true);
    hasCapabilityMock.mockResolvedValue(false);
    await expect(hasVoiceTranscriptionRuntime()).resolves.toBe(false);
  });

  it('transcribes through the protected Local App Scenario Job adapter with speech slot', async () => {
    await expect(transcribeVoiceObservation({
      audioBlob: new Blob(['audio-bytes'], { type: 'audio/webm' }),
      mimeType: 'audio/webm',
    })).resolves.toMatchObject({
      transcript: '孩子今天专注地搭积木。',
      artifacts: [],
      trace: { traceId: 'trace-stt-1' },
    });

    expect(uploadArtifactMock).toHaveBeenCalledWith(expect.objectContaining({
      mimeType: 'audio/wav',
      bytes: expect.any(Uint8Array),
    }));
    const uploadedBytes = uploadArtifactMock.mock.calls[0]?.[0]?.bytes as Uint8Array;
    expect(new TextDecoder().decode(uploadedBytes.subarray(0, 4))).toBe('RIFF');
    expect(createScenarioClientMock).toHaveBeenCalledWith(
      expect.objectContaining({ scenarioJobs: {}, artifacts: { upload: uploadArtifactMock } }),
      { slotId: 'speech' },
    );
    expect(closeAudioContextMock).toHaveBeenCalledTimes(1);
    expect(runRuntimeSpeechTranscribeMock).toHaveBeenCalledWith(expect.objectContaining({
      appId: 'nimi.parentos',
      surfaceId: 'parentos.journal.voice-observation',
      mimeType: 'audio/wav',
      inputs: [{ role: 'source', mediaKind: 'audio', ref: { artifactId: 'art-audio-1' } }],
    }));
  });

  it('rejects digital silence before submitting a transcription job', async () => {
    decodeAudioDataMock.mockResolvedValue({
      numberOfChannels: 1,
      sampleRate: 16000,
      getChannelData: () => new Float32Array([0, 2.0345869e-34, -2.0345869e-34]),
    });
    await expect(transcribeVoiceObservation({
      audioBlob: new Blob(['silent-recording'], { type: 'audio/webm' }),
      mimeType: 'audio/webm',
    })).rejects.toBeInstanceOf(SilentVoiceRecordingError);
    expect(uploadArtifactMock).not.toHaveBeenCalled();
    expect(runRuntimeSpeechTranscribeMock).not.toHaveBeenCalled();
    expect(closeAudioContextMock).toHaveBeenCalledTimes(1);
  });

  it('accepts quiet signal in either channel and preserves direct WAV bytes when decoding detaches input', async () => {
    decodeAudioDataMock.mockImplementation(async (bytes: ArrayBuffer) => {
      structuredClone(bytes, { transfer: [bytes] });
      return {
        numberOfChannels: 2,
        sampleRate: 16000,
        getChannelData: (channel: number) => new Float32Array(channel === 0 ? [0, 0] : [0, 0.00001]),
      };
    });
    await transcribeVoiceObservation({
      audioBlob: new Blob(['quiet-recording'], { type: 'audio/wav' }),
      mimeType: 'audio/wav',
    });
    expect(uploadArtifactMock.mock.calls[0]?.[0]).toEqual({
      mimeType: 'audio/wav',
      bytes: new TextEncoder().encode('quiet-recording'),
    });
  });

  it('does not dispatch undecodable audio and still releases the decoder', async () => {
    decodeAudioDataMock.mockRejectedValue(new Error('decode failed'));
    await expect(transcribeVoiceObservation({
      audioBlob: new Blob(['broken-audio'], { type: 'audio/webm' }),
      mimeType: 'audio/webm',
    })).rejects.toThrow('decode failed');
    expect(uploadArtifactMock).not.toHaveBeenCalled();
    expect(runRuntimeSpeechTranscribeMock).not.toHaveBeenCalled();
    expect(closeAudioContextMock).toHaveBeenCalledTimes(1);
  });

  it('fails closed when the owner intent is missing or Runtime returns no transcript', async () => {
    requireCapabilityMock.mockRejectedValueOnce(Object.assign(new Error('missing'), {
      reasonCode: 'parentos-ai-capability-not-configured',
    }));
    await expect(transcribeVoiceObservation({
      audioBlob: new Blob(['audio-bytes'], { type: 'audio/webm' }),
      mimeType: 'audio/webm',
    })).rejects.toMatchObject({ reasonCode: 'parentos-ai-capability-not-configured' });

    runRuntimeSpeechTranscribeMock.mockResolvedValue({
      ok: true,
      output: { text: '   ' },
    });
    await expect(transcribeVoiceObservation({
      audioBlob: new Blob(['audio-bytes'], { type: 'audio/webm' }),
      mimeType: 'audio/webm',
    })).rejects.toMatchObject({ reasonCode: 'parentos-ai-transcript-invalid' });
  });

  it('preserves a typed AIConfig access failure before Scenario Job dispatch', async () => {
    requireCapabilityMock.mockRejectedValue(Object.assign(new Error('denied'), {
      reasonCode: 'local-app-access-denied',
    }));

    await expect(transcribeVoiceObservation({
      audioBlob: new Blob(['audio-bytes'], { type: 'audio/webm' }),
      mimeType: 'audio/webm',
    })).rejects.toMatchObject({ reasonCode: 'local-app-access-denied' });
    expect(uploadArtifactMock).not.toHaveBeenCalled();
    expect(runRuntimeSpeechTranscribeMock).not.toHaveBeenCalled();
  });

  it('validates input before dispatch', async () => {
    await expect(transcribeVoiceObservation({
      audioBlob: new Blob(['audio-bytes'], { type: 'audio/webm' }),
      mimeType: '  ',
    })).rejects.toThrow(/mimeType/);
    await expect(transcribeVoiceObservation({
      audioBlob: new Blob([], { type: 'audio/webm' }),
      mimeType: 'audio/webm',
    })).rejects.toThrow(/audio bytes/);
    expect(uploadArtifactMock).not.toHaveBeenCalled();
    expect(runRuntimeSpeechTranscribeMock).not.toHaveBeenCalled();
  });
});
