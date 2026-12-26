import type { ComponentProps, CSSProperties } from "react";
import { cn } from "../../lib/utils";

interface SliderProps extends Omit<ComponentProps<"input">, "type" | "min" | "max" | "value"> {
  min: number;
  max: number;
  value: number;
}

export function Slider({ className, min, max, value, ...props }: SliderProps) {
  // React sets it through the CSSOM, which the CSP allows.
  const style = { "--filled": `${((value - min) / (max - min || 1)) * 100}%` } as CSSProperties;
  return <input type="range" min={min} max={max} value={value} className={cn("slider h-5 cursor-pointer appearance-none bg-transparent", className)} style={style} {...props} />;
}
