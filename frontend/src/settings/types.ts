import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import type { AppSnapshot, Backend, PreferencesSection, UpdateInfo } from "../contracts";
import type { MessageKey, Messages } from "../i18n";

/** What every section may need. `save` applies the reply of Rust to the app. */
export interface SectionProps {
  backend: Backend;
  snapshot: AppSnapshot;
  save: (action: () => Promise<AppSnapshot>) => Promise<void>;
  checkNow: () => Promise<UpdateInfo | null>;
  /** Opens the choice of the books whose notes go to a folder. */
  onExportNotes: () => void;
  t: Messages;
}

/** One card or block of a section; the search shows or hides it whole. */
export interface SettingsGroup {
  id: string;
  /** Texts of the group that the search looks into. */
  words: MessageKey[];
  content: ReactNode;
}

export interface Section {
  id: string;
  title: MessageKey;
  Icon: LucideIcon;
  /** Absent in sections with nothing to restore. */
  restore?: PreferencesSection;
  useGroups: (props: SectionProps) => SettingsGroup[];
}
