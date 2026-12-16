import * as ContextMenu from "@radix-ui/react-context-menu";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { type ReactNode, useRef } from "react";
import type { BookSummary } from "../contracts";
import type { Messages } from "../i18n";
import { MoreIcon } from "./icons";

export interface BookActions {
  onSelect(book: BookSummary): void;
  onOpen(book: BookSummary): void;
  onRemove(book: BookSummary): void;
}

interface BookMenuProps {
  book: BookSummary;
  actions: BookActions;
  t: Messages;
}

const SURFACE = "z-40 min-w-48 rounded-box border border-base-300 bg-base-200 p-1 text-sm text-base-content shadow-lg";
const ITEM =
  "flex min-h-8 cursor-pointer items-center rounded-field px-3 outline-none data-disabled:cursor-default data-disabled:opacity-40 data-highlighted:bg-primary data-highlighted:text-primary-content";

// Both menus are not modal: a modal one locks the scroll with an injected
// <style>, which the CSP blocks.

/**
 * Runs an action only after the menu gave the focus back, so that the
 * confirmation it opens can give it back too.
 */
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

/** Right click anywhere on the book. */
export function BookContextMenu({ book, actions, t, children }: BookMenuProps & { children: ReactNode }) {
  const { afterClose, onCloseAutoFocus } = useAfterClose();
  return (
    <ContextMenu.Root modal={false}>
      <ContextMenu.Trigger asChild>{children}</ContextMenu.Trigger>
      <ContextMenu.Portal>
        <ContextMenu.Content className={SURFACE} onCloseAutoFocus={onCloseAutoFocus}>
          <Items menu={ContextMenu} book={book} actions={actions} afterClose={afterClose} t={t} />
        </ContextMenu.Content>
      </ContextMenu.Portal>
    </ContextMenu.Root>
  );
}

/** The same menu on a button, for the keyboard and for who does not right click. */
export function BookMenuButton({ book, actions, t, className }: BookMenuProps & { className: string }) {
  const { afterClose, onCloseAutoFocus } = useAfterClose();
  return (
    <DropdownMenu.Root modal={false}>
      <DropdownMenu.Trigger
        aria-label={`${t.bookMenu} ${book.title}`}
        title={t.menu}
        className={`btn btn-square btn-sm ${className}`}
        // Two quick clicks here are not a double click on the book.
        onDoubleClick={(event) => event.stopPropagation()}
      >
        <MoreIcon />
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="end"
          className={SURFACE}
          onCloseAutoFocus={onCloseAutoFocus}
          onDoubleClick={(event) => event.stopPropagation()}
        >
          <Items menu={DropdownMenu} book={book} actions={actions} afterClose={afterClose} t={t} />
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

interface ItemsProps extends BookMenuProps {
  menu: typeof ContextMenu | typeof DropdownMenu;
  afterClose: (action: () => void) => void;
}

function Items({ menu, book, actions, afterClose, t }: ItemsProps) {
  const { Item, Separator } = menu;
  return (
    <>
      <Item className={ITEM} onSelect={() => actions.onOpen(book)}>
        {t.openBook}
      </Item>
      {/* Canvas, notes and collections (T16) do not exist yet. */}
      {[t.openCanvas, t.exportNotes, t.addToCollection].map((name) => (
        <Item key={name} disabled className={ITEM}>
          {name}
        </Item>
      ))}
      <Separator className="my-1 h-px bg-base-300" />
      <Item className={ITEM} onSelect={() => afterClose(() => actions.onRemove(book))}>
        {t.removeBook}…
      </Item>
    </>
  );
}
