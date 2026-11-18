import { useEffect, useState } from 'react';

/** Re-renders every `ms` milliseconds (for countdowns). Server time is authoritative; this is display only. */
export function useNow(ms = 1000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(id);
  }, [ms]);
  return now;
}
