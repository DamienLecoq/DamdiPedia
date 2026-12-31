/**
 * The fields of an entry changed on this device and not sent yet (step 13), one by one: `base` holds
 * the values they had, `patch` those they take. A field missing in both, or the same in both, is
 * not changed here; one only in `base` was emptied.
 */
export interface FieldEdit {
  base: Fields;
  patch: Fields;
}

export type Fields = Record<string, unknown>;

export function sameValue(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

export function keysOf(...all: readonly (Fields | undefined)[]): Set<string> {
  return new Set(all.flatMap((fields) => Object.keys(fields ?? {})));
}

function put(fields: Fields, key: string, value: unknown): void {
  if (value === undefined) delete fields[key];
  else fields[key] = value;
}

/** Fields with those changed here over them. The same object when none is. */
export function withFieldEdit(read: Fields, { base, patch }: FieldEdit): Fields {
  const changed = [...keysOf(base, patch)].filter((key) => !sameValue(base[key], patch[key]));
  if (changed.length === 0) return read;
  const next = { ...read };
  for (const key of changed) put(next, key, patch[key]);
  return next;
}

/**
 * An edit once the fields `keys` took their values of `next`, after what it held already (`kept`).
 * A field not changed yet starts from the value last read. One that goes back to its first value
 * starts from the value kept until now, which may have been sent: going back must be sent too.
 */
export function editFields(
  kept: FieldEdit | null,
  read: Fields,
  next: Fields,
  keys: Iterable<string>,
): FieldEdit {
  const base = { ...kept?.base };
  const patch = { ...kept?.patch };
  for (const key of keys) {
    if (sameValue(base[key], patch[key])) put(base, key, read[key]);
    else if (sameValue(base[key], next[key])) put(base, key, patch[key]);
    put(patch, key, next[key]);
  }
  return { base, patch };
}

/**
 * What is left to send of an edit once `sent` went through, the entry now holding `stored`: the
 * fields changed since then, and only those. Null when there are none.
 */
export function fieldsLeft(
  current: FieldEdit,
  sent: FieldEdit | null,
  stored: Fields,
): FieldEdit | null {
  const left: FieldEdit = { base: {}, patch: {} };
  let any = false;
  for (const key of keysOf(current.base, current.patch)) {
    const told = sent !== null && (key in sent.base || key in sent.patch);
    const from = told ? sent.patch[key] : current.base[key];
    if (sameValue(current.patch[key], from)) continue;
    any = true;
    put(left.base, key, told ? stored[key] : from);
    put(left.patch, key, current.patch[key]);
  }
  return any ? left : null;
}
