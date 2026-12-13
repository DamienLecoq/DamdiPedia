import { isTypeIconName, type TypeIconName } from '@damdipedia/shared';
import {
  BookOpen,
  Brain,
  Code,
  Cpu,
  Dumbbell,
  FileText,
  Film,
  Flag,
  FlaskConical,
  Gamepad2,
  GraduationCap,
  Guitar,
  Heart,
  Image,
  Languages,
  Lightbulb,
  Link,
  ListChecks,
  Music,
  NotebookPen,
  Palette,
  Puzzle,
  Shapes,
  Sprout,
  Star,
  Trophy,
  Tv,
  Wrench,
  type LucideIcon,
} from 'lucide-react';

/**
 * Icons a type can take, by lucide name (`entry_types.icon`, the shared `TYPE_ICON_NAMES`). The
 * system types use some of them.
 */
export const TYPE_ICONS: Record<TypeIconName, LucideIcon> = {
  shapes: Shapes,
  'notebook-pen': NotebookPen,
  'book-open': BookOpen,
  'file-text': FileText,
  lightbulb: Lightbulb,
  brain: Brain,
  'graduation-cap': GraduationCap,
  languages: Languages,
  music: Music,
  guitar: Guitar,
  'gamepad-2': Gamepad2,
  film: Film,
  tv: Tv,
  code: Code,
  cpu: Cpu,
  wrench: Wrench,
  'flask-conical': FlaskConical,
  puzzle: Puzzle,
  palette: Palette,
  image: Image,
  link: Link,
  'list-checks': ListChecks,
  trophy: Trophy,
  star: Star,
  heart: Heart,
  dumbbell: Dumbbell,
  sprout: Sprout,
  flag: Flag,
};

export const DEFAULT_TYPE_ICON = 'shapes';

export function typeIcon(name: string | null): LucideIcon {
  return name !== null && isTypeIconName(name) ? TYPE_ICONS[name] : Shapes;
}
