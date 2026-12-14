import { useEffect, useState } from 'react';

/** What has been typed, once typing pauses: one search per pause, not per key. */
export function useSettled<T>(value: T, delayMs = 150): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => setSettled(value), delayMs);
    return () => window.clearTimeout(timer);
  }, [value, delayMs]);
  return settled;
}
