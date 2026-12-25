const LAST_SPACE_KEY = 'damdipedia:capture-space';

/** The space the last capture went to: the AI and the "where" step start from it. */
export function lastSpaceId(): string | null {
  try {
    return localStorage.getItem(LAST_SPACE_KEY);
  } catch {
    return null;
  }
}

export function rememberSpace(id: string): void {
  try {
    localStorage.setItem(LAST_SPACE_KEY, id);
  } catch {
    // Storage blocked: the first space is offered next time.
  }
}
