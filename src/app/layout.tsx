import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import "./globals.css";
import { DEFAULT_PALETTE, paletteAttr } from "@/lib/palette";
import { InlineScript } from "@/components/InlineScript";
import { patternInitScript } from "@/lib/patterns";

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
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f7f4ee" },
    { media: "(prefers-color-scheme: dark)", color: "#1c2128" },
  ],
};

// Läuft synchron beim Parsen der Seite – also VOR dem ersten Paint, damit beim
// Laden nichts von hell nach dunkel (oder umgekehrt) umspringt.
//
// Regel für hell/dunkel – dieselbe wie bei der Farbwelt, nur woanders
// gespeichert: Wer selbst umgeschaltet hat, bekommt seine Wahl (sie steht in
// localStorage). Wer nie umgeschaltet hat, folgt der Systemeinstellung.
//
// Deshalb die drei Fälle: "dark" -> dunkel, "light" -> hell, nichts -> das,
// was das Betriebssystem sagt.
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

const themeInitScript = `(function(){try{var t=localStorage.getItem("theme");var d=t==="dark"||(t!=="light"&&window.matchMedia("(prefers-color-scheme: dark)").matches);document.documentElement.classList.toggle("dark",d);}catch(e){}})()`;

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
      </head>
      <body className="min-h-full flex flex-col font-sans">{children}</body>
    </html>
  );
}
