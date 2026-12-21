import { ACCEPTED_RECORDING_EXTENSIONS } from '@damdipedia/shared';
import { useRef, type ReactNode } from 'react';
import type { Transcript } from '@/data/repo';
import { transcriptsText } from '@/texts/transcripts';
import { useTranscription } from './transcription';

export interface RecordingPicker {
  /** Opens the picker for a new recording. */
  pick: () => void;
  /** Opens the picker for the recording of a transcript that stopped. */
  pickAgain: (transcript: Transcript) => void;
  /** The hidden file input the picker opens. */
  input: ReactNode;
}

/** Picking a recording to transcribe, or the same one again to go on. */
export function useRecordingPicker(entryId: string): RecordingPicker {
  const transcription = useTranscription();
  const input = useRef<HTMLInputElement>(null);
  const again = useRef<Transcript | null>(null);

  function open(transcript: Transcript | null) {
    again.current = transcript;
    input.current?.click();
  }

  return {
    pick: () => open(null),
    pickAgain: (transcript) => open(transcript),
    input: (
      <input
        ref={input}
        type="file"
        hidden
        accept={ACCEPTED_RECORDING_EXTENSIONS.join(',')}
        aria-label={transcriptsText.add}
        onChange={(event) => {
          const file = event.target.files?.[0];
          // The same file can be chosen again later.
          event.target.value = '';
          if (!file) return;
          const transcript = again.current;
          again.current = null;
          if (transcript) void transcription.resume(transcript, file);
          else void transcription.start(entryId, [file]);
        }}
      />
    ),
  };
}
