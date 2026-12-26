import { useRef } from "react";
import type { Messages } from "../i18n";
import { GENERAL_KEYS, SHORTCUT_GROUPS } from "../keys";
import { CloseIcon } from "../library/icons";
import { Modal, type ModalHandle } from "./Modal";

/** Every shortcut of the app, from the table the handlers use. */
export function ShortcutsDialog({ onClose, t }: { onClose: () => void; t: Messages }) {
  const modal = useRef<ModalHandle>(null);
  return (
    <Modal ref={modal} label={t.shortcutsTitle} toggle={GENERAL_KEYS.shortcuts} onClose={onClose} className="max-w-xl">
      <div className="flex h-14 shrink-0 items-center justify-between border-b border-border pr-3 pl-6">
        <h2 className="text-lg font-medium tracking-tight">{t.shortcutsTitle}</h2>
        <button type="button" className="btn btn-square btn-ghost btn-sm" aria-label={t.close} title={t.close} onClick={() => modal.current?.close()}>
          <CloseIcon />
        </button>
      </div>
      {/* Focused, so the arrows scroll the list. */}
      <div tabIndex={0} data-autofocus className="min-h-0 flex-1 overflow-y-auto px-6 pb-4 focus-visible:-outline-offset-2!">
        {SHORTCUT_GROUPS.map((group) => (
          <section key={group.title} aria-label={t[group.title]}>
            <h3 className="pt-4 pb-1 text-xs font-medium text-muted-foreground">{t[group.title]}</h3>
            <dl>
              {group.items.map((item) => (
                <div key={item.label} className="flex items-center justify-between gap-4 py-1 text-sm">
                  <dt>{t[item.label]}</dt>
                  <dd>
                    <kbd className="kbd kbd-sm whitespace-nowrap">{item.shown}</kbd>
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
    </Modal>
  );
}
