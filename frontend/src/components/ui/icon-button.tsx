import { Button, type ButtonProps } from "./button";
import { Tooltip } from "./tooltip";

interface IconButtonProps extends ButtonProps {
  "aria-label": string;
  /** What the tooltip says; without it, the name. */
  hint?: string;
}

/** A button with only an icon. Not for a native `<dialog>`, which would cover the tooltip. */
export function IconButton({ hint, variant = "ghost", size = "icon", ...props }: IconButtonProps) {
  return (
    <Tooltip text={hint ?? props["aria-label"]}>
      <Button variant={variant} size={size} {...props} />
    </Tooltip>
  );
}
