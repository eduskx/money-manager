import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import "./globals.css";
import { DEFAULT_PALETTE, paletteAttr } from "@/lib/palette";
import { OfflineNotice } from "@/components/OfflineNotice";
import { InlineScript } from "@/components/InlineScript";
import { patternInitScript } from "@/lib/patterns";
import { THEME_COLOR_DARK, THEME_COLOR_LIGHT } from "@/lib/theme-color";
import { MONTH_BASIS_INIT_SCRIPT } from "@/lib/month-basis-hint";

export const metadata: Metadata = {
  title: "Monatsblick",
  description: "Behalte deine Finanzen im Blick.",
  appleWebApp: { title: "Monatsblick", statusBarStyle: "default" },
};

// Browser and status bar color follow the default world's canvas
// (Morgen light, Abend dark), so the app chrome blends into the page.
// viewport-fit=cover lets Android Chrome (135+) and iOS draw the page behind
// the gesture bar / home indicator, so that bar stays transparent. Fixed
// bottom UI (tab bar, sheets) pads itself with env(safe-area-inset-bottom).
export const viewport: Viewport = {
  viewportFit: "cover",
  // Light by default. For anyone who picked dark, themeInitScript puts a dark
  // tag in front of this one (the first matching tag wins). It does not edit
  // this tag: React would re-add it after hydration.
  themeColor: THEME_COLOR_LIGHT,
};

// Läuft synchron beim Parsen der Seite – also VOR dem ersten Paint, damit beim
// Laden nichts von hell nach dunkel (oder umgekehrt) umspringt.
//
// Regel für hell/dunkel: Wer selbst umgeschaltet hat, bekommt seine Wahl
// (sie steht in localStorage). Wer nie umgeschaltet hat, sieht HELL, nicht
// die Systemeinstellung (Edu, 2026-12-17: der erste Eindruck ist Morgen).
//
// Also nur ein Fall: "dark" -> dunkel, alles andere -> hell. Die Farbe der
// Browser-Leiste (meta theme-color) zieht mit, siehe viewport oben.
//
// Warum localStorage und nicht die DB wie bei der Farbwelt? Hell/Dunkel hängt
// am Gerät (Handy abends dunkel, Arbeitsrechner hell), die Farbwelt am
// Geschmack. Deshalb lebt es dort, wo das Gerät ist.
// Inter, zur Build-Zeit heruntergeladen und selbst gehostet (keine Anfrage an
// Google im Browser). Nur als CSS-Variable registriert: Die neuen Bausteine
// nutzen sie über `font-ui`, der Rest der App bleibt bis zur neuen App-Shell
// (Session 6) bei der Systemschrift.
const inter = Inter({
  subsets: ["latin"],
  display: "swap",
  variable: "--font-inter",
});

const themeInitScript = `(function(){try{if(localStorage.getItem("theme")==="dark"){document.documentElement.classList.add("dark");var m=document.createElement("meta");m.name="theme-color";m.content="${THEME_COLOR_DARK}";document.head.prepend(m)}}catch(e){}})()`;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  // No session read here on purpose: it would make every page dynamic, the
  // static /login and /register included. Everyone starts with the default
  // color world; the dashboard layout swaps in the user's own (PaletteSync).
  //
  // suppressHydrationWarning: data-palette, data-pattern and the "dark" class are changed
  // by inline scripts before React hydrates.
  return (
    <html
      lang="de"
      className={`${inter.variable} h-full antialiased`}
      data-palette={paletteAttr(DEFAULT_PALETTE)}
      suppressHydrationWarning
    >
      <head>
        <InlineScript html={themeInitScript} />
        <InlineScript html={patternInitScript} />
        <InlineScript html={MONTH_BASIS_INIT_SCRIPT} />
      </head>
      <body className="min-h-full flex flex-col font-sans">
        {children}
        <OfflineNotice />
      </body>
    </html>
  );
}
