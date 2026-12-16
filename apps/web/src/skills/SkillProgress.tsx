import { skillsText } from '@/texts/skills';

/** The things checked out of all: a plain bar, a fact and never a goal (P2). */
export function SkillProgress({ done, total }: { done: number; total: number }) {
  if (total === 0) return null;
  return (
    <div
      role="img"
      aria-label={skillsText.progressLabel(done, total)}
      className="h-2 w-full overflow-hidden rounded-full bg-border"
    >
      <div
        className="h-full rounded-full bg-primary"
        style={{ width: `${(done * 100) / total}%` }}
      />
    </div>
  );
}
