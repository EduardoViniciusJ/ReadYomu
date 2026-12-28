import { Component, type ReactNode, useLayoutEffect } from "react";
import { Button } from "./components/ui/button";
import { DEFAULT_LANGUAGE, messages } from "./i18n";

interface ErrorBoundaryProps {
  children: ReactNode;
  /** Tests inject a fake one. */
  reload?: () => void;
}

/** Shows a message instead of a blank window when the interface breaks. React only offers this to classes. */
export class ErrorBoundary extends Component<ErrorBoundaryProps, { broken: boolean }> {
  override state = { broken: false };

  static getDerivedStateFromError() {
    return { broken: true };
  }

  override render() {
    const { children, reload = () => location.reload() } = this.props;
    return this.state.broken ? <ErrorScreen reload={reload} /> : children;
  }
}

/** The app state may be what broke, so language and theme come from what App left on `<html>`. */
function ErrorScreen({ reload }: { reload: () => void }) {
  const root = document.documentElement;
  const t = messages(root.lang === "en" ? "en" : DEFAULT_LANGUAGE);
  useLayoutEffect(() => {
    // Broke before the theme was known: without one, nothing has color.
    root.dataset.theme ??= "readyomu-navy";
  }, [root]);
  return (
    <main className="grid min-h-screen place-content-center bg-background p-6 text-foreground">
      <div role="alert" className="flex max-w-md flex-col items-center gap-4 text-center">
        <h1 className="text-3xl font-medium tracking-tight">{t.crashTitle}</h1>
        <p className="text-muted-foreground">{t.crashText}</p>
        <Button variant="default" size="default" autoFocus onClick={reload}>
          {t.reload}
        </Button>
      </div>
    </main>
  );
}
