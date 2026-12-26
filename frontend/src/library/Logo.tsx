import logo from "./logo.png";

/** The icon of the app. The name comes next to it. */
export function Logo() {
  return <img src={logo} alt="" draggable={false} className="size-7 shrink-0" />;
}
