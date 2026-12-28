import { BookOpenIcon, FolderIcon, InfoIcon, PlusIcon, ShapesIcon, Trash2Icon, UploadIcon } from "lucide-react";
import type { ReactNode } from "react";
import { MenuButton, MenuCheck, MenuItem, type MenuParts, MenuSeparator, RightClickMenu, SubMenu } from "../components/ui/menu";
import type { BookSummary, Collection } from "../contracts";
import type { Messages } from "../i18n";

export interface BookActions {
  /** Shows the details beside the shelf. */
  onSelect(book: BookSummary): void;
  onOpen(book: BookSummary): void;
  onCanvas(book: BookSummary): void;
  onRemove(book: BookSummary): void;
  /** Asks where to save the highlights and notes, in Markdown. */
  onExportNotes(book: BookSummary): void;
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

export function BookMenuButton({ variant, className, ...props }: BookMenuProps & { variant?: "ghost" | "outline"; className: string }) {
  const { book, t } = props;
  return (
    <MenuButton
      items={(parts) => <Items {...parts} {...props} />}
      label={`${t.bookMenu} ${book.title}`}
      title={t.menu}
      variant={variant}
      className={className}
    />
  );
}

function Items({ menu, afterClose, book, actions, t }: BookMenuProps & MenuParts) {
  return (
    <>
      <MenuItem Icon={BookOpenIcon} menu={menu} onSelect={() => actions.onOpen(book)}>
        {t.openBook}
      </MenuItem>
      <MenuItem Icon={InfoIcon} menu={menu} onSelect={() => actions.onSelect(book)}>
        {t.details}
      </MenuItem>
      <MenuItem Icon={ShapesIcon} menu={menu} onSelect={() => actions.onCanvas(book)}>
        {t.openCanvas}
      </MenuItem>
      <MenuItem Icon={UploadIcon} menu={menu} onSelect={() => afterClose(() => actions.onExportNotes(book))}>
        {t.exportNotes}…
      </MenuItem>
      <SubMenu Icon={FolderIcon} menu={menu} name={t.addToCollection}>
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
        <MenuItem Icon={PlusIcon} menu={menu} onSelect={() => afterClose(() => actions.onNewCollection(book))}>
          {t.newCollection}…
        </MenuItem>
      </SubMenu>
      <MenuSeparator menu={menu} />
      <MenuItem Icon={Trash2Icon} menu={menu} onSelect={() => afterClose(() => actions.onRemove(book))}>
        {t.removeBook}…
      </MenuItem>
    </>
  );
}
