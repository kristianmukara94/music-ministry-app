import { useEffect, useState } from 'react';

/**
 * `value`, once it has stayed the same for `ms`. A search box stays bound to the live value, so typing shows at once, while the list it
 * filters follows this one and is redrawn once per pause instead of once per letter. An empty value (the box cleared) applies at once.
 */
export function useDebouncedValue<T>(value: T, ms: number): T {
  const [settled, setSettled] = useState(value);
  const immediate = value === '' || value === null || value === undefined;
  useEffect(() => {
    if (immediate) {
      setSettled(value);
      return;
    }
    const timer = window.setTimeout(() => setSettled(value), ms);
    return () => window.clearTimeout(timer);
  }, [value, ms, immediate]);
  return immediate ? value : settled;
}
