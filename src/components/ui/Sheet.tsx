"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";

import { cx } from "./cx";

type SheetProps = {
  open: boolean;
  onClose: () => void;
  /** Visible heading; also the dialog's accessible name. */
  title: string;
  /** Hide the heading visually (still announced), e.g. for the add sheet. */
  hideTitle?: boolean;
  children: ReactNode;
  className?: string;
};

/**
 * Bottom sheet on top of the native <dialog>. showModal() gives us focus
 * trapping, Escape to close, the inert background and the top layer for free,
 * so no portal and no focus-trap library are needed.
 * A tap on the dimmed backdrop closes it as well.
 */
export function Sheet({ open, onClose, title, hideTitle = false, children, className }: SheetProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onClose={onClose}
      onCancel={(e) => {
        // Escape: let the parent decide by closing through state.
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        // The dialog element itself only receives clicks on the backdrop.
        if (e.target === e.currentTarget) onClose();
      }}
      className={cx(
        "fixed inset-x-0 bottom-0 top-auto m-0 mx-auto w-full max-w-lg max-h-[90dvh] overflow-y-auto",
        "rounded-t-sheet bg-surface px-5 pt-2.5 pb-[max(2rem,env(safe-area-inset-bottom))] font-ui text-ink",
        "backdrop:bg-black/50 open:animate-sheet-in backdrop:animate-fade-in",
        className,
      )}
    >
      <div aria-hidden className="mx-auto mb-3.5 h-[5px] w-10 rounded-full bg-line" />
      <h2 id={titleId} className={cx("mx-1 mb-2.5 text-xl font-extrabold", hideTitle && "sr-only")}>
        {title}
      </h2>
      {children}
    </dialog>
  );
}
