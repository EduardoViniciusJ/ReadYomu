import type { ReadingDay, UiLanguage } from "../contracts";
import type { Messages } from "../i18n";
import { lastDays } from "./board";
import { duration, formatDay } from "./days";

interface DailyBarsProps {
  days: ReadingDay[];
  today: number;
  language: UiLanguage;
  t: Messages;
}

/** Reading time of each of the last 14 days. */
export function DailyBars({ days, today, language, t }: DailyBarsProps) {
  const shown = lastDays(days, today, 14);
  const most = Math.max(60, ...shown.map((day) => day.seconds));
  return (
    <ul aria-label={t.lastDays} className="flex max-w-3xl items-end gap-2">
      {shown.map(({ day, seconds }) => (
        <li key={day} className="flex min-w-0 flex-1 flex-col items-center gap-1 text-xs text-muted-foreground">
          <span className="sr-only">
            {formatDay(day, language, { dateStyle: "long" })}: {seconds > 0 && seconds < 60 ? t.lessThanMinute : duration(seconds)}
          </span>
          <span aria-hidden="true">{seconds >= 60 && Math.floor(seconds / 60)}</span>
          <span aria-hidden="true" className="flex h-24 w-full items-end border-b border-input">
            <span className="w-full rounded-t-sm bg-success transition-[height]" style={{ height: `${(seconds / most) * 100}%` }} />
          </span>
          <span aria-hidden="true">{formatDay(day, language, { day: "numeric" })}</span>
        </li>
      ))}
    </ul>
  );
}
