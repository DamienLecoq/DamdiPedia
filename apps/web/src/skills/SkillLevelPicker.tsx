import {
  LEVEL_NAMES,
  SKILL_LEVELS,
  suggestSkillLevel,
  type SkillLevel,
  type SkillProgress,
} from '@damdipedia/shared';
import { Button } from '@/components/ui/button';
import { formatCalendarDay } from '@/lib/dates';
import { cn } from '@/lib/utils';
import { skillsText } from '@/texts/skills';

/**
 * The level of a skill (spec 8.7): the user chooses among the 5; the app's suggestion, from the
 * things checked (its parts' with its own, for a skill with parts), shows beside it when it
 * differs. The level never changes by itself.
 */
export function SkillLevelPicker({
  skillId,
  level,
  setOn,
  progress,
  withParts = false,
  disabled = false,
  onChoose,
}: {
  skillId: string;
  level: SkillLevel;
  /** The day it was chosen, YYYY-MM-DD. */
  setOn: string | null;
  progress: SkillProgress;
  /** The progress counts the parts of the skill with it. */
  withParts?: boolean;
  disabled?: boolean;
  onChoose: (level: SkillLevel) => void;
}) {
  const suggested = suggestSkillLevel(progress);
  // Everything checked but no evidence: the rule stops at "À l'aise", and says why.
  const needsEvidence =
    progress.total > 0 && progress.done >= progress.total && progress.evidence === 0;

  return (
    <div className="flex flex-col gap-4">
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 text-muted-foreground">{skillsText.levelIntro}</legend>
        <div className="flex flex-wrap gap-2">
          {SKILL_LEVELS.map((option) => {
            const chosen = option === level;
            return (
              <label
                key={option}
                className={cn(
                  'flex min-h-11 cursor-pointer items-center rounded-full border-2 px-4 font-bold has-focus-visible:outline-3 has-focus-visible:outline-offset-2 has-focus-visible:outline-ring',
                  chosen ? 'border-primary bg-accent' : 'border-border-strong hover:bg-secondary',
                  disabled && 'cursor-default opacity-60',
                )}
              >
                <input
                  type="radio"
                  name={`skill-level-${skillId}`}
                  value={option}
                  checked={chosen}
                  disabled={disabled}
                  onChange={() => onChoose(option)}
                  className="sr-only"
                />
                {LEVEL_NAMES[option]}
              </label>
            );
          })}
        </div>
      </fieldset>
      {setOn && (
        <p className="text-[15px] text-muted-foreground">
          {skillsText.levelSetOn(formatCalendarDay(setOn))}
        </p>
      )}
      {suggested === null ? (
        <p className="text-[15px] text-muted-foreground">{skillsText.noSuggestion}</p>
      ) : (
        suggested !== level && (
          <div className="flex flex-col items-start gap-3 rounded-xl border-2 border-border p-4">
            <p>
              {(withParts ? skillsText.suggestionWithParts : skillsText.suggestion)(
                LEVEL_NAMES[suggested],
                Math.min(progress.done, progress.total),
                progress.total,
              )}
            </p>
            {needsEvidence && (
              <p className="text-[15px] text-muted-foreground">{skillsText.suggestionNoEvidence}</p>
            )}
            <Button
              variant="outline"
              size="sm"
              disabled={disabled}
              onClick={() => onChoose(suggested)}
            >
              {skillsText.takeSuggestion(LEVEL_NAMES[suggested])}
            </Button>
          </div>
        )
      )}
    </div>
  );
}
