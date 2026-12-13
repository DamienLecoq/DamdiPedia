/** "7,5" and "7.5" both read as 7.5; anything else is not a number. */
export function parseDecimal(text: string): number | undefined {
  const normalized = text.trim().replace(',', '.');
  if (normalized === '' || !/^[-+]?(\d+\.?\d*|\.\d+)$/.test(normalized)) return undefined;
  return Number(normalized);
}

/** French display of a number: "7,5". */
export function formatDecimal(value: number): string {
  return String(value).replace('.', ',');
}
