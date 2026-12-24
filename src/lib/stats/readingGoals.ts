import type { ReadingStatRecord } from '@/types/book';
import { getLocalDateKey } from './readingTracker';

export interface DailyReadingSummaryItem {
  dateKey: string;
  activeSeconds: number;
  goalSeconds: number;
  goalMet: boolean;
  percentOfGoal: number;
}

export interface ReadingStreakSummary {
  currentStreak: number;
  longestStreak: number;
  todaySeconds: number;
  todayGoalMet: boolean;
}

/**
 * Shifts a YYYY-MM-DD local date key by `deltaDays` without UTC drift.
 */
export function shiftLocalDateKey(dateKey: string, deltaDays: number): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1);
  dt.setDate(dt.getDate() + deltaDays);
  const year = dt.getFullYear();
  const month = String(dt.getMonth() + 1).padStart(2, '0');
  const day = String(dt.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Aggregates reading stats by local dateKey (YYYY-MM-DD).
 */
export function aggregateSecondsByDate(
  records: ReadingStatRecord[]
): Record<string, number> {
  const byDate: Record<string, number> = {};
  for (const r of records) {
    if (!r.dateKey) continue;
    byDate[r.dateKey] = (byDate[r.dateKey] || 0) + Math.max(0, r.activeSeconds || 0);
  }
  return byDate;
}

/**
 * Computes current and longest reading streak using the user's local timezone dateKey.
 * If today's goal is not met yet, the streak stays alive from yesterday as long as yesterday met the goal.
 */
export function computeReadingStreak(
  records: ReadingStatRecord[],
  dailyGoalMinutes: number,
  nowTimestamp: number = Date.now()
): ReadingStreakSummary {
  const safeGoalMinutes = Math.max(1, Math.round(dailyGoalMinutes));
  const goalSeconds = safeGoalMinutes * 60;
  const byDate = aggregateSecondsByDate(records);
  const todayKey = getLocalDateKey(nowTimestamp);
  const todaySeconds = byDate[todayKey] || 0;
  const todayGoalMet = todaySeconds >= goalSeconds;

  // Current streak: start from today if met, otherwise yesterday
  let currentStreak = 0;
  let cursor = todayGoalMet ? todayKey : shiftLocalDateKey(todayKey, -1);
  while ((byDate[cursor] || 0) >= goalSeconds) {
    currentStreak += 1;
    cursor = shiftLocalDateKey(cursor, -1);
  }

  // Longest streak across all recorded met days
  const metDates = Object.entries(byDate)
    .filter(([, secs]) => secs >= goalSeconds)
    .map(([key]) => key)
    .sort();

  let longestStreak = 0;
  let run = 0;
  let prevKey: string | null = null;
  for (const key of metDates) {
    if (prevKey && shiftLocalDateKey(prevKey, 1) === key) {
      run += 1;
    } else {
      run = 1;
    }
    if (run > longestStreak) {
      longestStreak = run;
    }
    prevKey = key;
  }

  return {
    currentStreak,
    longestStreak,
    todaySeconds,
    todayGoalMet,
  };
}

/**
 * Builds a N-day daily reading summary ending on `nowTimestamp` (most recent first).
 */
export function buildDailyReadingSummary(
  records: ReadingStatRecord[],
  dailyGoalMinutes: number,
  days: number = 7,
  nowTimestamp: number = Date.now()
): DailyReadingSummaryItem[] {
  const safeGoalMinutes = Math.max(1, Math.round(dailyGoalMinutes));
  const goalSeconds = safeGoalMinutes * 60;
  const byDate = aggregateSecondsByDate(records);
  const todayKey = getLocalDateKey(nowTimestamp);

  const items: DailyReadingSummaryItem[] = [];
  for (let i = 0; i < days; i++) {
    const dateKey = shiftLocalDateKey(todayKey, -i);
    const activeSeconds = byDate[dateKey] || 0;
    const goalMet = activeSeconds >= goalSeconds;
    const percentOfGoal = Math.min(
      100,
      Math.round((activeSeconds / goalSeconds) * 100)
    );
    items.push({
      dateKey,
      activeSeconds,
      goalSeconds,
      goalMet,
      percentOfGoal,
    });
  }
  return items;
}
