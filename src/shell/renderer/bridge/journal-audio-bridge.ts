import { invoke } from './shell-command.js';

export interface SavedJournalVoiceAudio {
  path: string;
}

export function saveJournalVoiceAudio(params: {
  childId: string;
  entryId: string;
  mimeType: string;
  audioBase64: string;
}) {
  return invoke<SavedJournalVoiceAudio>('save_journal_voice_audio', params);
}

export function deleteJournalVoiceAudio(path: string) {
  return invoke<void>('delete_journal_voice_audio', { path });
}

export function readJournalVoiceAudio(childId: string, entryId: string) {
  return invoke<{ audioBase64: string; mimeType: string }>('read_journal_voice_audio', { childId, entryId });
}
