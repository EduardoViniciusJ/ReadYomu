import { TargetIcon } from "lucide-react";
import { type FormEvent, useState } from "react";
import { Input } from "../components/ui/input";
import { Progress } from "../components/ui/progress";
import { Switch } from "../components/ui/switch";
import type { Messages } from "../i18n";

/** What the goal starts with when the user turns it on. */
const FIRST_GOAL = 15;
const MAX_GOAL = 1_440;

interface DailyGoalProps {
  /** Minutes a day; `null` is off. */
  goal: number | null;
  secondsToday: number;
  onGoal: (minutes: number | null) => void;
  t: Messages;
}

/** Optional, off by default. It never changes the streak. */
export function DailyGoal({ goal, secondsToday, onGoal, t }: DailyGoalProps) {
  return (
    <section aria-label={t.dailyGoal} className="tile flex min-h-14 flex-wrap items-center gap-x-6 gap-y-3 py-3">
      <label className="flex min-h-8 cursor-pointer items-center gap-2">
        <Switch
          checked={goal !== null}
          onChange={(event) => onGoal(event.target.checked ? FIRST_GOAL : null)}
        />
        <TargetIcon />
        {t.dailyGoal}
      </label>
      {goal !== null && (
        <>
          {/* The key brings the saved value back after a refused one. */}
          <GoalMinutes key={goal} goal={goal} onGoal={onGoal} t={t} />
          <div className="flex items-center gap-2 text-sm">
            <Progress className="w-40" aria-label={t.dailyGoal} value={Math.min(secondsToday, goal * 60)} max={goal * 60} />
            <span>
              {Math.floor(secondsToday / 60)} {t.goalOf} {goal} min
            </span>
          </div>
        </>
      )}
    </section>
  );
}

function GoalMinutes({ goal, onGoal, t }: { goal: number; onGoal: (minutes: number) => void; t: Messages }) {
  const [text, setText] = useState(String(goal));
  const save = (event?: FormEvent) => {
    event?.preventDefault();
    const minutes = Number(text);
    if (!Number.isInteger(minutes) || minutes < 1 || minutes > MAX_GOAL) setText(String(goal));
    else if (minutes !== goal) onGoal(minutes);
  };
  return (
    <form noValidate onSubmit={save}>
      <label className="flex items-center gap-2 text-sm">
        {t.goalMinutes}
        <Input
          type="number"
          className="w-20"
          min={1}
          max={MAX_GOAL}
          value={text}
          onChange={(event) => setText(event.target.value)}
          onBlur={() => save()}
        />
      </label>
    </form>
  );
}
