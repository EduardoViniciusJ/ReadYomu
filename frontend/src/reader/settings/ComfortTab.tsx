import { ClockIcon, LightbulbIcon, LightbulbOffIcon } from "lucide-react";
import { useId } from "react";
import { Input } from "../../components/ui/input";
import type { ComfortSettings, WarmMode } from "../../contracts";
import { fromClock, toClock } from "../comfort/schedule";
import { type Card, Cards, Group, Steps, Switch } from "./parts";
import type { TabProps } from "./SettingsPanel";

const MODES: Card<WarmMode>[] = [
  { value: "off", name: "warmOff", icon: <LightbulbOffIcon /> },
  { value: "on", name: "warmOn", icon: <LightbulbIcon /> },
  { value: "schedule", name: "warmSchedule", icon: <ClockIcon /> },
];

export function ComfortTab({ comfort, changeComfort, t }: TabProps) {
  const { ruler, warm, rest } = comfort;
  const change = <K extends keyof ComfortSettings>(part: K, next: Partial<ComfortSettings[K]>) =>
    changeComfort({ ...comfort, [part]: { ...comfort[part], ...next } });
  return (
    <>
      <Group title={t.ruler}>
        <Switch title={t.ruler} hint={t.rulerHint} on={ruler.enabled} onChange={(enabled) => change("ruler", { enabled })} />
        {ruler.enabled && <Steps title={t.rulerHeight} value={ruler.height} least={24} most={96} step={4} unit=" px" onChange={(height) => change("ruler", { height })} t={t} />}
      </Group>
      <Group title={t.warmLight}>
        <Cards title={t.warmHow} cards={MODES} chosen={warm.mode} onChoose={(mode) => change("warm", { mode })} t={t} />
        {warm.mode === "schedule" && (
          <div className="flex gap-3 p-3">
            <TimeField label={t.warmFrom} minutes={warm.from} onChange={(from) => change("warm", { from })} />
            <TimeField label={t.warmTo} minutes={warm.to} onChange={(to) => change("warm", { to })} />
          </div>
        )}
        {warm.mode !== "off" && <Steps title={t.warmStrength} value={warm.intensity} least={10} most={60} step={5} unit="%" onChange={(intensity) => change("warm", { intensity })} t={t} />}
      </Group>
      <Group title={t.restReminder}>
        <Switch title={t.restReminder} hint={t.restHint} on={rest.enabled} onChange={(enabled) => change("rest", { enabled })} />
        {rest.enabled && <Steps title={t.restEvery} value={rest.minutes} least={5} most={120} step={5} unit=" min" onChange={(minutes) => change("rest", { minutes })} t={t} />}
      </Group>
    </>
  );
}

/** Not controlled: while a time is half typed the field has no value to give back. */
function TimeField({ label, minutes, onChange }: { label: string; minutes: number; onChange: (minutes: number) => void }) {
  const id = useId();
  return (
    <div className="flex flex-1 flex-col gap-1.5">
      <label htmlFor={id} className="font-medium">
        {label}
      </label>
      <Input
        id={id}
        type="time"
        defaultValue={toClock(minutes)}
        onChange={(event) => {
          const next = fromClock(event.target.value);
          if (next !== null) onChange(next);
        }}
      />
    </div>
  );
}
