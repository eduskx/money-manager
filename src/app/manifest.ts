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
    theme_color: "#3f7f72",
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
