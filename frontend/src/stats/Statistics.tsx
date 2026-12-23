import { type ReactNode, useEffect, useState } from "react";
import type { Backend, BookSummary, ReadingStats, UiLanguage } from "../contracts";
import { errorKey } from "../errors";
import type { MessageKey, Messages } from "../i18n";
import { BookProgress } from "../library/BookMeta";
import { DailyBars } from "./DailyBars";
import { DailyGoal } from "./DailyGoal";
import { duration } from "./days";
import { HabitBoard } from "./HabitBoard";
import { TimeLeft } from "./TimeLeft";

const MAX_BOOKS = 5;

interface StatisticsProps {
  backend: Pick<Backend, "listBooks" | "getReadingStats">;
  /** Minutes a day; `null` is off. */
  goal: number | null;
  onGoal: (minutes: number | null) => void;
  /** Error from outside this screen. */
  error: MessageKey | null;
  language: UiLanguage;
  t: Messages;
  /** Opens the sidebar in a narrow window. */
  menu?: ReactNode;
}

/** The habit: the days with reading, the streak and the time per day. */
export function Statistics({ backend, goal, onGoal, error, language, t, menu }: StatisticsProps) {
  const { loaded, error: loadError } = useStatistics(backend);
  const problem = error ?? loadError;
  return (
    <main className="flex min-h-0 min-w-0 sky flex-1 flex-col gap-6 overflow-y-auto bg-size-[100%_5.25rem] bg-no-repeat px-6 pt-6 pb-8">
      <div className="flex items-center gap-3">
        {menu}
        <h1 className="text-3xl font-medium tracking-[-0.035em]">{t.statistics}</h1>
      </div>
      {problem && (
        <p role="alert" className="text-error">
          {t[problem]}
        </p>
      )}
      {!loaded && !loadError && <p className="text-muted">{t.loadingStats}</p>}
      {loaded && <Loaded {...loaded} goal={goal} onGoal={onGoal} language={language} t={t} />}
    </main>
  );
}

interface Loaded {
  stats: ReadingStats;
  books: BookSummary[];
}

function useStatistics(backend: StatisticsProps["backend"]) {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [error, setError] = useState<MessageKey | null>(null);
  useEffect(() => {
    let gone = false;
    Promise.all([backend.getReadingStats(), backend.listBooks()]).then(
      ([stats, books]) => {
        if (!gone) setLoaded({ stats, books });
      },
      (reason: unknown) => {
        if (!gone) setError(errorKey(reason));
      },
    );
    return () => {
      gone = true;
    };
  }, [backend]);
  return { loaded, error };
}

type LoadedProps = Loaded & Pick<StatisticsProps, "goal" | "onGoal" | "language" | "t">;

function Loaded({ stats, books, goal, onGoal, language, t }: LoadedProps) {
  const { today, days } = stats;
  const secondsToday = days.find(({ day }) => day === today)?.seconds ?? 0;
  const inDays = (count: number) => `${count.toLocaleString(language)} ${count === 1 ? t.dayOne : t.dayMany}`;
  return (
    <>
      <dl className="grid grid-cols-2 gap-3.5 lg:grid-cols-4">
        <Figure name={t.currentStreak} value={inDays(stats.currentStreak)} />
        <Figure name={t.longestStreak} value={inDays(stats.longestStreak)} />
        <Figure name={t.readToday} value={duration(secondsToday)} />
        <Figure name={t.weekPages} value={Math.round(stats.weekPages).toLocaleString(language)} />
      </dl>
      <DailyGoal goal={goal} secondsToday={secondsToday} onGoal={onGoal} t={t} />
      <Section title={t.readingBoard}>
        {stats.longestStreak === 0 && <p className="mb-3 text-muted">{t.noStats}</p>}
        <HabitBoard days={days} streak={stats.currentStreak} today={today} language={language} t={t} />
      </Section>
      <Section title={t.lastDays}>
        <DailyBars days={days} today={today} language={language} t={t} />
      </Section>
      <ReadingNow stats={stats} books={books} language={language} t={t} />
    </>
  );
}

function Figure({ name, value }: { name: string; value: string }) {
  return (
    <div className="tile flex flex-col-reverse gap-1">
      <dt className="text-sm text-muted">{name}</dt>
      <dd className="text-3xl font-medium tracking-[-0.035em]">{value}</dd>
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="tile">
      <h2 className="mb-4 text-lg font-medium tracking-tight">{title}</h2>
      {children}
    </section>
  );
}

/** The books in progress, the last opened first, with the time left in each one. */
function ReadingNow({ stats, books, language, t }: Omit<LoadedProps, "goal" | "onGoal">) {
  const left = new Map(stats.books.map(({ bookId, secondsLeft }) => [bookId, secondsLeft]));
  const reading = books
    .filter(({ status }) => status === "reading")
    .sort((a, b) => (b.lastOpenedAt ?? 0) - (a.lastOpenedAt ?? 0))
    .slice(0, MAX_BOOKS);
  if (reading.length === 0) return null;
  return (
    <Section title={t.readingNow}>
      <ul className="flex max-w-2xl flex-col divide-y divide-base-300">
        {reading.map((book) => (
          <li key={book.id} className="flex flex-col gap-1 py-3">
            <span className="font-medium wrap-anywhere">{book.title}</span>
            <BookProgress book={book} language={language} t={t} />
            <TimeLeft seconds={left.get(book.id)} t={t} />
          </li>
        ))}
      </ul>
    </Section>
  );
}
