"use client";

import { useActionState, useState, type ReactNode } from "react";

import { AccountInviteSheet } from "@/components/account/AccountInviteSheet";
import { PasskeysSheet } from "@/components/account/PasskeysSheet";
import { PasswordSheet } from "@/components/account/PasswordSheet";
import { RecoveryCodesSheet } from "@/components/account/RecoveryCodesSheet";
import { ConfirmSubmit } from "@/components/ConfirmSubmit";
import { SubmitButton } from "@/components/SubmitButton";
import {
  IconChevronRight,
  IconLock,
  IconMail,
  IconNote,
  IconPasskey,
  IconUser,
  IconUserPlus,
} from "@/components/icons";
import { tile } from "@/components/styles";
import { Button, buttonClasses, cx, focusRing, Sheet, TextField } from "@/components/ui";
import type { AccountSecurity } from "@/lib/account-security";
import type { AccountInviteView } from "@/lib/account-invites";
import {
  deleteAccount,
  logout,
  updateEmail,
  updateProfileName,
  type ProfileFormState,
} from "@/lib/actions";
import { RECOVERY_CODE_COUNT } from "@/lib/recovery-code-format";

type Open = "name" | "email" | "passkeys" | "codes" | "password" | "invite" | "delete" | null;

/**
 * Einstellungen > Konto as a list (Edu's pick A, 2026-12-23): one row per
 * thing, each opens a sheet. `security` null = guest, who has a name only.
 */
export function ProfileSettings({
  name,
  email,
  security,
  invites = null,
  guestExpiresAt = null,
  passwordChanged = false,
}: {
  name: string;
  email: string;
  security: AccountSecurity | null;
  invites?: AccountInviteView[] | null; // null = may not invite
  guestExpiresAt?: string | null; // schon formatiert – der Server kennt die Zeitzone
  passwordChanged?: boolean; // just changed, see PASSWORD_CHANGED_HREF
}) {
  const [open, setOpen] = useState<Open>(null);
  const close = () => setOpen(null);

  return (
    <div>
      {passwordChanged && (
        <p role="status" className="mb-4 rounded-tile bg-positive/12 px-4 py-3 text-callout text-ink">
          Passwort geändert. Alle anderen Geräte sind jetzt abgemeldet.
        </p>
      )}

      {/* Gast-Hinweis: sagt, was gilt, und bietet den Ausweg an. Steht ganz
          oben, weil es die wichtigste Information auf dieser Seite ist. */}
      {!security && (
        <section className={tile}>
          <h2 className="text-lg font-medium text-ink">Du bist als Gast hier</h2>
          <p className="mt-1 text-sm text-muted">
            Alles, was du siehst, sind Beispieldaten. Ändere sie ruhig, du
            kannst nichts kaputt machen.
            {guestExpiresAt
              ? ` Dieses Gast-Konto wird am ${guestExpiresAt} automatisch gelöscht.`
              : ""}{" "}
            Ein eigenes Konto bekommst du über einen Einladungslink.
          </p>
        </section>
      )}

      <Group title="Profil">
        <Row icon={<IconUser className="h-6 w-6" />} label="Name" value={name || "Noch keiner"} onOpen={() => setOpen("name")} />
        {security && (
          <Row icon={<IconMail className="h-6 w-6" />} label="E-Mail" value={email} onOpen={() => setOpen("email")} />
        )}
      </Group>

      {security && (
        <Group title="Sicherheit">
          <Row
            icon={<IconPasskey className="h-6 w-6" />}
            label="Passkeys"
            value={passkeysText(security)}
            onOpen={() => setOpen("passkeys")}
          />
          <Row
            icon={<IconNote className="h-6 w-6" />}
            label="Wiederherstellungscodes"
            value={security.codesLeft > 0 ? `${security.codesLeft} von ${RECOVERY_CODE_COUNT} übrig` : "Noch keine"}
            onOpen={() => setOpen("codes")}
          />
          <Row
            icon={<IconLock className="h-6 w-6" />}
            label="Passwort"
            value={security.passwordChanged ? `Geändert am ${security.passwordChanged}` : "Ändern"}
            onOpen={() => setOpen("password")}
          />
        </Group>
      )}

      {invites && (
        <Group title="Einladen">
          <Row
            icon={<IconUserPlus className="h-6 w-6" />}
            label="Zu Monatsblick einladen"
            value="Eigenes Konto per Link"
            onOpen={() => setOpen("invite")}
          />
        </Group>
      )}

      <form action={logout} className="mt-6">
        <SubmitButton className={buttonClasses({ variant: "outline", block: true })}>Abmelden</SubmitButton>
      </form>
      {security && (
        <Button
          variant="ghost"
          block
          className="mt-2 text-red-700! dark:text-red-400!"
          aria-haspopup="dialog"
          onClick={() => setOpen("delete")}
        >
          Konto löschen
        </Button>
      )}

      <Sheet open={open === "name"} onClose={close} title="Name">
        {open === "name" && <NameForm name={name} onDone={close} />}
      </Sheet>
      {security && (
        <>
          <Sheet open={open === "email"} onClose={close} title="E-Mail-Adresse">
            {open === "email" && <EmailForm email={email} onDone={close} />}
          </Sheet>
          <PasskeysSheet open={open === "passkeys"} onClose={close} passkeys={security.passkeys} bankConnected={security.bankConnected} email={email} />
          <RecoveryCodesSheet open={open === "codes"} onClose={close} codesLeft={security.codesLeft} email={email} />
          <PasswordSheet open={open === "password"} onClose={close} hasPasskey={security.passkeys.length > 0} />
          {invites && <AccountInviteSheet open={open === "invite"} onClose={close} invites={invites} />}
          <Sheet open={open === "delete"} onClose={close} title="Konto löschen">
            {open === "delete" && <DeleteForm />}
          </Sheet>
        </>
      )}
    </div>
  );
}

function passkeysText({ passkeys }: AccountSecurity): string {
  if (passkeys.length === 0) return "Noch keiner";
  const names = passkeys.map((p) => p.name).join(", ");
  return passkeys.length === 1 ? names : `${passkeys.length} Geräte: ${names}`;
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-5 first:mt-0">
      <h2 className="mx-1 mb-2 text-caption font-bold uppercase tracking-[0.09em] text-muted">{title}</h2>
      <ul className="rounded-card bg-surface px-4 text-ink">{children}</ul>
    </section>
  );
}

function Row({
  icon,
  label,
  value,
  onOpen,
}: {
  icon: ReactNode;
  label: string;
  value: string;
  onOpen: () => void;
}) {
  return (
    <li className="border-line not-first:border-t">
      <button
        type="button"
        aria-haspopup="dialog"
        onClick={onOpen}
        className={cx(
          "-mx-2 flex min-h-16 w-[calc(100%+1rem)] items-center gap-3 rounded-tile px-2 py-2 text-left",
          "transition-colors duration-(--motion-fast) ease-standard hover:bg-sunken",
          focusRing,
        )}
      >
        <span className="shrink-0 text-accent">{icon}</span>
        <span className="min-w-0 flex-1">
          <span className="block text-body font-semibold">{label}</span>
          <span className="block truncate text-callout text-muted">{value}</span>
        </span>
        <IconChevronRight className="h-5 w-5 shrink-0 text-faint" />
      </button>
    </li>
  );
}

/** useActionState that also reports success, which closes the sheet. */
function useSheetForm(
  save: (prev: ProfileFormState, data: FormData) => Promise<ProfileFormState>,
  onDone: () => void,
) {
  return useActionState(async (prev: ProfileFormState, data: FormData) => {
    const result = await save(prev, data);
    if (result?.ok) onDone();
    return result ?? {};
  }, {} as ProfileFormState);
}

function NameForm({ name, onDone }: { name: string; onDone: () => void }) {
  const [state, action, pending] = useSheetForm(updateProfileName, onDone);
  const [value, setValue] = useState(name);
  return (
    <form action={action} className="space-y-4">
      <TextField
        label="Name"
        name="name"
        required
        maxLength={80}
        autoComplete="name"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        error={state.error}
      />
      <Button type="submit" block disabled={pending}>
        {pending ? "Wird gespeichert …" : "Speichern"}
      </Button>
    </form>
  );
}

function EmailForm({ email, onDone }: { email: string; onDone: () => void }) {
  const [state, action, pending] = useSheetForm(updateEmail, onDone);
  const [value, setValue] = useState(email);
  return (
    <form action={action} className="space-y-4">
      <p className="text-body text-muted">
        Die neue Adresse gilt sofort, auch beim Anmelden. Eine Bestätigungs-Mail bekommst du nicht.
      </p>
      <TextField
        label="Neue E-Mail-Adresse"
        name="email"
        type="email"
        required
        autoComplete="email"
        value={value}
        onChange={(e) => setValue(e.target.value)}
      />
      <TextField
        label="Aktuelles Passwort"
        name="password"
        type="password"
        required
        autoComplete="current-password"
        error={state.error}
      />
      <Button type="submit" block disabled={pending}>
        {pending ? "Wird geändert …" : "E-Mail ändern"}
      </Button>
    </form>
  );
}

function DeleteForm() {
  const [state, action, pending] = useActionState(deleteAccount, {} as ProfileFormState);
  return (
    <form action={action} className="space-y-4">
      <p className="text-body text-muted">
        Damit löschst du dein Konto mit allen Monaten, Einträgen und Sparkonten. Das lässt sich nicht
        rückgängig machen.
      </p>
      <TextField
        label="Passwort"
        name="password"
        type="password"
        required
        autoComplete="current-password"
        error={state.error}
      />
      <ConfirmSubmit
        confirm={{ title: "Konto wirklich löschen?", text: "Alle deine Daten gehen verloren.", action: "Konto löschen" }}
        className={buttonClasses({ block: true, className: "bg-red-700! text-white! hover:bg-red-800!" })}
      >
        {pending ? "Wird gelöscht …" : "Konto löschen"}
      </ConfirmSubmit>
    </form>
  );
}
