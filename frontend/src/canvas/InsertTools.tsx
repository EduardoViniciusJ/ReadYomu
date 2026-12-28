import { CircleIcon, DiamondIcon, ImagePlusIcon, type LucideIcon, SquareIcon } from "lucide-react";
import { useState } from "react";
import { Button } from "../components/ui/button";
import { IconButton } from "../components/ui/icon-button";
import { Popover, PopoverContent, PopoverTrigger } from "../components/ui/popover";
import type { CanvasShape } from "../contracts";
import type { MessageKey, Messages } from "../i18n";

interface Choice<T> {
  value: T;
  name: MessageKey;
  Icon: LucideIcon;
}
export const SHAPES: Choice<CanvasShape>[] = [
  { value: "rectangle", name: "shapeRectangle", Icon: SquareIcon },
  { value: "ellipse", name: "shapeEllipse", Icon: CircleIcon },
  { value: "diamond", name: "shapeDiamond", Icon: DiamondIcon },
];

/** A button that opens a short list. */
export function ChoiceMenu<T extends string>({ name, Icon, choices, disabled, onChoose, t }: { name: string; Icon: LucideIcon; choices: Choice<T>[]; disabled?: boolean; onChoose: (value: T) => void; t: Messages }) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <IconButton aria-label={name} disabled={disabled}>
          <Icon />
        </IconButton>
      </PopoverTrigger>
      <PopoverContent
        aria-label={name}
        align="start"
        sideOffset={6}
        collisionPadding={8}
        className="flex flex-col p-1"
        // The keys here are not the board's nor the reader's.
        onKeyDown={(event) => event.stopPropagation()}
      >
        {choices.map(({ value, name: label, Icon: Picture }) => (
          <Button
            key={value}
            variant="ghost"
            className="justify-start"
            onClick={() => {
              setOpen(false);
              onChoose(value);
            }}
          >
            <Picture />
            {t[label]}
          </Button>
        ))}
      </PopoverContent>
    </Popover>
  );
}

/** What goes on the board without coming from the book, besides the text. */
export function InsertTools({ onShape, onPicture, t }: { onShape: (shape: CanvasShape) => void; onPicture: (() => void) | null; t: Messages }) {
  return (
    <>
      <ChoiceMenu name={t.insertShape} Icon={SquareIcon} choices={SHAPES} onChoose={onShape} t={t} />
      <IconButton aria-label={t.insertImage} hint={t.insertImageHint} disabled={!onPicture} onClick={onPicture ?? undefined}>
        <ImagePlusIcon />
      </IconButton>
    </>
  );
}
