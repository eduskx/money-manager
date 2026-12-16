import type { Metadata } from "next";

import { ComponentGallery } from "./ComponentGallery";

// Internal preview of the design system's base components. Public on purpose
// (so it works on Vercel previews without a database), but it shows only
// sample data and is kept out of search engines.
export const metadata: Metadata = {
  title: "Design-System · Monatsblick",
  robots: { index: false, follow: false },
};

export default function DesignPage() {
  return <ComponentGallery />;
}
