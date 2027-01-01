/**
 * The goals typed for a year and not added yet, kept in this browser for the signed-in account:
 * they survive leaving the page, and the app closed without a network.
 */
function storageKey(userId: string, year: number): string {
  return `damdipedia:goals-draft:${userId}:${year}`;
}

export function readGoalsDraft(userId: string, year: number): string {
  try {
    return localStorage.getItem(storageKey(userId, year)) ?? '';
  } catch {
    return '';
  }
}

export function keepGoalsDraft(userId: string, year: number, text: string): void {
  try {
    if (text.trim() === '') localStorage.removeItem(storageKey(userId, year));
    else localStorage.setItem(storageKey(userId, year), text);
  } catch {
    // Storage blocked: the draft only lives in this screen.
  }
}
