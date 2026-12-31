import { TRAINING_PHOTOS_MAX } from '@damdipedia/shared';
import { Camera, X } from 'lucide-react';
import { useRef, useState } from 'react';
import { Problem } from '@/components/common';
import { Button } from '@/components/ui/button';
import { useAddFile, useAnswerTrainingItem, useCorrectTraining } from '@/data/queries';
import type { Training, TrainingItem } from '@/data/repo';
import { PHOTO_ACCEPT, shrinkPhoto } from '@/lib/photos';
import { cn } from '@/lib/utils';
import { describeError } from '@/texts/errors';
import { trainingText } from '@/texts/training';
import { SelfAssessButtons } from './exercises';
import { expectedLabel, waitingAnswers } from './review';

/** A photo of the paper: sent once, its file kept for another try. */
interface Photo {
  key: string;
  file: File;
  id: string | null;
}

/**
 * « Corriger mes réponses » (spec 8.10): the photos of the answers written on paper, then one call
 * to the AI for all the answers waiting. When the AI cannot (quota, overload), the person may
 * correct herself, the answer expected beside hers.
 */
export function CorrectionStep({ training }: { training: Training }) {
  const waiting = waitingAnswers(training);
  const paper = waiting.filter((item) => item.answer?.paper === true);
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [self, setSelf] = useState(false);
  /** A photo is made lighter before it goes: a HEIC one takes a second or more. */
  const [preparing, setPreparing] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const addFile = useAddFile();
  const correct = useCorrectTraining(training.id);
  const sending = preparing || addFile.isPending;
  const busy = sending || correct.isPending;
  const failure = addFile.error ?? correct.error;

  async function run() {
    const ids: string[] = [];
    for (const photo of photos) {
      let id = photo.id;
      if (id === null) {
        try {
          setPreparing(true);
          const file = await shrinkPhoto(photo.file);
          id = (await addFile.mutateAsync({ entryId: training.id, file })).id;
        } catch {
          return; // Shown below.
        } finally {
          setPreparing(false);
        }
        const sent = id;
        setPhotos((current) =>
          current.map((one) => (one.key === photo.key ? { ...one, id: sent } : one)),
        );
      }
      ids.push(id);
    }
    correct.mutate(ids);
  }

  if (self) {
    return (
      <section aria-labelledby="training-self-correct" className="flex flex-col gap-5">
        <div className="flex flex-col gap-1">
          <h1 id="training-self-correct" className="text-[22px] font-extrabold">
            {trainingText.selfCorrect}
          </h1>
          <p className="text-muted-foreground">{trainingText.selfCorrectIntro}</p>
        </div>
        <ul className="flex flex-col gap-4">
          {waiting.map((item) => (
            <SelfCorrection key={item.id} item={item} trainingId={training.id} />
          ))}
        </ul>
        <Button variant="ghost" className="self-start" onClick={() => setSelf(false)}>
          {trainingText.aiCorrect}
        </Button>
      </section>
    );
  }

  const room = TRAINING_PHOTOS_MAX - photos.length;
  const ready = paper.length === 0 || photos.length > 0;
  return (
    <section aria-labelledby="training-correct" className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 id="training-correct" className="text-[22px] font-extrabold">
          {trainingText.correctTitle}
        </h1>
        <p className="text-muted-foreground">{trainingText.correctIntro(waiting.length)}</p>
      </div>

      {paper.length > 0 && (
        <div className="flex flex-col gap-3 rounded-2xl border-2 border-border p-5">
          <h2 className="text-lg font-extrabold">{trainingText.paperTitle}</h2>
          <p>{trainingText.paperIntro(paper.map((item) => item.position))}</p>
          <input
            ref={picker}
            type="file"
            accept={PHOTO_ACCEPT}
            multiple
            aria-label={trainingText.photoInput}
            className="sr-only"
            onChange={(event) => {
              const chosen = [...(event.target.files ?? [])].slice(0, room);
              event.target.value = '';
              setPhotos((current) => [
                ...current,
                ...chosen.map((file) => ({ key: crypto.randomUUID(), file, id: null })),
              ]);
            }}
          />
          {photos.length > 0 && (
            <ul className="flex flex-col gap-2">
              {photos.map((photo) => (
                <li key={photo.key} className="flex items-center justify-between gap-3">
                  <span className="min-w-0 truncate">
                    {trainingText.photoAdded(photo.file.name)}
                  </span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    disabled={busy}
                    aria-label={trainingText.removePhoto(photo.file.name)}
                    onClick={() =>
                      setPhotos((current) => current.filter((one) => one.key !== photo.key))
                    }
                  >
                    <X aria-hidden="true" />
                  </Button>
                </li>
              ))}
            </ul>
          )}
          <div className="flex flex-wrap items-center gap-3">
            <Button
              type="button"
              variant="outline"
              disabled={room === 0 || busy}
              onClick={() => picker.current?.click()}
            >
              <Camera aria-hidden="true" />
              {trainingText.addPhoto}
            </Button>
            <span className="text-[13px] text-muted-foreground">
              {trainingText.photosMax(TRAINING_PHOTOS_MAX)}
            </span>
          </div>
          {!ready && <p className="text-muted-foreground">{trainingText.photoNeeded}</p>}
        </div>
      )}

      {failure && (
        <Problem onRetry={ready && !busy ? () => void run() : undefined}>
          {describeError(failure)}
        </Problem>
      )}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Button type="button" variant="ghost" disabled={busy} onClick={() => setSelf(true)}>
          {trainingText.selfCorrect}
        </Button>
        <Button type="button" disabled={!ready || busy} onClick={() => void run()}>
          {sending
            ? trainingText.sendingPhotos
            : correct.isPending
              ? trainingText.correcting
              : trainingText.correct}
        </Button>
      </div>
    </section>
  );
}

/** One answer corrected by the person: hers beside the one expected, then how it went. */
function SelfCorrection({ item, trainingId }: { item: TrainingItem; trainingId: string }) {
  const answer = useAnswerTrainingItem(trainingId);
  return (
    <li className="flex flex-col gap-3 rounded-2xl border-2 border-border bg-card p-5">
      <p className="text-[13px] font-extrabold text-muted-foreground uppercase">
        {trainingText.exerciseNumber(item.position)}
      </p>
      <p className="font-bold break-words whitespace-pre-line">{item.prompt.text}</p>
      <p
        className={cn(
          'break-words whitespace-pre-line text-muted-foreground',
          item.kind === 'code' && 'font-mono',
        )}
      >
        {item.answer?.paper
          ? trainingText.onPaperAnswer
          : trainingText.yourAnswer(item.answer?.text ?? '')}
      </p>
      {item.expected.answer && (
        <p className={cn('break-words whitespace-pre-line', item.kind === 'code' && 'font-mono')}>
          <span className="font-extrabold">{expectedLabel(item)} : </span>
          {item.expected.answer}
        </p>
      )}
      {item.expected.explanation && (
        <p className="text-muted-foreground">{item.expected.explanation}</p>
      )}
      {answer.isError && <Problem>{describeError(answer.error)}</Problem>}
      <SelfAssessButtons
        legend={trainingText.wasItRight}
        labels={{
          correct: trainingText.results.correct,
          partial: trainingText.almost,
          wrong: trainingText.results.wrong,
        }}
        disabled={answer.isPending}
        onChoose={(result) =>
          answer.mutate({
            itemId: item.id,
            answer: item.answer ?? { text: '' },
            result,
            fileId: item.answer_file_id,
          })
        }
      />
    </li>
  );
}
