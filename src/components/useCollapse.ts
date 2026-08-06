"use client";

import { useCallback, useState, useSyncExternalStore } from "react";

// Gemeinsame Klapp-Logik für alle Blöcke. Ein Ort dafür, damit sich
// CollapsibleBlock, BudgetColumn und TagesgeldBlockCard exakt gleich verhalten.
//
// Der Zustand liegt AUF DEM GERÄT (localStorage), nicht mehr am Nutzer in der
// DB. Gleiche Überlegung wie bei Hell/Dunkel: Ob ein Block eingeklappt ist,
// hängt am Gerät und am Moment – nicht am Konto. Kein DB-Zugriff, keine
// Server-Action, kein Netz; das Umschalten ist damit sofort und offline.
//
// Gespeichert wird nur der EINGEKLAPPTE Zustand (ein Schlüssel unter dem Prefix,
// Wert "1"). Offen ist der Normalfall und braucht keinen Eintrag – so bleibt
// „nie angefasst" gleichbedeutend mit „offen", genau wie zuvor in der DB.
const PREFIX = "collapse:";

// useSyncExternalStore braucht eine „subscribe"-Funktion: React ruft sie auf,
// um sich über Änderungen benachrichtigen zu lassen. Zwei Quellen können den
// Wert ändern:
//   1. ein Klick in DIESEM Tab -> `notify()` unten (das native "storage"-Event
//      feuert bewusst NUR in anderen Tabs, nie im auslösenden),
//   2. ein Klick in einem ANDEREN Tab -> das "storage"-Event.
// Beides muss ein Re-Render auslösen, damit der Pfeil überall stimmt.
const listeners = new Set<() => void>();

function subscribe(onStoreChange: () => void) {
  listeners.add(onStoreChange);
  window.addEventListener("storage", onStoreChange);
  return () => {
    listeners.delete(onStoreChange);
    window.removeEventListener("storage", onStoreChange);
  };
}

function notify() {
  for (const l of listeners) l();
}

export function useCollapse(blockKey: string, defaultOpen = true) {
  // Der offene/eingeklappte Zustand kommt DIREKT aus localStorage.
  // useSyncExternalStore ist Reacts Werkzeug genau dafür:
  //   - getSnapshot (2. Arg) liefert den Wert im Browser,
  //   - getServerSnapshot (3. Arg) den Wert beim Server-Rendern (dort gibt es
  //     kein localStorage -> `defaultOpen`).
  // React rendert bei der Hydration zuerst den Server-Wert (deshalb KEINE
  // Hydration-Diskrepanz) und zieht den Client-Wert unmittelbar danach nach.
  // "1" = eingeklappt; alles andere (auch: nichts gespeichert) = offen.
  const open = useSyncExternalStore(
    subscribe,
    () =>
      blockKey ? localStorage.getItem(PREFIX + blockKey) !== "1" : defaultOpen,
    () => defaultOpen,
  );

  // Die Auf-/Zuklapp-Animation soll beim LADEN nicht spielen: Ein Block, der
  // eingeklappt gespeichert ist, soll gleich eingeklappt dastehen, nicht sichtbar
  // hereinklappen. Deshalb bleiben die Transitions aus, bis der Nutzer diesen
  // Block das erste Mal selbst anfasst (`ready`). Ab dann – und bei jedem
  // weiteren Klick – animiert es wie gewohnt. Beim nächsten Laden ist `ready`
  // wieder false, die Startlage steht also erneut ohne Animation da.
  const [ready, setReady] = useState(false);

  const toggle = useCallback(() => {
    // Nicht-klappbare Blöcke (Einnahmen/Abzüge) laufen mit leerem Schlüssel mit –
    // ihr Pfeil steckt im umschließenden CollapsibleBlock. Nichts zu tun.
    if (!blockKey) return;

    if (localStorage.getItem(PREFIX + blockKey) === "1") {
      localStorage.removeItem(PREFIX + blockKey);
    } else {
      localStorage.setItem(PREFIX + blockKey, "1");
    }
    setReady(true);
    notify();
  }, [blockKey]);

  return { open, toggle, ready };
}
