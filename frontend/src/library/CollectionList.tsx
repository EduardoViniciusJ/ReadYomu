import type { Collection, UiLanguage } from "../contracts";
import type { Messages } from "../i18n";
import { MenuButton, MenuItem, type MenuItems, RightClickMenu } from "./Menu";
import { NavButton, Section } from "./Nav";

export interface CollectionActions {
  onShow(collection: Collection): void;
  onCreate(): void;
  onRename(collection: Collection): void;
  onDelete(collection: Collection): void;
}

interface CollectionListProps {
  collections: Collection[];
  /** `null` when no collection is on the screen. */
  shownId: string | null;
  actions: CollectionActions;
  language: UiLanguage;
  t: Messages;
}

/** The collections in the sidebar. */
export function CollectionList({ collections, shownId, actions, language, t }: CollectionListProps) {
  const itemsOf =
    (collection: Collection): MenuItems =>
    ({ menu, afterClose }) => (
      <>
        <MenuItem menu={menu} onSelect={() => afterClose(() => actions.onRename(collection))}>
          {t.rename}…
        </MenuItem>
        <MenuItem menu={menu} onSelect={() => afterClose(() => actions.onDelete(collection))}>
          {t.deleteCollection}…
        </MenuItem>
      </>
    );
  return (
    <Section title={t.collections}>
      {collections.map((collection) => (
        <RightClickMenu key={collection.id} items={itemsOf(collection)}>
          <li className="flex items-center gap-1">
            <NavButton current={collection.id === shownId} onClick={() => actions.onShow(collection)}>
              <span className="truncate" title={collection.name}>
                {collection.name}
              </span>{" "}
              <span className="pl-2 text-xs">{collection.bookIds.length.toLocaleString(language)}</span>
            </NavButton>
            <MenuButton
              items={itemsOf(collection)}
              label={`${t.collectionMenu} ${collection.name}`}
              title={t.menu}
              className="btn-ghost"
            />
          </li>
        </RightClickMenu>
      ))}
      <li>
        <NavButton current={false} onClick={actions.onCreate}>
          + {t.newCollection}
        </NavButton>
      </li>
    </Section>
  );
}
