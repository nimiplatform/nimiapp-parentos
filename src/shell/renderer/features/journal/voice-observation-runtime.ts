import { runRuntimeSpeechTranscribe } from '@nimiplatform/kit/features/generation/runtime';
import { createNimiLocalAppRuntimeScenarioJobClient } from '@nimiplatform/sdk/app';
import { ulid } from '../../bridge/ulid.js';
import { getParentOSNimiClient } from '../../infra/parentos-nimi-client.js';
import {
  hasParentosAIConfigCapability,
  PARENTOS_AUDIO_TRANSCRIBE_CAPABILITY_CONTRACT,
  PARENTOS_SPEECH_SLOT_ID,
  requireParentosAIConfigCapability,
} from '../settings/parentos-ai-config.js';
import { isParentosAISurfaceExecutable } from '../settings/parentos-ai-surface-policy.js';
import { prepareRecordedAudioForUpload } from './voice-observation-audio.js';

const PARENTOS_APP_ID = 'nimi.parentos';
const MAX_TRANSCRIPTION_AUDIO_BYTES = 32 * 1024 * 1024;

export interface VoiceObservationTranscription {
  transcript: string;
  artifacts: Array<{ artifactId?: string; mimeType?: string; displayName?: string }>;
  trace: {
    traceId?: string;
    modelResolved?: string;
    routeDecision?: string;
  };
}

export async function hasVoiceTranscriptionRuntime(): Promise<boolean> {
  return isParentosAISurfaceExecutable('parentos.journal.voice-observation')
    && hasParentosAIConfigCapability(PARENTOS_AUDIO_TRANSCRIBE_CAPABILITY_CONTRACT);
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new DOMException('The operation was aborted.', 'AbortError');
  }
}

// @nimi-authority: rule.parentos.jour.r006
// @nimi-authority: rule.parentos.jour.r007
// @nimi-authority: rule.parentos.jour.r008
export async function transcribeVoiceObservation(input: {
  audioBlob: Blob;
  signal?: AbortSignal;
  mimeType: string;
}): Promise<VoiceObservationTranscription> {
  throwIfAborted(input.signal);
  const mimeType = input.mimeType.trim();
  if (!mimeType) {
    throw new Error('voice observation transcription requires a mimeType');
  }
  if (input.audioBlob.size === 0) {
    throw new Error('voice observation transcription requires audio bytes');
  }
  if (input.audioBlob.size > MAX_TRANSCRIPTION_AUDIO_BYTES) {
    throw new Error('voice observation transcription exceeds the Nimi App Access audio bound');
  }
  if (!isParentosAISurfaceExecutable('parentos.journal.voice-observation')) {
    throw Object.assign(
      new Error('ParentOS voice transcription has no admitted Nimi App Access operation.'),
      { reasonCode: 'parentos-ai-surface-not-admitted' },
    );
  }
  await requireParentosAIConfigCapability(PARENTOS_AUDIO_TRANSCRIBE_CAPABILITY_CONTRACT);
  throwIfAborted(input.signal);

  const audioBytes = await input.audioBlob.arrayBuffer();
  throwIfAborted(input.signal);
  const prepared = await prepareRecordedAudioForUpload(audioBytes, mimeType);
  throwIfAborted(input.signal);
  const client = getParentOSNimiClient();
  const source = await client.ai.artifacts.uploadStream({
    body: prepared.bytes,
    mimeType: prepared.mimeType,
    signal: input.signal,
  });
  throwIfAborted(input.signal);
  const uploaded = prepared.mimeType === 'audio/flac'
    ? await client.ai.artifacts.upload({
        source: { kind: 'artifact', artifactId: source.artifactId },
        mimeType: 'audio/wav',
        audioPreparation: { profile: 'canonical-pcm-v1' },
      })
    : source;
  throwIfAborted(input.signal);
  const result = await runRuntimeSpeechTranscribe({
    runtime: {
      ai: createNimiLocalAppRuntimeScenarioJobClient(client.ai, { slotId: PARENTOS_SPEECH_SLOT_ID }),
    },
    appId: PARENTOS_APP_ID,
    inputs: [{ role: 'source', mediaKind: 'audio', ref: { artifactId: uploaded.artifactId } }],
    mimeType: uploaded.mimeType,
    scenarioId: `parentos-journal-voice-${ulid()}`,
    surfaceId: 'parentos.journal.voice-observation',
    ...(input.signal ? { signal: input.signal } : {}),
  });
  throwIfAborted(input.signal);
  if (!result.ok) {
    throw Object.assign(new Error(result.message), {
      reasonCode: result.error.reasonCode || result.error.code,
      cause: result.error,
    });
  }

  const transcript = result.output.text.trim();
  if (!transcript) {
    throw Object.assign(new Error('Nimi speech transcription returned no stable transcript text.'), {
      reasonCode: 'parentos-ai-transcript-invalid',
    });
  }
  return {
    transcript,
    artifacts: [],
    trace: result.trace ?? {},
  };
}
