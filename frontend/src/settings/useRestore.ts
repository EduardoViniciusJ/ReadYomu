import { useState } from "react";
import type { AppSnapshot, PreferencesSection } from "../contracts";
import { writesDone } from "../reader/position";
import { undoSteps } from "./restore";
import type { SectionProps } from "./types";

/**
 * "Restore default" with a way back. The offer lasts while nothing else changes:
 * it is tied to the revision the restore produced.
 */
export function useRestore({ backend, snapshot, save }: Pick<SectionProps, "backend" | "snapshot" | "save">) {
  const [done, setDone] = useState<{ section: PreferencesSection; revision: number; undo: () => Promise<void> } | null>(null);
  // Grows after each restore and undo, so the controls start again from what Rust has.
  const [epoch, setEpoch] = useState(0);

  const restore = async (section: PreferencesSection) => {
    // A write still waiting its turn would land on top of the restored values.
    await writesDone();
    await save(async () => {
      const before = await backend.getState();
      // Rust may change the state and still fail to write the file: the way back stays.
      const offerUndo = (after: AppSnapshot) =>
        setDone(after.revision === before.revision ? null : { section, revision: after.revision, undo: () => undo(section, before) });
      try {
        const after = await backend.restorePreferences(section);
        offerUndo(after);
        return after;
      } catch (reason) {
        offerUndo(await backend.getState());
        throw reason;
      }
    });
    setEpoch((current) => current + 1);
  };
  const undo = async (section: PreferencesSection, before: AppSnapshot) => {
    await writesDone();
    for (const step of undoSteps(backend, section, before)) {
      let failed = false;
      await save(() =>
        step().catch((reason: unknown) => {
          failed = true;
          throw reason;
        }),
      );
      // The next save would hide the error of this one.
      if (failed) break;
    }
    setDone(null);
    setEpoch((current) => current + 1);
  };
  const offer = (section: PreferencesSection) =>
    done?.section === section && done.revision === snapshot.revision ? done.undo : null;

  return { epoch, restore, offer, forget: () => setDone(null) };
}
