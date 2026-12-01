export class SilentVoiceRecordingError extends Error {
  constructor() {
    super('The recording contains no audible signal.');
    this.name = 'SilentVoiceRecordingError';
  }
}

// @nimi-authority: rule.parentos.jour.r007
export async function assertRecordedAudioHasSignal(bytes: ArrayBuffer): Promise<void> {
  const context = new AudioContext();
  try {
    // Decoding may detach its input; preserve the original bytes for Runtime.
    const decoded = await context.decodeAudioData(bytes.slice(0));
    for (let channel = 0; channel < decoded.numberOfChannels; channel++) {
      // Reject digital silence, including Opus denormals, without treating
      // quiet audio as silence or attempting to classify speech.
      if (decoded.getChannelData(channel).some(sample => Math.abs(sample) > 0.000001)) return;
    }
    throw new SilentVoiceRecordingError();
  } finally {
    await context.close();
  }
}
