export class SilentVoiceRecordingError extends Error {
  constructor() {
    super('The recording contains no audible signal.');
    this.name = 'SilentVoiceRecordingError';
  }
}

export type ParentosDirectAudioUploadMime = 'audio/wav' | 'audio/mpeg' | 'audio/flac';

const DIRECT_AUDIO_UPLOAD_MIMES = new Set<ParentosDirectAudioUploadMime>([
  'audio/wav',
  'audio/mpeg',
  'audio/flac',
]);

export function isDirectAudioUploadMime(mimeType: string): mimeType is ParentosDirectAudioUploadMime {
  return DIRECT_AUDIO_UPLOAD_MIMES.has(mimeType.toLowerCase() as ParentosDirectAudioUploadMime);
}

function encodeAudioBufferToWav(decoded: AudioBuffer): Uint8Array {
  const numChannels = Math.max(1, decoded.numberOfChannels);
  const channels: Float32Array[] = [];
  for (let channel = 0; channel < numChannels; channel++) {
    channels.push(decoded.getChannelData(channel));
  }
  const sampleCount = channels[0]?.length ?? 0;
  const sampleRate = typeof decoded.sampleRate === 'number' && decoded.sampleRate > 0
    ? Math.round(decoded.sampleRate)
    : 16_000;
  const bitsPerSample = 16;
  const blockAlign = numChannels * (bitsPerSample / 8);
  const byteRate = sampleRate * blockAlign;
  const dataSize = sampleCount * blockAlign;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  const writeAscii = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i++) {
      view.setUint8(offset + i, text.charCodeAt(i));
    }
  };

  writeAscii(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeAscii(8, 'WAVE');
  writeAscii(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitsPerSample, true);
  writeAscii(36, 'data');
  view.setUint32(40, dataSize, true);

  let offset = 44;
  for (let i = 0; i < sampleCount; i++) {
    for (let channel = 0; channel < numChannels; channel++) {
      const sample = Math.max(-1, Math.min(1, channels[channel]?.[i] ?? 0));
      view.setInt16(offset, sample < 0 ? Math.round(sample * 0x8000) : Math.round(sample * 0x7fff), true);
      offset += 2;
    }
  }
  return new Uint8Array(buffer);
}

// @nimi-authority: rule.parentos.jour.r007
export async function prepareRecordedAudioForUpload(
  bytes: ArrayBuffer,
  mimeType: string,
): Promise<{ readonly bytes: Uint8Array; readonly mimeType: ParentosDirectAudioUploadMime }> {
  const context = new AudioContext();
  try {
    // Decoding may detach its input; preserve the original bytes for Runtime.
    const decoded = await context.decodeAudioData(bytes.slice(0));
    let hasSignal = false;
    for (let channel = 0; channel < decoded.numberOfChannels; channel++) {
      // Reject digital silence, including Opus denormals, without treating
      // quiet audio as silence or attempting to classify speech.
      if (decoded.getChannelData(channel).some(sample => Math.abs(sample) > 0.000001)) {
        hasSignal = true;
        break;
      }
    }
    if (!hasSignal) {
      throw new SilentVoiceRecordingError();
    }
    const normalizedMime = mimeType.split(';')[0]?.trim().toLowerCase() ?? '';
    if (isDirectAudioUploadMime(normalizedMime)) {
      return { bytes: new Uint8Array(bytes), mimeType: normalizedMime };
    }
    return { bytes: encodeAudioBufferToWav(decoded), mimeType: 'audio/wav' };
  } finally {
    await context.close();
  }
}

// @nimi-authority: rule.parentos.jour.r007
export async function assertRecordedAudioHasSignal(bytes: ArrayBuffer): Promise<void> {
  await prepareRecordedAudioForUpload(bytes, 'audio/wav');
}
