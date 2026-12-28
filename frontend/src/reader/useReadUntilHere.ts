import { useState } from "react";

/** "I have read up to here": where the mark was made, so that moving on offers it again. */
export function useReadUntilHere(progress: number | null, save: () => Promise<boolean>) {
  const [markedAt, setMarkedAt] = useState<number | null>(null);
  return {
    isMarked: progress !== null && markedAt === progress,
    mark: async () => {
      if (await save()) setMarkedAt(progress);
    },
  };
}
