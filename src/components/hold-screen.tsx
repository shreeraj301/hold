import { useEffect, useRef } from "react";
import { createGame } from "@/game/engine";
import layout from "@/game/field.html?raw";
import styles from "@/game/field.css?inline";

// Keep the board's coordinate system, dialogs and controls isolated from
// Tailwind's preflight. Fonts and local records stay on the app's origin.
export function HoldScreen() {
  const host = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const element = host.current;
    if (!element) return;
    const root = element.shadowRoot ?? element.attachShadow({ mode: "open" });
    const sheet = document.createElement("style");
    sheet.textContent = styles;
    const field = document.createElement("div");
    field.className = "field-app menu";
    field.innerHTML = layout;
    root.replaceChildren(sheet, field);

    const game = createGame(field);
    return () => {
      game.destroy();
      root.replaceChildren();
    };
  }, []);

  return <div ref={host} className="min-h-dvh" />;
}
