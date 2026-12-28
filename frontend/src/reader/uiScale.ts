import { createContext, useContext } from "react";

/** The size of the interface, in percent, for what draws the book (see bookScale.ts). */
export const UiScaleContext = createContext(100);

export const useUiScale = () => useContext(UiScaleContext);
