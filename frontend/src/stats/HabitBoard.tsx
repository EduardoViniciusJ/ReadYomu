import { type KeyboardEvent, useMemo, useRef, useState } from "react";
import type { ReadingDay, UiLanguage } from "../contracts";
import type { Messages } from "../i18n";
import { firstDay, LEVELS, levelOf, nextDay, streakDays, WEEKS } from "./board";
import { dateOfDay, duration, formatDay } from "./days";
import { useStayAtEnd } from "./useStayAtEnd";

interface HabitBoardProps {
  days: ReadingDay[];
  /** Days in a row with reading, up to today or yesterday. */
  streak: number;
  today: number;
  language: UiLanguage;
  t: Messages;
}

const WEEKDAYS = [0, 1, 2, 3, 4, 5, 6];

/**
 * A year of days: one column per week, one row per weekday. A single Tab stop; the
 * arrows walk through the days. Each day also says its reading in words, so the
 * color is not the only clue.
 */
export function HabitBoard({ days, streak, today, language, t }: HabitBoardProps) {
  const read = useMemo(() => new Map(days.map((day) => [day.day, day])), [days]);
  const [active, setActive] = useState(today);
  const [hovered, setHovered] = useState<number | null>(null);
  const grid = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const first = firstDay(today);
  const inStreak = streakDays(days, today, streak);

  // In a narrow window, the recent weeks matter more.
  useStayAtEnd(scroller);

  const textOf = (day: number) => describeDay(read.get(day) ?? { day, seconds: 0, pages: 0 }, language, t);

  const move = (event: KeyboardEvent) => {
    const next = nextDay(event.key, active, today);
    if (next === null) return;
    event.preventDefault();
    setActive(next);
    setHovered(null);
    grid.current?.querySelector<HTMLElement>(`[data-day="${next}"]`)?.focus();
  };

  return (
    <div className="@container">
      <div ref={scroller} className="board -m-1 overflow-x-auto p-1 pb-2">
        <Months first={first} today={today} language={language} />
        <div
          ref={grid}
          role="grid"
          aria-label={t.readingBoard}
          aria-describedby="board-help"
          className="flex w-max animate-[uncover_0.8s_ease-out] flex-col gap-(--board-gap)"
          onKeyDown={move}
          onMouseLeave={() => setHovered(null)}
        >
          {WEEKDAYS.map((weekday) => (
            <div key={weekday} role="row" className="flex items-center gap-(--board-gap)">
              <span role="rowheader" className="w-10 text-xs leading-(--board-cell) text-muted-foreground">
                <span className={weekday % 2 ? "" : "sr-only"}>{formatDay(first + weekday, language, { weekday: "short" })}</span>
              </span>
              {weeksOf(first + weekday, today).map((day) => (
                <span
                  key={day}
                  role="gridcell"
                  data-day={day}
                  data-level={levelOf(read.get(day)?.seconds ?? 0)}
                  data-streak={inStreak(day) || undefined}
                  tabIndex={day === active ? 0 : -1}
                  aria-label={textOf(day)}
                  className="board-day"
                  onFocus={() => setActive(day)}
                  onMouseEnter={() => setHovered(day)}
                />
              ))}
            </div>
          ))}
        </div>
      </div>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-x-6 gap-y-2 text-xs text-muted-foreground">
        {/* The cell already says this to a screen reader. */}
        <p aria-hidden="true" data-testid="day-tip" className="text-sm text-foreground">
          {textOf(hovered ?? active)}
        </p>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
          {streak > 0 && (
            <span className="flex items-center gap-2">
              <span aria-hidden="true" data-level="2" data-streak="true" className="board-day" />
              {t.streakDays}
            </span>
          )}
          <Legend t={t} />
        </div>
      </div>
      <p id="board-help" className="mt-1 text-xs text-muted-foreground">
        {t.boardHelp}
      </p>
    </div>
  );
}

function weeksOf(first: number, today: number): number[] {
  return Array.from({ length: WEEKS }, (_, week) => first + week * 7).filter((day) => day <= today);
}

/** The name of each month over the week where it begins. */
function Months({ first, today, language }: { first: number; today: number; language: UiLanguage }) {
  const weeks = weeksOf(first, today);
  return (
    <div aria-hidden="true" className="mb-1 ml-10 flex h-4 gap-(--board-gap) pl-(--board-gap) text-xs text-muted-foreground">
      {weeks.map((day) => {
        const begins = dateOfDay(day).getUTCDate() <= 7;
        return (
          <span key={day} className="w-(--board-cell) shrink-0 whitespace-nowrap">
            {begins && formatDay(day, language, { month: "short" })}
          </span>
        );
      })}
    </div>
  );
}

function Legend({ t }: { t: Messages }) {
  const ranges = LEVELS.map((from, index) => {
    const next = LEVELS[index + 1];
    return next === undefined ? `${from}+` : `${from}–${next - 1}`;
  });
  return (
    <div className="flex flex-wrap items-center gap-3">
      <span>{t.boardLegend}:</span>
      {["0", ...ranges].map((range, level) => (
        <span key={range} className="flex items-center gap-1">
          <span aria-hidden="true" data-level={level} className="board-day" />
          {range}
        </span>
      ))}
    </div>
  );
}

function describeDay(day: ReadingDay, language: UiLanguage, t: Messages): string {
  const date = formatDay(day.day, language, { dateStyle: "long" });
  if (day.seconds === 0) return `${date}: ${t.noReading}`;
  if (day.seconds < 60) return `${date}: ${t.lessThanMinute}`;
  const pages = Math.round(day.pages);
  const read = pages > 0 ? `, ${pages.toLocaleString(language)} ${pages === 1 ? t.pageOne : t.pageMany}` : "";
  return `${date}: ${duration(day.seconds)}${read}`;
}
