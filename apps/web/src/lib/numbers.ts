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

/** An average mark, to one decimal: "3,8", "4". */
export function formatAverage(value: number): string {
  return formatDecimal(Math.round(value * 10) / 10);
}

/** A file size, in French: "820 o", "12 ko", "2,3 Mo". */
export function formatBytes(bytes: number): string {
  if (bytes < 1000) return `${bytes} o`;
  if (bytes < 1_000_000) return `${Math.round(bytes / 1000)} ko`;
  const megabytes = bytes / 1_000_000;
  return `${formatDecimal(megabytes < 10 ? Math.round(megabytes * 10) / 10 : Math.round(megabytes))} Mo`;
}
