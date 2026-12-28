import { Progress } from "../components/ui/progress";
import type { Messages } from "../i18n";
import { GoalControl } from "./GoalControl";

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
    <section aria-label={t.dailyGoal} className="flex min-h-8 flex-wrap items-center gap-x-6 gap-y-3">
      <GoalControl goal={goal} onGoal={onGoal} t={t} />
      {goal !== null && (
        <div className="flex items-center gap-2 text-sm">
          <Progress className="w-40" aria-label={t.dailyGoal} value={Math.min(secondsToday, goal * 60)} max={goal * 60} />
          <span>
            {Math.floor(secondsToday / 60)} {t.goalOf} {goal} min
          </span>
        </div>
      )}
    </section>
  );
}
