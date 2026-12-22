// Today's date (YYYY-MM-DD), kept right while the app stays open: "Today" and "In 3 days" move on at midnight, and when the phone comes back
// to the app on another day.
import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { localDate } from '@apccmma/web/plan-model.js';

export function useToday(): string {
  const [today, setToday] = useState(() => localDate());
  useEffect(() => {
    const now = new Date();
    const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime();
    const timer = setTimeout(() => setToday(localDate()), midnight - now.getTime() + 1000);
    // Timers stop while the app is in the background, so coming back checks again.
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') setToday(localDate());
    });
    return () => {
      clearTimeout(timer);
      sub.remove();
    };
  }, [today]);
  return today;
}
