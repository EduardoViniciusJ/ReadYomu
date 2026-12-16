import type { ReactNode } from "react";
import type { BookSummary, Collection } from "../contracts";
import type { Messages } from "../i18n";
import { MenuButton, MenuCheck, MenuItem, type MenuParts, MenuSeparator, RightClickMenu, SubMenu } from "./Menu";

export interface BookActions {
  onSelect(book: BookSummary): void;
  onOpen(book: BookSummary): void;
  onRemove(book: BookSummary): void;
  /** The ones a book can go into. */
  collections: Collection[];
  onCollect(book: BookSummary, collection: Collection, included: boolean): void;
  /** Creates a collection with the book already in it. */
  onNewCollection(book: BookSummary): void;
}

interface BookMenuProps {
  book: BookSummary;
  actions: BookActions;
  t: Messages;
}

/** Right click anywhere on the book. */
export function BookContextMenu({ children, ...props }: BookMenuProps & { children: ReactNode }) {
  return <RightClickMenu items={(parts) => <Items {...parts} {...props} />}>{children}</RightClickMenu>;
}

export function BookMenuButton({ className, ...props }: BookMenuProps & { className: string }) {
  const { book, t } = props;
  return (
    <MenuButton
      items={(parts) => <Items {...parts} {...props} />}
      label={`${t.bookMenu} ${book.title}`}
      title={t.menu}
      className={className}
    />
  );
}

function Items({ menu, afterClose, book, actions, t }: BookMenuProps & MenuParts) {
  return (
    <>
      <MenuItem menu={menu} onSelect={() => actions.onOpen(book)}>
        {t.openBook}
      </MenuItem>
      {/* Canvas and the export of notes do not exist yet. */}
      {[t.openCanvas, t.exportNotes].map((name) => (
        <MenuItem key={name} menu={menu} disabled>
          {name}
        </MenuItem>
      ))}
      <SubMenu menu={menu} name={t.addToCollection}>
        {actions.collections.map((collection) => (
          <MenuCheck
            key={collection.id}
            menu={menu}
            checked={collection.bookIds.includes(book.id)}
            onChange={(included) => actions.onCollect(book, collection, included)}
          >
            {collection.name}
          </MenuCheck>
        ))}
        {actions.collections.length > 0 && <MenuSeparator menu={menu} />}
        <MenuItem menu={menu} onSelect={() => afterClose(() => actions.onNewCollection(book))}>
          {t.newCollection}…
        </MenuItem>
      </SubMenu>
      <MenuSeparator menu={menu} />
      <MenuItem menu={menu} onSelect={() => afterClose(() => actions.onRemove(book))}>
        {t.removeBook}…
      </MenuItem>
    </>
  );
}
