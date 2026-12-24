import {
  automationFields,
  type Automation,
  type AutomationField,
  type AutomationValue,
  type EntryType,
} from '@damdipedia/shared';
import { automationsText } from '@/texts/automations';

export type RuleShape = Pick<
  Automation,
  'trigger' | 'when_field' | 'when_value' | 'field' | 'value' | 'only_from'
>;

export function choiceLabel(
  field: AutomationField | undefined,
  value: AutomationValue | null,
): string {
  if (value === null) return automationsText.empty;
  return field?.choices.find((choice) => choice.value === value)?.label ?? String(value);
}

/**
 * A rule in words: « Morceau · quand j’y travaille » and « « Statut » passe à « En cours », s’il
 * vaut « À apprendre » ».
 */
export function describeRule(
  rule: RuleShape,
  typeName: string,
  type: Pick<EntryType, 'system_kind' | 'fields'> | undefined,
): { title: string; effect: string } {
  const fields = type ? automationFields(type) : [];
  const fieldOf = (key: string | null) => fields.find((field) => field.key === key);
  const watched = fieldOf(rule.when_field);
  const title =
    rule.trigger === 'worked_on'
      ? automationsText.titleWorkedOn(typeName)
      : automationsText.titleFieldSet(
          typeName,
          watched?.label ?? rule.when_field ?? '?',
          choiceLabel(watched, rule.when_value),
        );
  const changed = fieldOf(rule.field);
  const label = changed?.label ?? rule.field;
  const value = choiceLabel(changed, rule.value);
  const effect = rule.only_from
    ? automationsText.effectFrom(
        label,
        value,
        automationsText.either(rule.only_from.map((one) => choiceLabel(changed, one))),
      )
    : automationsText.effect(label, value);
  return { title, effect };
}
