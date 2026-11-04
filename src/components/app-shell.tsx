import { useLayoutEffect, useRef, type ReactNode } from "react";
import { Sidebar } from "./sidebar";

/** Le défilement de la page. Le contenu qui rétrécit (formulaire fermé) ne doit pas laisser l'offset au-delà du bas. */
function clampPageScroll(main: HTMLElement) {
  const max = Math.max(0, main.scrollHeight - main.clientHeight);
  if (main.scrollTop > max) main.scrollTop = max;
}

export function AppShell({ children }: { children: ReactNode }) {
  const mainRef = useRef<HTMLElement>(null);

  useLayoutEffect(() => {
    const main = mainRef.current;
    if (!main) return;
    clampPageScroll(main);
    // WebKit applique parfois l'ancre de défilement après cette passe.
    const frame = requestAnimationFrame(() => clampPageScroll(main));
    return () => cancelAnimationFrame(frame);
  });

  return (
    <div className="flex h-full min-h-0 overflow-hidden bg-bg text-fg">
      <Sidebar />
      <main ref={mainRef} className="min-h-0 min-w-0 flex-1 overflow-auto [overflow-anchor:none]">
        {children}
      </main>
    </div>
  );
}
