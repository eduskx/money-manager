import type { MetadataRoute } from "next";

// Web app manifest: makes Monatsblick installable as a PWA.
//
// The icon is the "Money Bunny" (white bunny with a euro coin on the Morgen
// accent petrol). public/icons/money-bunny.svg is the master; the PNGs are
// rendered from it. The maskable PNG shrinks the art into the 80 % safe zone,
// because Android crops maskable icons to a circle or squircle.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Monatsblick",
    short_name: "Monatsblick",
    description: "Behalte deine Finanzen im Blick.",
    lang: "de",
    start_url: "/dashboard",
    scope: "/",
    display: "standalone",
    background_color: "#f7f4ee",
    // Android colors the system bars of the installed app with theme_color
    // (the gesture bar was solid petrol). The Morgen canvas blends in; where
    // Chrome draws edge to edge (viewport-fit=cover in the root layout) the
    // page itself shows behind the bar. A manifest cannot switch per light or
    // dark mode, the <meta name="theme-color"> pair in layout.tsx does that
    // for the status bar.
    theme_color: "#f7f4ee",
    icons: [
      {
        src: "/icons/money-bunny.svg",
        sizes: "any",
        type: "image/svg+xml",
        purpose: "any",
      },
      {
        src: "/icons/icon-192.png",
        sizes: "192x192",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icons/icon-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icons/icon-maskable-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}
