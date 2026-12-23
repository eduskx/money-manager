"use client";

import { useState } from "react";

import { createInstallment } from "@/lib/installment-actions";
import type { InstallmentColumn } from "@/lib/installment-plans";
import type { YearMonth } from "@/lib/installments";
import { Button, Sheet, Toast, useToast } from "@/components/ui";

import { InstallmentForm } from "./InstallmentForm";

/** "+ Neue Rate" at the top of the Raten page. */
export function NewInstallmentButton({ month, columns }: { month: YearMonth; columns: InstallmentColumn[] }) {
  const [open, setOpen] = useState(false);
  const toast = useToast();
  return (
    <>
      <Button size="sm" onClick={() => setOpen(true)}>
        + Neue Rate
      </Button>
      <Sheet open={open} onClose={() => setOpen(false)} title="Neue Rate">
        {open && (
          <InstallmentForm
            month={month}
            columns={columns}
            onSave={createInstallment}
            onSaved={({ label }) => {
              setOpen(false);
              toast.show({ text: `${label} angelegt` });
            }}
          />
        )}
      </Sheet>
      <Toast message={toast.message} onDismiss={toast.hide} />
    </>
  );
}
