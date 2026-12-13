import { keyFromLabel, type FieldDef, type SetupProposal } from '@damdipedia/shared';
import type { TypeInput } from '@/data/repo';
import { spaceSetupText } from '@/texts/spaces';
import { fieldKindLabels } from '@/texts/types';
import { draftProblems, type DraftProblems } from '@/type-editor/draft';

/**
 * The AI's proposal for a new space, as the person reviews it (spec 6.2): every type, every field
 * and every existing type is kept by default, and can be renamed or left out.
 */
export interface SetupReview {
  types: TypeLine[];
  reuse: ReuseLine[];
}

export interface TypeLine {
  key: string;
  kept: boolean;
  name: string;
  icon: string | null;
  reason: string;
  fields: FieldLine[];
}

/** The field's key is the AI's: unique in its type, it names the line until the creation. */
export interface FieldLine {
  kept: boolean;
  def: FieldDef;
}

export interface ReuseLine {
  key: string;
  kept: boolean;
  typeId: string;
  name: string;
  reason: string;
}

/** `types`: the account's types, to name the old ones proposed. One gone meanwhile is left out. */
export function reviewOf(
  proposal: SetupProposal,
  types: readonly { id: string; name: string }[],
): SetupReview {
  const names = new Map(types.map((type) => [type.id, type.name]));
  return {
    types: proposal.types.map((type, index) => ({
      key: `type-${index}`,
      kept: true,
      name: type.name,
      icon: type.icon,
      reason: type.reason,
      fields: type.fields.map((def) => ({ kept: true, def })),
    })),
    reuse: proposal.reuse.flatMap((reused) => {
      const name = names.get(reused.type_id);
      if (name === undefined) return [];
      return [
        {
          key: `reuse-${reused.type_id}`,
          kept: true,
          typeId: reused.type_id,
          name,
          reason: reused.reason,
        },
      ];
    }),
  };
}

export function lineCount(review: SetupReview): number {
  return review.types.length + review.reuse.length;
}

export function keptCount(review: SetupReview): number {
  return [...review.types, ...review.reuse].filter((line) => line.kept).length;
}

export function keptFields(line: TypeLine): FieldDef[] {
  return line.fields.filter((field) => field.kept).map((field) => field.def);
}

/** Same checks as the type editor, on what is kept: a name for each, distinct choices. */
export function typeProblems(line: TypeLine): DraftProblems {
  return draftProblems({ name: line.name, icon: '', fields: keptFields(line) });
}

export function hasProblems(review: SetupReview): boolean {
  return review.types.some((line) => {
    if (!line.kept) return false;
    const problems = typeProblems(line);
    return problems.name !== undefined || problems.fields.size > 0;
  });
}

function number(value: number): string {
  return value.toLocaleString('fr-FR');
}

/** « Nombre · bpm · de 40 à 240 »: what a field holds, as its kind cannot change later. */
export function fieldSummary(def: FieldDef): string {
  const parts: string[] = [fieldKindLabels[def.kind]];
  if (def.unit) parts.push(def.unit);
  if (def.min !== undefined && def.max !== undefined) {
    parts.push(spaceSetupText.between(number(def.min), number(def.max)));
  } else if (def.min !== undefined) {
    parts.push(spaceSetupText.atLeast(number(def.min)));
  } else if (def.max !== undefined) {
    parts.push(spaceSetupText.atMost(number(def.max)));
  }
  return parts.join(' · ');
}

/** The field as created: names trimmed, keys and choice values made from the final names. */
function finalField(def: FieldDef, key: string): FieldDef {
  const field: FieldDef = { ...def, key, label: def.label.trim() };
  if (def.options) {
    const values: string[] = [];
    field.options = def.options.map((option) => {
      const value = keyFromLabel(option.label, values, 'choix');
      values.push(value);
      return { value, label: option.label.trim() };
    });
  }
  return field;
}

/** What the validation creates: the kept types with their kept fields, and the kept old types. */
export function creationOf(review: SetupReview): { types: TypeInput[]; typeIds: string[] } {
  return {
    types: review.types
      .filter((line) => line.kept)
      .map((line) => {
        const keys: string[] = [];
        const fields = keptFields(line).map((def) => {
          const key = keyFromLabel(def.label, keys);
          keys.push(key);
          return finalField(def, key);
        });
        return { name: line.name.trim(), icon: line.icon, fields };
      }),
    typeIds: review.reuse.filter((line) => line.kept).map((line) => line.typeId),
  };
}
