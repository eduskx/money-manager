"use client";

import { useId, useState, type ReactNode } from "react";

import { IconCopy, IconShare } from "@/components/icons";
import { Button } from "@/components/ui";

/** A fresh invite link: share or copy it. Render it only after the action has
 *  answered, so always in the browser. */
export function InviteLink({
  link,
  label,
  shareTitle,
  onAgain,
  children,
}: {
  link: string;
  label: string;
  shareTitle: string;
  onAgain: () => void;
  children: ReactNode;
}) {
  const id = useId();
  const [copied, setCopied] = useState(false);
  const canShare = typeof navigator.share === "function";
  return (
    <div className="font-ui">
      <p className="mx-1 text-callout text-muted">{children}</p>
      <label htmlFor={id} className="mx-1 mt-4 block text-caption font-semibold text-muted">
        {label}
      </label>
      <input
        id={id}
        readOnly
        value={link}
        onFocus={(e) => e.currentTarget.select()}
        className="mt-1.5 min-h-12 w-full rounded-field border border-line bg-sunken px-3.5 text-callout text-ink"
      />
      <div className="mt-3 flex gap-2">
        {canShare && (
          <Button
            className="flex-1"
            onClick={() => navigator.share({ title: shareTitle, url: link }).catch(() => {})}
          >
            <IconShare /> Teilen
          </Button>
        )}
        <Button
          variant={canShare ? "outline" : "primary"}
          className="flex-1"
          onClick={() => navigator.clipboard.writeText(link).then(() => setCopied(true), () => setCopied(false))}
        >
          <IconCopy /> {copied ? "Kopiert" : "Kopieren"}
        </Button>
      </div>
      <p role="status" className="sr-only">
        {copied ? "Link kopiert" : ""}
      </p>
      <Button variant="ghost" block className="mt-2" onClick={onAgain}>
        Weiteren Link erstellen
      </Button>
    </div>
  );
}
