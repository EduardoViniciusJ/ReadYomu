import type { HighlightColor } from "../../contracts";
import type { MessageKey } from "../../i18n";

/** In the order of the menu: the keys 1 to 5. The colors themselves are in styles.css. */
export const COLORS: { color: HighlightColor; name: MessageKey }[] = [
  { color: "yellow", name: "colorYellow" },
  { color: "green", name: "colorGreen" },
  { color: "blue", name: "colorBlue" },
  { color: "pink", name: "colorPink" },
  { color: "orange", name: "colorOrange" },
];

/** The last one used, while the app is open: the color of a highlight made through a note. */
let last: HighlightColor = "yellow";
export const lastColor = () => last;
export const rememberColor = (color: HighlightColor) => {
  last = color;
};
