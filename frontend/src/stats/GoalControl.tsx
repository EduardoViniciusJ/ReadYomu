import { type FormEvent, useState } from "react";
import { Input } from "../components/ui/input";
import { Switch } from "../components/ui/switch";
import type { Messages } from "../i18n";

/** What the goal starts with when the user turns it on. */
const FIRST_GOAL = 15;
const MAX_GOAL = 1_440;

interface GoalControlProps {
  /** Minutes a day; `null` is off. */
  goal: number | null;
  onGoal: (minutes: number | null) => void;
  t: Messages;
}

/** Turns the goal on and off and sets it: in the Statistics and in the settings. */
export function GoalControl({ goal, onGoal, t }: GoalControlProps) {
  return (
    <>
      <label className="flex min-h-8 cursor-pointer items-center gap-3 font-medium">
        <Switch checked={goal !== null} onChange={(event) => onGoal(event.target.checked ? FIRST_GOAL : null)} />
        {t.dailyGoal}
      </label>
      {/* The key brings the saved value back after a refused one. */}
      {goal !== null && <GoalMinutes key={goal} goal={goal} onGoal={onGoal} t={t} />}
    </>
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
