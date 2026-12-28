import * as ContextMenu from "@radix-ui/react-context-menu";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { CheckIcon, ChevronRightIcon, EllipsisIcon, EllipsisVerticalIcon, type LucideIcon } from "lucide-react";
import { type ReactNode, useRef } from "react";
import { cn } from "../../lib/utils";
import { IconButton } from "./icon-button";
import { FLOATING } from "./popover";

const SURFACE = `${FLOATING} z-40 max-h-80 min-w-48 max-w-72 overflow-y-auto p-1`;
const ITEM =
  "flex min-h-8 cursor-pointer items-center gap-2.5 rounded-md px-2.5 outline-none data-disabled:cursor-default data-disabled:opacity-40 data-highlighted:bg-accent data-highlighted:text-accent-foreground";

export interface MenuParts {
  /** The same parts exist in both menus. */
  menu: typeof ContextMenu | typeof DropdownMenu;
  /** Runs an action only after the menu gave the focus back, so that the dialog it opens can give it back too. */
  afterClose: (action: () => void) => void;
}

/** The items, for whichever menu asks. */
export type MenuItems = (parts: MenuParts) => ReactNode;

// Both menus are not modal: a modal one locks the scroll with an injected
// <style>, which the CSP blocks.

function useAfterClose() {
  const waiting = useRef<(() => void) | null>(null);
  return {
    afterClose: (action: () => void) => {
      waiting.current = action;
    },
    onCloseAutoFocus: () => {
      if (waiting.current) queueMicrotask(waiting.current);
      waiting.current = null;
    },
  };
}

/** Right click anywhere on `children`, a single element. */
export function RightClickMenu({ items, children }: { items: MenuItems; children: ReactNode }) {
  const { afterClose, onCloseAutoFocus } = useAfterClose();
  return (
    <ContextMenu.Root modal={false}>
      <ContextMenu.Trigger asChild>{children}</ContextMenu.Trigger>
      <ContextMenu.Portal>
        <ContextMenu.Content className={SURFACE} onCloseAutoFocus={onCloseAutoFocus}>
          {items({ menu: ContextMenu, afterClose })}
        </ContextMenu.Content>
      </ContextMenu.Portal>
    </ContextMenu.Root>
  );
}

interface MenuButtonProps {
  items: MenuItems;
  label: string;
  title: string;
  variant?: "ghost" | "outline";
  /** The dots in a line: a menu of the screen, not of one thing in it. */
  wide?: boolean;
  className?: string;
}

/** The same menu on a button, for the keyboard and for who does not right click. */
export function MenuButton({ items, label, title, variant = "ghost", wide = false, className }: MenuButtonProps) {
  const { afterClose, onCloseAutoFocus } = useAfterClose();
  return (
    <DropdownMenu.Root modal={false}>
      <DropdownMenu.Trigger asChild>
        <IconButton
          variant={variant}
          className={className}
          aria-label={label}
          hint={title}
          // Two quick clicks here are not a double click on what is behind.
          onDoubleClick={(event) => event.stopPropagation()}
        >
          {wide ? <EllipsisIcon /> : <EllipsisVerticalIcon />}
        </IconButton>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="end"
          className={SURFACE}
          onCloseAutoFocus={onCloseAutoFocus}
          onDoubleClick={(event) => event.stopPropagation()}
        >
          {items({ menu: DropdownMenu, afterClose })}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

type Parts = Pick<MenuParts, "menu">;

interface MenuItemProps extends Parts {
  Icon: LucideIcon;
  disabled?: boolean;
  onSelect?: () => void;
  children: ReactNode;
}

export function MenuItem({ menu: { Item }, Icon, children, ...props }: MenuItemProps) {
  return (
    <Item className={ITEM} {...props}>
      <Icon />
      {children}
    </Item>
  );
}

export function MenuSeparator({ menu: { Separator } }: Parts) {
  return <Separator className="-mx-1 my-1 h-px bg-border" />;
}

interface MenuCheckProps extends Parts {
  checked: boolean;
  onChange: (checked: boolean) => void;
  children: string;
}

/** Stays open when chosen, so several can change at once. */
export function MenuCheck({ menu: { CheckboxItem, ItemIndicator }, checked, onChange, children }: MenuCheckProps) {
  return (
    <CheckboxItem
      className={ITEM}
      checked={checked}
      onCheckedChange={onChange}
      onSelect={(event) => event.preventDefault()}
    >
      <span className="w-4 shrink-0">
        <ItemIndicator>
          <CheckIcon />
        </ItemIndicator>
      </span>
      <span className="truncate" title={children}>
        {children}
      </span>
    </CheckboxItem>
  );
}

interface MenuChoiceProps<T extends string> extends Parts {
  label: string;
  value: T;
  options: Record<T, string>;
  onChoose: (value: T) => void;
}

/** One of a few. */
export function MenuChoice<T extends string>({ menu, label, value, options, onChoose }: MenuChoiceProps<T>) {
  const { RadioGroup, RadioItem, ItemIndicator } = menu;
  return (
    <RadioGroup aria-label={label} value={value} onValueChange={(chosen) => onChoose(chosen as T)}>
      {Object.entries<string>(options).map(([option, text]) => (
        <RadioItem key={option} className={ITEM} value={option}>
          <span className="w-4 shrink-0">
            <ItemIndicator>
              <CheckIcon />
            </ItemIndicator>
          </span>
          <span className="truncate" title={text}>
            {text}
          </span>
        </RadioItem>
      ))}
    </RadioGroup>
  );
}

/** An item that opens another menu on the side. */
export function SubMenu({ menu, Icon, name, children }: Parts & { Icon: LucideIcon; name: string; children: ReactNode }) {
  const { Sub, SubTrigger, SubContent, Portal } = menu;
  return (
    <Sub>
      <SubTrigger className={cn(ITEM, "data-[state=open]:bg-accent data-[state=open]:text-accent-foreground")}>
        <Icon />
        <span className="flex-1">{name}</span>
        <ChevronRightIcon />
      </SubTrigger>
      <Portal>
        <SubContent className={SURFACE}>{children}</SubContent>
      </Portal>
    </Sub>
  );
}
