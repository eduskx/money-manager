@AGENTS.md

# Money Manager — Projektkontext

Persönliche Finanz-Tracking-App. Herzensprojekt des Nutzers, der damit auch
**TypeScript lernen** möchte (kommt von React/Next.js). Antworten & Kommentare
auf **Deutsch**. Erklärend, nicht nur abliefern — der Nutzer will verstehen.

Die App bildet das Excel-Budget des Nutzers ab: pro Monat **Einnahmen**, frei
benennbare **Ausgaben-Spalten** und ein **Saldo** („was bleibt"), dazu eine
**Vorlage** als Grundlage für neue Monate und **Sparkonten** für Rücklagen.

## Stack

- Next.js 16 (App Router, `proxy.ts` statt `middleware.ts`), TypeScript
- Prisma 6 + PostgreSQL (Supabase, Frankfurt; bis 16.12.2026 Neon). **Bewusst Prisma 6**, nicht 7 (7 verlangt
  Driver-Adapter-Config, für den Einstieg zu komplex).
- Auth.js v5 (NextAuth), Credentials-Provider (E-Mail/Passwort), JWT-Sessions.
- Tailwind CSS v4 (klassenbasierter Dark-Mode via `@custom-variant`).

## Umgebung & Verifikation — WICHTIG

- **Verifikation = `npm run lint` + `npm run typecheck` + `npm test` +
  `npm run test:db` + `npm run build`.** Alles muss grün sein. Dieselben
  Schritte laufen in der CI (`.github/workflows/ci.yml`) bei jedem PR und
  jedem Push auf `main`, ohne Secrets. Für `test:db` startet die CI einen
  Wegwerf-Postgres (Service-Container).
- **DB-Integrationstests (`*.db.test.ts`, `npm run test:db`)** laufen gegen
  eine echte, leere Datenbank aus `TEST_DATABASE_URL` (nie `DATABASE_URL`;
  ohne die Variable bricht der Lauf ab). Vorher wendet `prisma migrate
  deploy` alle Migrationen an, die Tests leeren die Tabellen. Server-Actions
  laufen unverändert, nur `@/auth` und die Next-Helfer sind gemockt.
  `household.db.test.ts` beweist die Haushalts-Autorisierung,
  `action-access.db.test.ts` calls the newer actions with foreign ids (a new
  action that takes an id gets a line there). Lokal z. B.
  `TEST_DATABASE_URL=postgresql://postgres@localhost:5432/mmtest npm run test:db`.
- **Tests:** Vitest, Dateien `src/**/*.test.ts` neben dem Code. Abgedeckt sind
  die reine Logik: Formel-Parser (`calc.test.ts`) und Übertrags-Kette
  (`month.test.ts`, mockt `@/lib/prisma`). Neue Geschäftslogik bekommt Tests.
  `typecheck` ruft vorher `next typegen` auf (`next-env.d.ts` ist gitignored).
- **Live-Klicktest geht über den Gast-Login.** Echte Konten brauchen ein
  Passwort (gibt der Assistent nicht ein), der Knopf „Als Gast anmelden" aber
  nicht — darüber kann der Assistent das Dashboard selbst öffnen und prüfen (so
  wurde der Swatch-Bug gefunden). Konto-Spezifisches testet weiterhin der Nutzer.
- **Not below Next 16.5:** in 16.2 (tested up to 16.2.12, production build)
  the refresh after a server action sometimes hung until the next
  interaction, so a new entry stayed invisible although it was saved.
- **`prisma generate` scheitert mit `EPERM`, solange `next dev` läuft** (die
  Engine-DLL ist gesperrt). Die TS-Typen werden trotzdem erneuert, deshalb
  laufen `lint`/`build` weiter — aber der **laufende Dev-Server behält den alten
  Client im Speicher**. Symptom: `prisma.<model> is undefined` zur Laufzeit.
  Lösung: Dev-Server stoppen → `npx prisma migrate dev` → neu starten.
- **Turbopack-Dev cached CSS per Inhalts-Hash.** Neue *handgeschriebene* Regeln
  in `globals.css` (keine Tailwind-Utilities) übernimmt der laufende Dev-Server
  manchmal nicht — HMR greift nicht, und `touch` hilft nicht (gleicher Inhalt →
  gleicher Hash → Cache-Treffer). `lint`/`build` sind trotzdem grün, weil der
  Build sauber neu kompiliert. Lösung: Dev-Server neu starten. So verschwand der
  „Vorschau-Punkte zeigen nichts"-Bug.
- **Nach dem Löschen von Routen `.next` leeren**, sonst schlägt der Typecheck
  mit veralteten generierten Typen fehl.
- Aus manchen Sessions ist `neon.tech` per Egress-Policy geblockt → dort keine
  Migrationen. **Migrationen werden deshalb von Hand geschrieben** (offline mit
  `npx prisma migrate diff --from-empty --to-schema-datamodel … --script` als
  Vorlage für exakte Namen).
- **Prod und Preview migrieren sich selbst.** `vercel.json` ruft
  `scripts/vercel-build.sh` auf: `prisma generate` → `next build` → **bei
  `VERCEL_ENV=production` oder `preview`** `prisma migrate deploy` (über `DIRECT_URL`, nicht den Pooler). Erst bauen,
  dann migrieren: Bricht der Build, bleibt die DB unberührt; bricht die
  Migration, bricht der Deploy und Vercel serviert weiter den alten Stand.
  Eine Migration geht also mit dem **Merge nach `main`** live, nicht vorher.
- **Backup / restore (`npm run db:backup`, `npm run db:restore`).** Backup reads
  `DATABASE_URL` in ONE read-only REPEATABLE READ transaction and writes
  `backups/<timestamp>/` (git-ignored): one CSV per table (Postgres COPY CSV
  dialect, unquoted empty = NULL), `manifest.json` (row counts, restore order,
  latest migration) and, if `pg_dump` is installed, `database.dump`. Tables and
  columns are introspected, so new models need no script change. Restore writes
  ONLY to `RESTORE_DATABASE_URL`, requires the same migration and empty tables,
  and runs in one transaction. Never commit or upload backups (public repo).
- **Previews haben eine eigene Datenbank**: Supabase-Projekt
  `monatsblick-preview` (Frankfurt), Vercel-Env-Vars `DATABASE_URL`,
  `DIRECT_URL`, `AUTH_SECRET` nur mit Target *Preview*. Nur Testdaten (Gast-
  Login legt sie an). Alle Branches teilen sie: Eine Migration aus einem
  ungemergten Branch landet dort sofort. Bei Konflikten die Preview-DB leeren.
  **Nie** ein Env-Var mit Target Preview auf die Prod-DB zeigen lassen.
  Passiert am 16.12.2026 beim Supabase-Umzug: Ein Preview-Deploy hat die
  Haushalts-Migration auf Prod angewendet (zum Glück additiv). Nach jeder
  Änderung an den DB-Env-Vars prüfen, in welcher DB `_prisma_migrations`
  nach dem nächsten Preview-Deploy wächst.
- **Supabase-Verbindung für Prisma:** eigene Rolle `prisma` (nicht
  `postgres`), angelegt mit `scripts/supabase-setup.sql`. Pooler-Host
  `aws-0-eu-central-1.pooler.supabase.com` (`aws-1-…` meldet „tenant not
  found"). `DATABASE_URL` = Transaction-Pooler Port 6543 mit
  `?pgbouncer=true&connection_limit=1` (sonst „prepared statement already
  exists"), `DIRECT_URL` = Session-Pooler Port 5432 (die direkte
  `db.<ref>.supabase.co`-Adresse ist nur IPv6, Vercel-Builds und GitHub
  Actions sind IPv4). Die Data-API-Rollen `anon`/`authenticated` haben auf
  `public` keine Rechte (`revoke all on schema public`): Die App spricht nur
  über Prisma mit der DB, und ohne das wären die Tabellen über die
  öffentliche REST-API lesbar.
- **Rückweg Supabase → Neon (bis ca. 30.12.2026 möglich):** Production lief bis
  16.12.2026 auf Neon (PostgreSQL 18); die Neon-DB bleibt 2 Wochen unverändert
  als Fallback. Rückgängig machen = in Vercel die beiden Production-Env-Vars
  `DATABASE_URL` und `DIRECT_URL` wieder auf die alten Neon-Werte setzen (Edu
  hat sie in einer Notiz) und neu deployen. Achtung: Was danach auf Supabase
  geschrieben wurde, ist auf Neon nicht vorhanden. Merkhilfe Ports:
  `DATABASE_URL` = **6543** (Transaction-Pooler), `DIRECT_URL` = **5432**
  (Session-Pooler).
- **`/api/health`** (öffentlich, keine Nutzerdaten): ein `SELECT 1`, meldet
  Kaltstart der Function und DB-Laufzeit. Ziel des **Keepalive**
  (`.github/workflows/keepalive.yml`, alle 6 h; Supabase Free pausiert nach
  7 Tagen Inaktivität) und der manuellen **Latency probe**.
- **Migrationen abwärtskompatibel schreiben** (expand/contract): Zwischen
  Migration und Umschalten auf den neuen Build läuft kurz der alte Code gegen
  das neue Schema. Spalten erst hinzufügen, später in einem eigenen PR
  entfernen. Destruktive Schritte (DROP, Datenumbau) im PR ausdrücklich nennen.

## Datenmodell (`prisma/schema.prisma`)

```
User ── Membership {role} ── Household ─┬─ Month ─┬─ Entry ── (columnId) ── ExpenseColumn
                                        │         └─ ExpenseColumn
                                        ├─ Transaction ── (monthId, columnId, ruleId)
                                        ├─ CategoryRule
                                        └─ SavingsAccount ── TagesgeldBlock ── TagesgeldEntry
```

- **`Household`** besitzt Monate, Vorlage und Sparkonten (seit Session 3,
  Migration `20261216170000_households`). **`Membership`** verbindet User und
  Haushalt mit `role ∈ {OWNER, EDITOR, VIEWER}` (Rangfolge, `hasRole` in
  `household-roles.ts`). Jeder User hat einen **persönlichen Haushalt** mit
  fester ID `hh_<userId>` (Membership `mb_<userId>` aus der Migration), den
  `ensurePersonalHousehold` bei Bedarf atomar anlegt (`createMany` +
  `skipDuplicates`, NICHT `upsert`, das ist nicht atomar).
- **Aktiver Haushalt** = `getActiveHousehold(userId)` (`src/lib/household.ts`,
  React-`cache`): `User.activeHouseholdId` (der Umschalter, liegt am Konto,
  nicht am Gerät), aber nur bei gültiger Mitgliedschaft, sonst die älteste.
  Seiten laden alles über `household.id`.
- **Einladungen (Session 4)**: `HouseholdInvite` speichert nur den
  **SHA-256-Hash** des Tokens (32 Zufallsbytes, base64url, 43 Zeichen),
  einmalig (`acceptedAt`, Verbrauch per bedingtem `updateMany`), 7 Tage
  gültig, widerrufbar. Rolle nur EDITOR/VIEWER. Nur OWNER lädt ein, ändert
  Rollen, entfernt, benennt um, löscht. Gäste können weder einladen noch
  annehmen. Wer schon Mitglied ist, verbraucht den Link nicht. Link:
  `/einladung/<token>`; Login/Register leiten über `next` zurück
  (`safeNextPath` in `invite-path.ts`, nur eigene Pfade, kein Open Redirect). Actions in
  `src/lib/household-actions.ts`, Regeln in `src/lib/invites.ts`.
- **Name on screen** (Edu's pick A, 2026-12-23, `household-names.ts` pure): a
  personal household is stored as „Persönlich" and only its own person sees
  that; everybody else, also on the invite page, sees „Haushalt von ‹Name›".
  A chosen name is the same for all. Never render `household.name` directly,
  use `householdDisplayName`.
- **UI dazu** (`src/components/household/`): `HouseholdTitle` +
  `HouseholdSwitcher` (Titel mit Avataren, Sheet „Haushalt wählen" wie
  Prototyp C), `InviteSheet` (Rolle wählen, Link teilen/kopieren),
  `MemberRoleSelect`, `HouseholdDangerZone`. **`ReadOnlyScope`** legt für
  VIEWER ein `<fieldset disabled>` um den Seiteninhalt: Der Browser sperrt
  damit alle Felder und Knöpfe darin auf einmal, ohne Prop durch jede Zeile
  (Nebenwirkung: auch Klapp-Knöpfe sind gesperrt). UI-Rollennamen deutsch:
  Inhaber / Bearbeiter / Betrachter (`ROLE_LABEL`).
- **Letzter Owner geht** (Austritt oder Konto löschen): Das dienstälteste
  Mitglied wird Owner, EDITOR vor VIEWER (`pickSuccessor`,
  `handOverOwnership`, mit Edu entschieden). Mitgliedschafts-Änderungen
  sperren die Haushaltszeile (`lockHousehold`, `FOR UPDATE`), damit zwei
  Owner sich nicht gleichzeitig gegenseitig herabstufen. Der letzte Owner
  kann sich nicht herabstufen; den eigenen letzten Haushalt kann man weder
  verlassen noch löschen.
- **`carryOver` liegt am Haushalt** (`Household.carryOver`), nicht mehr am User.
- **Legacy (expand/contract, später entfernen):** `Month.userId`,
  `SavingsAccount.userId` (nullbar, ohne FK, wird mit dem anlegenden User
  befüllt, damit ein Rollback die Daten findet), `User.carryOver` und der
  Trigger `legacy_fill_household_id` (füllt `householdId` für Inserts des
  alten Builds). Ein eigener Contract-PR entfernt alles vier.

- **`Month`** = ein Budget-Monat **oder die Vorlage** (`isTemplate`, dann
  `year/month = null`). Jeder Monat ist eine eigenständige Kopie: Eine
  Vorlage-Änderung wirkt **nicht** rückwirkend (kein Sync, kein `customized`-Flag
  mehr).
- **`Entry`**: `section ∈ {INCOME, EXPENSE, RUECKLAGE}`. Bei `EXPENSE` steht die
  konkrete Spalte in **`columnId`** (die Spalten sind KEIN Enum mehr).
  `amount Decimal(12,2)`, optional **`formula`** (siehe unten).
- **`ExpenseColumn`** `{ name, position, monthId, budgetLimit? }` — frei benennbar,
  für Nutzer unbegrenzt; **`MAX_EXPENSE_COLUMNS = 100`** (in `month.ts`)
  ist nur ein Missbrauchs-Deckel (wie bei Sparkonten, Edu 2026-12-19). Neue Vorlage startet mit
  EINER Spalte „Fixkosten".
- **`InstallmentPlan`** = one Rate of the household (label, amount, count, first
  month, due day, category by name or `fixed`); its entries point to it
  (`Entry.installmentId`). See "Raten" below.
- **`SavingsAccount`** `{ name, type, targetAmount?, position, userId }` — für Nutzer unbegrenzt;
  **`MAX_SAVINGS_ACCOUNTS = 100`** (in `tagesgeld.ts`) ist nur ein
  Missbrauchs-Deckel und wird nicht angezeigt. Das **letzte Konto lässt
  sich nicht löschen** (sonst wäre die Übersicht leer).
- **`SavingsAccount.type`** ∈ `TAGESGELD | DEPOT | GOAL` (Default
  TAGESGELD), gewählt beim Anlegen, später änderbar. Ändert nur Icon,
  Wörter (Depot/Sparziel: „Einzahlungen/Auszahlungen") und den Untertitel
  der Übersichtskachel, nie die Rechnung. `targetAmount` nur für GOAL.
- **`TagesgeldBlock`** `{ kind ∈ EINNAHMEN|AUSGABEN|ZURUECKGELEGT|CUSTOM }` —
  hängt am **Konto** (`accountId`), NICHT mehr am User.
- **`TagesgeldEntry`**: `year` nur bei EINNAHMEN/AUSGABEN gesetzt. Since S4
  also `date` (day of the movement; null for older year-only entries),
  `sourceEntryId` (unique, the plan reserve it came from, SetNull) and
  `fromBank` (booked by the app from a linked bank booking).
- **`Entry.savingsAccountId`** (RUECKLAGE only, SetNull): the savings account
  a plan reserve goes to. Copied by `buildCopy`; set via the chip in the
  Rücklagen sheet (`ReserveAccountChip`, `setReserveAccount`) for this month,
  later months and the Vorlage (same label).

## Kernlogik & Semantik (das Nicht-Offensichtliche)

**`src/lib/month.ts`**
- **„Vormonat" wird NICHT gespeichert, sondern berechnet.** `computeChain` /
  `loadMonthChain` reichen den Restbetrag in den jeweils nächsten
  **vorhandenen** Monat weiter — **Lücken werden übersprungen** (Februar
  gelöscht → Januar-Rest fließt in den März). Ändert sich ein früherer Monat,
  ziehen alle folgenden automatisch nach. In der UI eine nicht-editierbare
  Zeile im Einnahmen-Block: „Rest aus ‹Monat›", über eine Lücke mit Jahr
  (`carryFrom`), dahinter „(laut Plan)", „(Stand heute)" oder
  „(von dir angepasst)".
- **Closed months carry their actual rest** (Edu, 2026-12-17): a month
  before the current Berlin month WITH bank data (at least one assigned
  CSV/bank-sync booking) passes on carry + actual income − actual expenses
  − actual Rücklagen (`loadClosedActuals`, same rules as
  `loadMonthActuals`); its own `restbetrag` stays the plan. Future and
  plan-only months pass on their plan rest. `carryIsActual` marks a carry
  that came from actuals.
- **The running month carries the hero's number plus unspent Richtwerte**
  (Edu, 2026-12-30, replaced "exactly the hero's number" of 2026-12-26): with
  bookings it passes on „Wirklich übrig" + what Richtwerte still reserve
  (`carryIsToday`, `MonthLeft.passesOn`), because reserved money nobody spends
  stays on the account. Open fixed costs and Rücklagen do go out and never
  count. The „Geht in den ‹Monat›" card shows the sum (`CarryParts`, pick A),
  hidden while a carry set by hand replaces it. `leftOfMonth`
  (`month-money.ts`) is the ONE calculation for the hero and for
  `loadMonthChain` (`month-chain.ts`); never compute either elsewhere. From the
  1st on the closed month counts from its bookings, so a gap between balance
  and bookings shows up in the carry then. Pages that only need the existing
  months use `loadMonthKeys`.
- **Carry set by hand** (Edu's pick B, 2026-12-21, quick fix for past
  months whose bookings don't add up): `Month.carryOverride` on the
  RECEIVING month replaces the computed carry in `computeChain` (only where
  a carry exists: not the first month, not the start month, not with
  carry-over off); `carryComputed` keeps the computed value. UI:
  `CarryOutRow` under the Budget head (tinted card „Geht in den ‹Monat›" +
  „Anpassen" pill since S2, sheet with
  „Laut App berechnet", Korrektur, „Berechnung verwenden"), action
  `setCarryOverride`. The next month's carry row reads „(von dir angepasst)".
  Tiles and „Übrig" of the month itself don't change.
- **Start point** (Edu, 2026-12-18, `Household.startYear/startMonth/
  openingBalance`, pure `budget-start.ts`, DB `budget-start-db.ts`,
  **no UI any more** (review 2026-12-21: it confused new users; the carry is
  corrected with „Geht in den ‹Monat›" instead; the logic stays until a
  contract PR removes it, a start point already set still applies): the chain begins at the first month from the
  start on with NO carry (`carryIsOpening`; since 2026-12-18 the opening
  balance is no longer counted as income, only that month's real income); earlier months still chain among themselves but carry
  nothing over (`beforeStart`, Budget shows a "Vor deinem Start" note).
  Bookings that count for a month before the start become BEFORE_PLAN
  (rules, autocat and transfers skip such months; the salary of the 30.10.
  counts for November, see "Counting month"). History already assigned stays. Nothing is
  deleted; removing the start point sends BEFORE_PLAN rows back to the
  inbox. The sheet suggests the opening balance from the budget accounts'
  bank balance (fetched on every sync now): balance − bookings since the
  start − bookings before the start that count for a plan month
  ("counted later", e.g. the salary of the day before the start).
- **New months fill themselves from the Monatsgrundlage** (T4, Edu
  2026-12-22, replaced "copy the previous month"; `month-autofill.ts`):
  opening the Monat tab as EDITOR creates the running month and, in the last
  7 days of a month, the next one, so a month-end salary finds its month.
  Each month at most once (`Household.autoMonthUntil`, yyyymm), so a deleted
  month stays deleted (`keepDeleted`). An empty Monatsgrundlage falls back to
  the month before; a household without any plan is left alone. Such a month
  has `Month.autoFilled` until its note (`AutofillNote`) is closed. **Always
  the Monatsgrundlage, no choice of last month's plan** (Edu, 2026-12-23;
  `createMonth` picks the source itself). Months further ahead still need a
  tap: `EmptyMonthTile` previews exactly the plan that month would get
  (`loadMonthPreview`, writes nothing) and says when it fills itself
  (`fillsItselfOn`); browsing them creates nothing. `buildCopy`
  maps columns by `position` and copies limits, due days and match keys.
  Copies are independent, nothing syncs back. Delete a month = row gone, you
  **stay** on it. "Generated" = the row exists (`generatedKeys`).
- **Guided setup** (`/dashboard/einrichten`, Edu's pick A, 2026-12-29;
  `first-plan.ts` pure, `first-plan-db.ts`, `first-plan-actions.ts`, UI
  `components/setup/`): shown instead of the Monat tab while `needsSetup`
  (no month, empty Monatsgrundlage; also after deleting everything), viewers
  see a short note. One question per screen, no tab bar: bank (left out
  without bank sync, skippable), salary (prefilled from the bookings by
  `suggestSalary`, „Ohne Monatsgrundlage starten" skips it), own categories.
  Fixkosten is always there; one category is suggested beside it (🛒 Einkäufe,
  200 € a month, `suggestCategory`, Edu 2026-12-30), added only by its text
  button „Hinzufügen" and offered until a category of that name is listed.
  Each step is its own history entry (`?schritt=`), so the back gesture goes one
  step back; the answers are a draft per household (`setup-draft.ts`, memory +
  sessionStorage) until the setup is done. Nothing is stored in the DB before
  the last tap
  (`createFirstPlan`, refuses once any plan exists), except the bank: its
  callback returns here while the household needs the setup. "2.400" counts as
  2400 € (`parseMoney`). A new household opens on `/dashboard/haushalt` first
  (name, invite); „Fertig" at the bottom right leads here while `needsSetup`.
- `loadMonthView` (+ `flattenEntries`) liefert die Ansicht;
  `Totals = { income, ausgaben, ruecklagen, restbetrag }`.
- Monatsgrenze (`maxSelectableMonth`, seit 2026-12-17): **das ganze laufende
  Jahr**, im **Dezember zusätzlich das ganze Folgejahr**; `isMonthAfter` als
  serverseitiger Guard + UI (Jahr-vor-Knopf im `MonthChip`-Sheet ab dem
  Grenzjahr gesperrt). Der Chip hat links/rechts Pfeile für den Vor-/
  Folgemonat (Review 2026-12-21, „weiter" ab der Grenze gesperrt); das Sheet
  hat Jahres-Stepper + Monatsraster, dazu der Chip „Aktueller Monat" neben der
  Legende (nur sichtbar, wenn ein anderer Monat gewählt ist; `today` kommt
  vom Server).
- **Selected month follows across tabs** (Edu, 2026-12-17): tab bar, sidebar
  and `SubPageHeader` back links add `?y=&m=` to links to month pages
  (`isMonthPage`/`withMonth` in `month-params.ts`, hook `useMonthHref`). The
  choice lives in `sessionStorage`, so a fresh app start opens today; a month
  page without params shows today and clears it.

**`src/lib/tagesgeld.ts`**
- `Saldo = Σ Einnahmen − Σ Ausgaben` (**kumulativ über alle Jahre**);
  `Saldo exkl. Rücklagen = Saldo − Σ Rücklagen`. **CUSTOM-Blöcke (ETF, Aktien,
  Krypto) zählen NICHT in den Saldo.**
- Einnahmen und Ausgaben laufen **pro Jahr** (gemeinsames `?year=`), Grenze =
  echtes aktuelles Jahr. Rücklagen + CUSTOM bleiben konto-gesamt (ohne Jahr).
- **Account = one list (simplify S4, Edu 2026-12-17, nothing moved in the
  DB):** the account page shows the balance with „Einzahlen"/„Abheben"
  (Depot/Ziel: „Auszahlen"), then EINNAHMEN (+) and AUSGABEN (−) entries as
  one list by month (`savings-movements.ts` pure, `savings-deposits.ts` DB,
  actions in `savings-actions.ts`, UI `MovementList`/`MovementSheet`).
  No year switcher, no „Rücklagen" block inside an account any more (not
  created, existing rows untouched), no new own blocks; existing CUSTOM
  blocks stay under „Weitere Werte". **Reserve → deposit (pick A):** the
  account asks about this and last month's linked reserves („Eingezahlt",
  `ReserveCard`, `bookReserve`); with bank data `linkEntries` books them by
  itself (`bookLinkedDeposits`: amount = linked bookings, removed again when
  the link goes, a tapped deposit is never touched). A deposit counts as
  paid for the reserve's pill (`EntryView.paid` = max(bank, deposit)).
- **Sparen-UI (Session 7, Edu's pick B, `src/components/savings/`):** Übersicht
  = Kachel-Raster (Icon je Typ, Name, Saldo, Untertitel), **ohne Verlaufslinie
  und ohne Prozente** (Einträge sind von Hand, ein Depot stiege nur). Untertitel
  in `savings-types.ts` (`accountSubtitle`, getestet): Tagesgeld „+120 € im
  Dez." (Einträge des laufenden Jahres, die diesen Monat **angelegt** wurden:
  `TagesgeldEntry` hat kein Monatsfeld, also `createdAt`, Berliner Zeit), sonst
  das Jahr; Depot „eingezahlt · +X € in ‹Jahr›"; Sparziel „Ziel 3.000 €".
  „Neues Konto" öffnet ein Sheet mit den drei Typen; Tippen führt zum
  zweiten Schritt (Name, Ziel, Guthaben), der das Konto anlegt und öffnet. Kontoseite: Kontostand (Sparziel mit Balken + Ziel-Feld), seit
  S4 die Bewegungsliste (siehe oben), Name („Bearbeiten“), Art und Löschen im
  Sheet hinter dem Zahnrad oben rechts (`AccountSettingsButton`, Edu's pick A,
  2026-12-23; für VIEWER ausgeblendet).

**Richtwerte (`src/lib/estimate.ts` pure, `estimate-db.ts`, Edu 2026-12-18)**
- A category is "Feste Beträge" (entries) or a "Richtwert" (`budgetLimit`
  set): about X € per month, or per week (`estimateWeekly`; `budgetLimit`
  then = weekly × weeks of that month, 4 or 5, `weeksInMonth`: a week belongs
  to the month of its Thursday; recomputed by `buildCopy`). Saldo and chain
  only ever see `budgetLimit`.
- **Weekly Richtwert = every week has its own amount** (Edu, 2026-12-22,
  `week-plan.ts` pure, `week-plan-db.ts`; running month with bank data only):
  coming weeks stay reserved in full however much the weeks before cost, the
  running week keeps what is left of its amount. `openOfColumn`/
  `takenByColumn` (`forecast.ts`) use `reserved` instead of plan − actual, so
  the weekly shopping never moves "Wirklich übrig" while it stays within its
  amount. Tile: "230 € ausgegeben" + pill "120 € reserviert", ring dark =
  spent, light = reserved, no "drüber" (`columnStatus`). Sheet: `WeekBoxes`
  replace the bar and the projection. Word: "reserviert" (not "zurückgelegt",
  that is Rücklagen). Monthly Richtwerte, past and future months are unchanged.
- `expectedSpend` (spent so far + Richtwert per day × days left) only
  feeds the month projection in the category sheet. Start and the Budget
  head take the Richtwert in full, never projected (Edu, 2026-12-19), except
  a weekly one in the running month (above).
- `estimateAuto`: `refreshAutoEstimates` (last step of `categorizeInbox`,
  and when switched on) sets the Richtwert of the running month, later months
  and the Standardplan to the average of the category's last 8 complete
  Monday weeks (by column NAME across months, from the first booking on,
  at least 4 weeks). Typing an amount turns auto off.
- Sheet (`EstimatePanel`): amount + "pro Woche | pro Monat", auto switch,
  month projection (`loadColumnInsights` only feeds the auto line's
  average). No week bars and no "Erkannt an" pills any more (P4, Edu
  2026-12-21: Verlauf shows the history). `ExpenseColumn.emoji` (`EmojiGrid`,
  `CATEGORY_EMOJIS`, `isSingleEmoji`), copied with the plan.
- **Bookings in a Richtwert category** (L3, Edu's pick C, 2026-12-19,
  `category-bookings.ts` pure, `category-transactions.ts` DB, actions
  `category-transaction-actions.ts`, UI `CategoryBookings`): in a real month
  the sheet lists the category's counting bookings by date (loaded when the
  sheet opens). A booking can carry an own title (`Transaction.customTitle`,
  shown in every booking list and found by the search, max 60).
  Typed entries of such a category no longer count (the Richtwert is the
  plan), so a banner offers to remove them (`clearColumnEntries`, plan
  entries only, bookings stay). Fixed categories keep their entries.
- **One booking detail sheet** (T1, Edu's pick A, 2026-12-22,
  `booking-detail.ts` pure, `booking-detail-db.ts`, actions
  `booking-detail-actions.ts`, UI `transactions/BookingSheet`, opened via
  `useAssign().openSheet` everywhere: budget sheets, Umsätze, Suche, Händler,
  Regel, inbox „…"). Rows Art, Kategorie, Zählt für (booking month ±1 with a
  plan), Eigener Titel, Immer so zuordnen (Ja/Nein = the rule pointing HERE),
  Auf Kategorien aufteilen, Alle Umsätze von ‹Händler›; each choice is a step
  inside the same sheet. Assigned bookings save at once, open ones hand over
  to the inbox (toast + undo). Only MANUAL bookings can be deleted, bank ones
  are ignored. Never build a second booking sheet.
- **„Wiederholt sich"** (T2, Edu's pick A, 2026-12-22, UI
  `transactions/BookingRepeat`, a step of that sheet; money out only): makes
  the entry the booking pays monthly / every 3, 6, 12 months
  via `createPlanFromBooking` (`plan-from-booking.ts`: creates or reuses the
  entry, links the booking, carries it into later months + Monatsgrundlage).
  A Rate has its own row there; `guessRate` prefills count and number from
  the bank text or the merchant's gapless earlier months. „Nein"
  (`stopRepeating`) deletes that entry here, in later months and in the
  Monatsgrundlage; bookings stay. Richtwert categories are not offered.
- **Bookings in every sheet + one „Neu" button** (Granola 2026-12-20 + T3,
  Edu's picks A, `booking-picker.ts` pure, `booking-picker-db.ts`, actions
  in `category-transaction-actions.ts`, UI `CategoryBookings`): with bank
  data every category sheet (fixed ones too, below the entries) and the
  Einnahmen/Rücklagen sheets list their bookings of the month. „Neu" at the end (`AddSheet`, replaced
  „+ Eintrag" and „Umsatz zuweisen") has a switch „Aus Umsätzen | Selbst
  eintragen" (Richtwert: bookings only). The list has a chip per month
  (previous, this, next; `PickerRow.monthOffset` = the month a booking counts
  for now), so a salary placed in November can be pulled into December; a
  note names the month that loses it (`monthsLosing`). Per month it lists
  every booking that counts for it (inbox first, then placed elsewhere, then ignored;
  savings-account rows, PayPal-paired bank rows and split originals left
  out), multi-select, assigned as a manual decision WITHOUT learning a rule
  (catching up old months must not redirect new bookings).

**Verlauf (`src/lib/analytics.ts` pure, `analytics-db.ts`, Edu 2026-12-18,
pick A + C)**
- Tab `/dashboard/verlauf` (`?zeit=`, months with `?y=&m=`):
  spending per category by month (by the month a booking counts for)
  or by Monday week (by booking day), stacked accent-step bars with the
  average (see Range, only since the history started) as a
  dashed line, a highlight for the category furthest above its average
  (≥ 15 % and ≥ 20 €, with its two biggest merchants), category rows with
  sparkline and ± %, top merchants. A running period shows a change only
  once it is above the average. Categories = the plan's (latest month up
  to the selected one), then names only bookings still carry.
- **Range = one filter, no „Wochen | Monate" switch** (Edu, 2026-12-23):
  4 or 8 weeks, 3, 6 (default) or 12 months, short to long
  (`HISTORY_RANGES`, `?zeit=4w|8w|3m|6m|12m`, `parseRange` still reads the
  old `?zeit=wochen` and `?monate=`), picked with the „6 Monate ▾" pill in
  the card (`RangePicker`, sheet „Zeitraum"), on the overview and the
  category page. One bar per week or month. Weeks are the only place that
  shows PAST weeks against a weekly Richtwert (`WeekBoxes` = running month
  only), so keep them. The average compares with every earlier month of the
  range since spending started („Ø Jul–Nov"), in weeks with the shown ones
  before, at most 4. More than 8 bars use one-letter labels.
  **Top merchants leave out Fixkosten bookings** (per booking via
  `SpendRow.fixed` = `ExpenseColumn.fixed`, so a purchase at a merchant with
  a contract still counts), shares are of the variable spending.
  Under each name its categories, most first (`categoryBreakdown`, Edu
  2026-12-23): „80 € für Weihnachten • 45 € für Luxus"; one category = name only.
- `/dashboard/verlauf/kategorie?name=` = one category: bars vs. the
  Richtwert (weekly amount or `budgetLimit`; amber above), merchants with
  share and Ø per period. Category → merchant only, no subcategories.

**`src/lib/calc.ts`** (client-sicher, **kein** Prisma-Import!)
- Betragsfelder verstehen **Excel-Formeln**: `=60+30`, `100/4`, `(60+40)*2`.
  `parseAmount` + `isFormulaInput` + eigener Ausdrucks-Parser — **kein `eval`**.
- **`Entry.formula` / `TagesgeldEntry.formula`** speichern die Formel zusätzlich
  zum Ergebnis: Ruhezustand zeigt das Ergebnis, beim Fokus erscheint die Formel.
  Beim Label-Speichern wird die Formel unverändert mitgeschickt, sonst geht sie
  verloren. Betragsfelder haben `inputMode="text"` (Operatoren tippbar).

**`src/lib/import/`** (client-sicher, **kein** Prisma, noch ohne UI/DB)
- CSV-Import-Schicht für Session 7: `parseStatement(text)` erkennt das Format
  und liefert `ImportedTransaction[]` (Betrag in **Cent als Integer**, Datum
  ISO, `kind ∈ payment|transfer|currency-conversion`) plus `skipped`.
  Bytes vorher über `decodeCsvBytes` (UTF-8 mit BOM, sonst Windows-1252).
- Unterstützt: **DKB Giro + Kreditkarte** (Format ab 2023) und **PayPal
  „Aktivitäten herunterladen" (deutsch)**. Neue Bank = eigener Parser +
  Eintrag in `PARSERS` (`index.ts`). Vorgemerkte bzw. nicht abgeschlossene
  Zeilen und PayPal-`Memo`-Zeilen werden übersprungen.
- **Dedup-Schlüssel `externalId`:** PayPal = Transaktionscode. DKB hat keine
  IDs → Inhalts-Hash + Vorkommens-Zähler (zwei gleiche Kaffees am selben Tag
  bleiben zwei). PayPal-Bankaufladungen sind `transfer`, damit sie nicht
  doppelt zählen (echter Abgleich Bank ↔ PayPal folgt in Session 9).
- Testdaten in `__fixtures__/` sind **rein synthetisch** (IBANs mit
  Prüfziffer 00, Mustermann-Namen). Nie echte Auszüge committen.

**Transactions (`src/lib/transactions.ts`, session 7)**
- `Transaction` = what really happened (**Ist**), belongs to a household.
  Entries stay the **plan**; transactions never change the plan or the
  carry-over chain. Amount signed (`Decimal(12,2)`, negative = out).
- **No IBAN is stored** (2026-12-29, `iban-fingerprint.ts`): `account`,
  `counterpartyIban` and `BankAccount.iban` hold a keyed fingerprint (`#` +
  HMAC-SHA256 per household), good for "same account?" only; the UI shows
  `BankAccount.ibanLast4`. `insertTransactions` converts every row; anything
  compared with these columns must go through `accountFingerprint` first.
  `replaceStoredIbans` (before each sync and CSV import) converts what older
  builds stored; remove it once production has none left.
- Dedup: `@@unique([householdId, externalId])`, insert with
  `createManyAndReturn({ skipDuplicates })` in chunks of 500. Re-importing an
  overlapping export adds nothing twice. Imports are deliberately not one DB
  transaction: retrying is safe because of the dedup key.
- Assignment = `monthId` + `section` (+ `columnId` for EXPENSE). Default
  month = booking month; a manual assignment may move it (salary on the 28th
  for next month). **Inbox** = `INBOX_WHERE`: not ignored and no complete
  assignment. Deleting a month/column sets the FK to null (back to inbox,
  bank data is never deleted with the plan).
- PayPal top-ups (`TRANSFER`) and FX legs are imported as `ignored`.
- **Rules** (`CategoryRule`, `src/lib/transaction-rules.ts`, client-safe):
  key = `merchantKey()` (normalized counterparty, 2 significant words; for
  PayPal/Klarna only the merchant from "Ihr Einkauf bei …", else no key).
  A rule names the column by **name** (columns are per month) and is learned
  from a manual assignment (`learn`, replaces an older rule), then applied to
  the rest of the inbox. Rules only ever touch inbox rows, never a manual
  decision. Month missing or column renamed → stays in the inbox. An
  INCOME rule never applies to money out (a rule learned from an Amazon
  refund must not turn purchases into negative income).
- **Refunds** (`refunds.ts` pure, `transaction-refunds.ts` DB, step of
  `categorizeInbox` before the rules): money in that shares an order or
  invoice number (8+ chars, 6+ digits) with an assigned purchase up to
  120 days earlier goes to that purchase's month + column
  (`autoReason = REFUND`). Takes inbox rows and rule/plan-placed income,
  never a manual decision.
- **Automatic categorization** (`categorizeInbox` = rules, then
  `autoCategorize` in `transaction-autocat.ts`, pure logic in
  `auto-categorize.ts` + `merchant-categories.ts`): plan entry of the
  booking month (label in counterparty/purpose, else a unique exact amount
  from 10 €; income by label or ±10 % from 300 €), then a built-in list of
  well-known merchants mapped to column-name stems ("rewe" → a column
  named Essen/Lebensmittel/…, only if exactly one fits). Marketplaces
  (Amazon, eBay, Otto, Temu, AliExpress) are deliberately NOT in the list
  (they sell every category); `revokeStaleMerchantGuesses` sends guesses
  the list no longer backs back to the inbox. Bookings before
  the first budget month are ignored as reviewed. Marked in
  `Transaction.autoReason` (PLAN | MERCHANT_LIST | BEFORE_PLAN), shown as
  automatic, cleared by any manual decision. Never learns a rule. Runs
  after CSV import, after every bank sync (whole inbox) and after a month
  import. Free and local by Edu's choice.
- **Optional Claude step** (`src/lib/ai-categorize.ts`): off unless Vercel
  has `ANTHROPIC_API_KEY`, and then only for households with a member in
  `AI_CATEGORIZE_EMAILS` (no guests, strangers can't spend the key).
  `AI_CATEGORIZE_MODEL` overrides the model (default `claude-opus-5-5`,
  effort low). Runs via `after()` once a sync or CSV import has answered,
  sends ONLY merchant display names + column names (no amounts, dates,
  IBANs, purposes), asks each merchant once per household
  (`MerchantGuess`), and turns a sure answer into a `CategoryRule`
  (`createMany` + `skipDuplicates`, never over a manual rule). Errors log
  the HTTP status only.
- **Rules page** (`/dashboard/umsaetze/regeln`, `src/lib/category-rules.ts`,
  actions in `category-rule-actions.ts`, UI `RuleList`, Edu chose grouped):
  one section per target (plan column order, then Einnahme, Rücklage,
  Ignorieren), count per rule, search from 8 rules. Changing a rule's target moves the
  transactions that rule assigned (`ruleId`), in the month they count for;
  a month without the new column sends them back to the inbox. Manual
  assignments never move. Delete keeps existing assignments (FK SetNull),
  toast offers undo (`restoreRule`). A rule pointing to a column the newest
  month lacks is flagged in `warning`. Plan and merchant-list guesses never
  create rules; rules from the optional Claude step show "Vorschlag von
  Claude" (a `MerchantGuess` with the same key and column, no extra column).
  Deleting one keeps the guess, so Claude is not asked again.
- Actuals: `loadMonthActuals(monthId)`, EUR only, expense = −amount (refunds
  lower it).
- Upload limit `MAX_IMPORT_BYTES` (1.5 MB) + `serverActions.bodySizeLimit`
  `2mb` in `next.config.ts`. Never log file contents.

**Paid / open per entry (review session A, `src/lib/entry-match.ts` pure,
`src/lib/entry-links.ts` DB)**
- `Transaction.entryId` = the plan entry it pays (same month, section and
  column). `linkEntries` runs after `categorizeInbox`, PayPal pairing, every
  manual assignment and the "+" button: links EVERY assigned booking afresh,
  oldest first, by learned key (`Entry.matchKey`), label, else the one entry
  with this exact amount (from 10 €; income ±10 %). The first still-open
  entry wins; when every entry of the key is paid, an open entry that names
  or fits the booking wins (employer's expense refund next to the salary). Another open entry with the exact amount beats a keyed entry of a
  different amount ("Woche 1" 104,26 next to "Rewe"); an entry whose name
  is in the booking links even if it learned another key. An entry learns
  the merchant key from a label match, or from a manual/rule amount match
  only for bills (due day) and income (`mayLearnKey`), never from a plan
  amount guess, and so does the Vorlage entry of the same name. `buildCopy` copies `dueDay` + `matchKey`.
- **Deleting an entry never moves its bookings** (2026-12-21,
  `keepLinkedBookings` in `entry-delete.ts`, used by `deleteEntry` and
  `removeColumnEntries`): linked bookings placed by a rule or PLAN/
  MERCHANT_LIST/BEFORE_PLAN become a manual decision in their current
  place. Without it a month-end salary jumped back to its calendar month
  once the next month's "Gehalt" entry was gone.
- `Entry.dueDay` (1..31, clamped) only drives the status (overdue, "fällig am").
- **Tick by hand** (Edu's pick A, 2026-12-19): with bank data a tap on the
  status icon sets `Entry.markedPaid` (this month only, never the Vorlage,
  not copied by `buildCopy`; `setEntryMarkedPaid`). `loadMonthView` then
  counts `paid` = max(linked, amount) (`effectivePaid`), so status, „Noch
  offen“ and Start's overdue names follow; totals and the chain don't change.
  `EntryView.linked` keeps the real linked money: `countedIncome` counts
  each income entry with max(plan, linked), so ticking a missing salary
  only hides „noch nicht da“ and never lowers the income (S1, 2026-12-19).
  Text „von Hand abgehakt“; tap again removes it. Paid by the bank = not
  tappable. The status line under the name now opens the due-day / „Wie
  oft?“ sheet (`EntryStatusText`); without bank data the icon still does.
- **Link by hand (S4, Edu's pick A, 2026-12-19, `entry-link-picker.ts`
  pure, `entry-manual-link.ts` DB, actions `entry-link-actions.ts`, UI
  `EntryLinkSection` in the due-day / „Wie oft?“ sheet, only with bank
  data):** „Bezahlt durch“ lists the linked bookings, „Umsatz auswählen“
  opens a picker (right direction, ~3 months before to 7 days after the
  month, best fits first, search, multi-select). Linking assigns the booking
  to the entry's month/section/column as a manual decision and sets
  `Transaction.entryManual`: `linkEntries` keeps such a link (counted first)
  while the booking stays in that place, else drops the mark. Income, due-day
  and Fixkosten entries learn the sender (`mayLearnByHand`; entry, later
  months, Standardplan), never „Woche 2“. A learned key now also places
  inbox bookings in `matchPlan` (before label/amount). Toast undo restores
  the old assignment and forgets the key; „Lösen“ sends the booking to the
  inbox; „Künftig automatisch erkennen“ learns/forgets the key.
- **Fixkosten (R3, Edu's pick A, 2026-12-19, `recurrence.ts` pure):**
  `ExpenseColumn.fixed` = the locked Fixkosten category (`LockMark` before the name on tile and
  sheet, standard emoji 🏠 = `FIXED_EMOJI`, always
  „Feste Beträge“, no Richtwert switch, can't be deleted; set for new plans,
  the guided first plan, the guest and, by the migration, existing columns
  named „Fixkosten“ without a limit). Its entries can repeat:
  `Entry.repeatMonths` (null = monthly, 3, 6, 12) + `Entry.dueMonth` (one due
  month). Such an entry counts ONLY in its due months, 0 otherwise
  (`countsIn`; the Standardplan counts only monthly ones): `loadMonthView`
  puts it into `ColumnView.notDue` (out of every total), `loadMonthChain`,
  linking and plan guesses skip it. The status icon opens „Wie oft?“
  (`RecurrenceSheet`, `setEntryRecurrence`: this month, later months and the
  Standardplan, same label in a Fixkosten category).
- **Installments / Raten (P7, Edu's pick: A + the Monat row of C,
  2026-12-21, `installments.ts` pure):** `Entry.installmentCount` +
  `installmentFromYear/-Month`. „Wie oft?“ → „Als Rate“ (count 2..120,
  first month) on any entry of a category with fixed amounts (no longer
  Fixkosten only; spreads to the same label in a column of the same name,
  later months and the Monatsgrundlage). `countsIn(r, {year, month})`
  counts an installment only from its first to its last month, `buildCopy` drops paid-off ones. „Rate k von n“
  counts by month, not by bank payment. UI: the rhythm is a pill button on
  every fixed-amount entry („jeden Monat", „Rate 5 von 10", opens „Wie oft?";
  T2), one segment per installment (`InstallmentSegments`). `InstallmentsRow`
  under the Einnahmen/Rücklagen tiles is always there and links to
  `/dashboard/raten`, which also lists suggestions (`loadPlanSuggestionList`:
  „Sieht nach einer Rate aus", then up to 5 steady charges under „Kommt jeden
  Monat") and „Rate aus einem Umsatz anlegen".
- **Raten in one place (Edu, 2026-12-23, `InstallmentPlan`,
  `installment-plans.ts` DB, `installments.ts` pure, UI
  `components/installments/`, replaces the Raten sheet and "counts never in
  the Monatsgrundlage" of P7):** the Rate is the source, its entries follow.
  `syncPlan` writes it into the running month, every later month up to the
  last installment and the Monatsgrundlage; past months keep their amounts and
  only learn the new count/first month. Invariant: `installmentCount` set ⇔
  `installmentId` set (`adoptInstallments` after any write that makes an
  entry an installment, then `followEntry`). New months get every running
  Rate even if the source lacks it (`loadPlanContent`).
  **The Monatsgrundlage counts a Rate** while it runs and already in the month
  before it starts (`countsInBasis`), and drops it after the last month
  (`tidyBasis`, when that page opens). Page `/dashboard/raten`: load per
  month, running/coming/paid-off Raten, "+ Neue Rate". `InstallmentSheet`
  (also behind every entry of a Rate, which is not editable inline:
  `EntryView.followsInstallment`) changes amount, count, first month, due day
  and category everywhere, "Schon abbezahlt" (count := this month's number, ticked),
  "Rate löschen" (bookings and past months stay). Booking sheet: row "Rate" →
  "Zu welcher Rate?" (`assignToInstallment`) or a new one prefilled
  (`createPlanFromBooking`); "Wiederholt sich" only asks for the rhythm.
- **From a booking to a plan entry (T2):** `suggestPlanEntries` (`plan-suggestions.ts` pure) finds steady
  charges (rhythm of `subscriptions.ts`, per merchant, else per merchant +
  exact amount) and installments ("Rate 3 von 12" in the bank text, one
  booking is enough) that no entry covers by key, name or linked booking.
  BEFORE_PLAN rows prove a rhythm but can't be converted. `planFromBooking`
  (`plan-from-booking.ts`, action `createPlanFromBooking`) uses the linked
  entry, else an open one of that name, else creates it; links the booking
  (`entryManual`) and, unlike `setEntryRecurrence`, also ADDS the entry to
  later months and the Monatsgrundlage where it is missing (not after the
  last installment, not in Richtwert categories). A merchant whose bookings
  mostly cost something else (Amazon) is not learned and the default name
  becomes "Amazon Rate", because entries also attract bookings by name.
- **Counting month** (`salary-month.ts` pure, `loadCountingMonth` in
  `entry-links.ts`; Edu 2026-12-19, "Vom Vormonatsgehalt leben", replaced
  the strict calendar month of 2026-12-18 for salary): every booking counts
  for the month it is DATED in, EXCEPT money in during the last 7 days of a
  month (`isMonthEndDay`) that an income entry of the NEXT month fits (learned
  key, label, or ±10 % from 300 €): it counts for the next month (salary of
  30.11. = December's income, everywhere: Budget, chain, Start). A next month
  that does not exist yet is judged by the Standardplan, the booking then
  waits in the inbox. Expenses, own transfers (counterparty IBAN = own bank
  account) and anything without a fitting entry keep their calendar month.
  No early-rent window, no "Puffer 2 Oktober" naming. A manual
  assignment may pick another month. **Remembered senders** (Edu's pick,
  2026-12-28, `income-sender.ts`): month-end income put in the next month by
  hand (booking sheet or „Neu" picker) sets `CategoryRule.monthOffset = 1` on
  the sender's income rule; from then on its month-end money counts for the
  next month without any plan entry, whatever the amount. It only decides
  where NEW bookings go, earlier ones never move. Putting one back in its own
  month (booking sheet) or „Immer so zuordnen: Nein" forgets it. `moveStrayBookings` (`income-month.ts`,
  step 2 of `categorizeInbox`) sends rule/automatic rows that sit in another
  month than the one they count for back to the inbox (refunds, split parts
  and TRANSFER rows keep their own logic, manual decisions never move) and
  frees BEFORE_PLAN rows that count for a plan month.
- `entryStatus` (paid / partial / open / overdue; overdue only with a due
  day) and `openAmount`. `EntryView.paid` = linked money (`loadMonthView`).
- **UI (Edu, 2026-12-18, replaced the A2 pill):** each entry in the
  Einnahmen/Rücklagen/category sheets shows `EntryStatusIcon` left of its
  name (`EntryRow` `leading` slot, outside the row's focus handling) and
  `EntryStatusText` under it; `EntryList` renders them. Kind/text/tone from
  `entryStatusView` (`entry-pill.ts`): paid = filled check, overdue = „!"
  („fällig am 15. · überfällig" / „noch nicht da"), partial = half circle
  („x € offen"), open = empty ring („fällig am 20." / „kein Termin"). With
  entries always keep their own order, never regrouped by status (Edu,
  2026-12-19, replaced the „Noch offen"/„Bezahlt" groups); with bank data
  (`tracking.active`) one line „Noch offen · x €" (`openTotal`) sits above
  the list while something is open. The Vorlage and households without
  bank data show a calendar icon instead. A tap on the icon opens the due-day sheet (1–31,
  „Kein fester Termin", „Erkannt an <matchKey>"); `setEntryDueDay` sets the
  day on the entry, the Vorlage and every LATER month's entry of the same
  section + label, then re-runs `categorizeInbox`.
- **Start = "Wirklich übrig"** (Edu, 2026-12-18, replaced ring + tiles +
  "Demnächst fällig"): `MoneyLeftHero` (accent card `.hero-card` with the
  device's card pattern, `data-card-pattern` / localStorage `cardPattern`,
  Profil > "Muster der Karte"; per day/week, one bar Fix · Richtwerte ·
  Rücklagen · frei, "x % übrig"), the inbox row, then `MoneyLeftRows`: one row
  per category + Rücklagen (`start-rows.ts`). Fixed = max(plan, actual),
  "x € offen · Internet überfällig"; Richtwert = max(Richtwert, actual).
  **Hero number = Budget head = `moneyLeft`** (`forecast.ts`, Edu
  2026-12-19): carry + `countedIncome` − Σ max(plan, actual) per category −
  max(plan, actual) Rücklagen. No projection; overruns lower it. Without bank data
  everything is the plan ("Laut Plan übrig").
  **Running month with a bank balance = from the account** (Edu's pick A,
  2026-12-19, `balanceLeft` in `forecast.ts`, `loadBalanceBasis` in
  `balance-left-db.ts`): Σ balance of BUDGET bank accounts − next month's
  income (money in placed in a later month, also by hand, or still in the inbox
  and counting for the next month, not MANUAL) − what is still open (per category
  max(0, plan − actual), then the Rücklagen). The hero line reads „x auf dem
  Konto", the button below it „y gehen noch raus", rows show „x € offen" under „Geht noch raus",
  `HeldIncomeNote` says when next month's money is there; the Budget head
  shows the same number. Past/future months and households without a
  balance keep `moneyLeft`. Start point/opening balance no longer matter
  for the running month of a bank household. A category row opens that
  category's sheet right on Start (L4, `StartColumnRow` + `ColumnSheet`,
  the same sheet the Budget tile opens); the Rücklagen row links to Budget.

- **"Geht noch raus"** (Edu's pick A, 2026-12-23, `still-to-go.ts` pure, UI
  `start/StillToGo`): the hero's "x € gehen noch raus" is a button (running
  month with bank data, also without a balance) that opens every charge
  behind the number: Mit Termin (by day, overdue first), Ohne festen Termin,
  Rücklagen, Reserviert (Richtwerte). The list ALWAYS adds up to
  `balanceLeft.open`: a ticked entry no booking paid stays listed, and money
  out that belongs to no open entry is taken off under "Schon ausgegeben".
  The button uses `--hero-button` (`globals.css`), darker than the card in
  light mode, because a lighter fill fails AA.

**Own merchant names** (Edu 2026-12-18, pick B: own page,
`MerchantName`, `merchant-names.ts`, actions `merchant-name-actions.ts`,
UI `MerchantList`, `/dashboard/umsaetze/haendler`, LinkRow under Regeln)
- Per household, keyed by `merchantNameKey` (= rule key, else the
  normalized counterparty, so "PayPal Europe …" without a shop can be
  "PayPal"; same key the subscriptions use). Display only: rules,
  matching, autocat and the stored bank data keep the original text.
  `transactionTitle` applies it in every `TransactionView` (pass the map to
  `toView`), the subscriptions and the rules page; since S3 (2026-12-19)
  also Verlauf merchants (`loadSpendRows`) and „Erkannt an" in the due-day
  sheet (`EntryView.matchName`), and
  bank bookings on a linked savings account. New places that show a
  merchant must use the own name too. Search finds a merchant
  by its own name (every word of the key in counterparty/purpose). Empty
  name or the bank's name removes it; the action only accepts keys of the
  household's own bookings.
- **Merchant page** (S5, Edu's pick A, 2026-12-19,
  `/dashboard/umsaetze/haendler/[key]`, `loadMerchantBookings` in
  `transaction-search.ts`, UI `MerchantHeader`): a tap in the list opens it
  (`merchantHref`; long press still selects). Head card with name, numbers
  (count, Ø, "meist in"), "Umbenennen" (`RenameSheet`), "Kategorie" (the
  search card's `CategorySheet`, "Auch die N bisherigen umsortieren") and
  "Passt so" while unchecked; then every booking (exact `merchantNameKey`,
  no savings rows, at most `SEARCH_LIMIT`) by the month it counts for,
  tappable like the month list.
- "Passt so" (L4, Edu's pick B, 2026-12-19): the rename sheet offers it
  next to Speichern; it stores a `MerchantName` row with `name = null`
  (`keepMerchantName`, `confirmMerchantName`), so the merchant counts as
  checked without an own name; checked merchants carry a tick on the
  avatar, resetting a name unchecks it. The list puts unchecked merchants first
  ("Noch nicht geprüft", review 2026-12-21, so a new merchant is on top),
  then groups the checked ones (Edu, 2026-12-19)
  "Im ‹Monat Jahr›" (bookings counting for the month selected in Umsätze,
  `?y=&m=`, passed by its LinkRow) before "Andere Monate", each by bookings,
  most first (`groupMerchants`, `MerchantView.monthCount`).
  Holding an unchecked merchant (or "Auswählen") starts a selection: tick
  circles left, "Alle", a bar in place of the tab bar (portaled to
  `<body>`) with „Passt so“ for all (`confirmMerchantNames`, `createMany` +
  `skipDuplicates`, never over an own name). Hook `ui/useLongPress`.
- **Merchant card in the search** (L4, Edu's pick A, `search-merchant.ts`
  pure, `merchant-category.ts` DB, `merchant-category-actions.ts`, UI
  `SearchMerchantCard`): when every match (at least 2, all shown) is one
  merchant, a card above the results shows count, Ø out and "meist in".
  "Umbenennen" opens the Händlernamen sheet (`RenameSheet`); "Kategorie"
  (needs a rule key) learns "‹merchant› immer in ‹category›" by name and,
  with "Auch die N gefundenen umsortieren", moves the found bookings that
  `mayResort` allows (open, rule, PLAN/MERCHANT_LIST guesses; never a
  manual decision, transfer, refund or pre-start row) to that category of
  their booking month.

**Umsätze tools (review session B, Edu picked A + Abo tile below the list)**
- **One list "Alle Umsätze"** (T5, Edu's pick A, 2026-12-22,
  `/dashboard/umsaetze/alle`, `transaction-search.ts`, filters in
  `search-filters.ts`, UI `SearchControls` + `MonthRangePicker`): search and
  month list in one; never build a second one. Text in counterparty/purpose/
  booking text or an exact amount ("13,99"), category (by name, columns are
  per month), type, month range (one tap = one month, a second = a range).
  Filters live in the URL (`?q=&typ=&kat=&von=2026-10&bis=2026-12`, build
  links with `bookingsHref`), no params = every month. Months are the ones a
  booking counts for (`monthsWhere`), inbox rows by booking day. Lists inbox
  and ignored rows too; own savings accounts only when a text matches them.
  At most 200 rows, but count and sums (`sumMatches`) cover every match;
  split originals count through their parts. `/umsaetze/suche` redirects.
- **Ways between the tabs** (T5): a category's sheet links to its bookings in
  that list and to its Verlauf (`CategoryLinks`, `category-links.ts`);
  `?aus=<column id>` makes the back link reopen the sheet (`#spalte-<id>`,
  also set on the page left behind, for the phone's back gesture). Merchants
  in Verlauf and a subscription's sheet lead to the merchant page
  (`merchantHref(key, from)` in `merchant-links.ts`, `?aus=verlauf|abos`).
- **Split** (`split.ts` pure, `transaction-split.ts` DB, `SplitSheet`):
  parts are own transactions (`source = SPLIT`, `splitFromId`, externalId
  `split:<id>:<n>`) with share + assignment in one month; the original is
  `ignored` and listed with "Aufgeteilt: …" (parts hidden from lists and
  search, `splitFromId: null`). So actuals, links and the carry chain need
  no special case. Assign/unassign and PayPal pairing skip split originals;
  a part never learns a rule. Undo deletes the parts, the original goes
  back to the inbox and `categorizeInbox` runs.
- **Subscriptions** (`subscriptions.ts` pure, `loadSubscriptions`,
  `/dashboard/umsaetze/abos`, `SubscriptionTile` under the month list):
  derived on the fly, nothing stored. Monthly = 3 charges in a row 24–38
  days apart, yearly = 2 charges 340–390 days apart, similar amount
  (±max(1 €, 20/25 %)), still running (45/400 days). Shows next date and
  the latest price change. Outgoing EUR only, transfers (ignored) left out.
  **Editable (P6, Edu's pick A, 2026-12-21):** only the choices are stored:
  `HiddenSubscription` (merchant key, „Kein Abo“) and `OwnSubscription`
  (name, amount, MONTHLY|YEARLY, `anchorDate`; next date rolled forward by
  `nextOnRhythm`). `applySubscriptionChoices` merges them (an own one gives
  way once bookings show the same merchant key or name). A merchant with a
  rent charge (`isRentText` on purpose or linked entry label) or a charge
  linked to an installment entry never counts (`excluded`, footer „Nicht
  dabei“). UI `SubscriptionList`: tap = sheet with last charges + „Kein
  Abo“ (toast undo), own ones open their form, „+ Abo hinzufügen“, hidden
  ones behind „N ausgeblendet“. DB in `subscription-choices.ts`, actions in
  `subscription-actions.ts`; the Umsätze tile shows even with none found.

**Reconciliation (session 9, `src/lib/reconcile.ts` pure,
`src/lib/transaction-reconcile.ts` DB)** — runs inside `insertTransactions`,
so CSV import and bank sync both get it.
- **PayPal ↔ bank:** a bank row whose counterparty contains "PayPal" is
  paired with a PayPal row of the same household: first PayPal's funding row
  ("Bankgutschrift auf PayPal-Konto", `TRANSFER`, opposite sign), else the
  payment itself (same sign). Exact EUR amount, bank date −1…+6 days from
  PayPal, merchant match ("Ihr Einkauf bei") and smaller gap win ties,
  one-to-one. The bank row gets `matchedToId` + `ignored`, loses its
  assignment (handed to the PayPal payment if that is still in the inbox)
  and is hidden from the month list; assign/unassign refuse it. The PayPal
  payment (real merchant) is what counts. Order: rules, then pairing.
  Known limit: a purchase paid partly from the PayPal balance pairs only via
  the funding row (needs the PayPal CSV).
- **CSV ↔ bank sync:** an incoming DKB_GIRO row is dropped when a BANK_SYNC
  row of the same IBAN has the same amount/currency within ±1 day (and vice
  versa), but only inside the date range the other source covers for that
  account. Counted as `duplicates` in the import summary.

**Bank sync (`src/lib/bank/`, session 8, Enable Banking)**
- Enable Banking's free "restricted production" mode: personal use, OWN
  linked accounts only (Terms 2026-01-09). Therefore **every person brings
  their own Enable Banking app** (`BankCredential`: app id + RSA key, sealed
  with AES-256-GCM, key `BANK_ENCRYPTION_KEY` in Vercel env only, AAD binds
  each value to its row). Decided with Edu 2026-12-16.
- Off unless `BANK_ENCRYPTION_KEY` is set; then everyone with an account may
  use it, guests may not (Edu, 2026-12-29, replaced the e-mail allowlist:
  accounts are by invitation only). Setup steps: `docs/bank-sync.md`.
- `BankConnection` = one consent (household + owner + bank), session id
  sealed. `BankAccount` matched across renewals by `identificationHash`;
  the externalId uses it too (`bank:<hash53>:ref:<entry_reference>`, content
  hash fallback), so reconnecting never duplicates.
- Only the **owner** syncs, renews, removes; must still be EDITOR. Sync is
  **user-initiated only** (PSU headers, no cron: Terms forbid automated
  devices, banks allow ~4 background fetches/day). `BankAutoRefresh` in the
  dashboard layout syncs on every cold start (module flag, reset by reload
  or a killed app) and after the app was hidden ≥ 15 min
  (`auto-refresh.ts`, `visibilitychange`), never while hidden. Server
  throttle: auto 2 min, button 1 min. **Fetching is the route
  `POST /api/bank/sync` (`requestBankSync`), never a server action:** Next runs
  a page's server actions one after the other, so everything the person tapped
  after opening the app (switching the household, saving) waited for the bank.
  Anything that waits on an outside service at app start belongs in a route.
- First fetch starts after the last DKB CSV booking of the same IBAN (CSV and
  bank ids differ). The other direction (CSV of an already synced account)
  is caught at insert time, see "Reconciliation".
- Callback `/api/bank/callback`: state cookie (CSRF, path `/api/bank`, 15 min)
  → `completeConnection` → `/dashboard/umsaetze/bank?bank=<outcome>`.
- Never log bank data; errors log status + Enable Banking code only.
- **Account roles** (Edu, 2026-12-18, `BankAccount.role`, pure helpers in
  `bank/roles.ts`, DB in `bank/account-roles.ts`): BUDGET (default, counts
  in the month), SAVINGS (linked to a `SavingsAccount` via
  `savingsAccountId`, balance from `/accounts/{uid}/balances` stored in
  `balance`/`balanceAt`) or UNUSED (not fetched). A new account the bank
  reports as `SVGS` starts as SAVINGS (own savings account of the same
  name, else a new TAGESGELD one); renewals keep the role. Set by the
  connection owner in the bank page sheet (`AccountRoleSheet`,
  `setBankAccountRole`). `applyAccountRoles` (first step of
  `categorizeInbox`): bookings of SAVINGS/UNUSED accounts become ignored
  with `autoReason = OWN_ACCOUNT` (back to the inbox when the account is
  BUDGET again); a budget booking whose `counterpartyIban` is an own
  savings account becomes RUECKLAGE (out) or INCOME (in) with
  `autoReason = TRANSFER` ("Umbuchung erkannt"), unless decided by hand.
  So each transfer counts once. OWN_ACCOUNT rows are left out of the
  Umsätze month list. The savings page of a linked account shows
  "Kontostand laut Bank" and the bank bookings (`savings-bank.ts`,
  read-only rows, no Einzahlen/Abheben, earlier typed entries stay in the
  DB unshown); the overview tile shows the bank balance.
- UI (`src/components/bank/`, approved by Edu): `BankSync` on the bank page
  `/dashboard/umsaetze/bank` (the tab shows one `LinkRow` per connection,
  `ConnectionView.summary`; card per connection with status + refresh, renew when expiring, connect prompt,
  callback toast), `ConnectSheet` (passkey if missing, app id + .pem, bank list),
  `BankSettings` in Profil. Labels via `src/lib/bank/view.ts`.
- **Consent reminder** (feedback session 8, Edu chose in-app + Web Push, no
  mail): from 14 days before `validUntil` (or once invalid) the profile avatar
  shows a "!" badge (`loadConsentAttention`, `attention.ts`, active household,
  own connections only), Profil shows `ConsentHint` with "Jetzt verlängern",
  the bank page card a renew row. Web Push: `public/sw.js` (no caching,
  `no-store` header in `next.config.ts`), opt-in per device in Profil
  (`PushOptIn`, `PushSubscription` table, endpoint unique = a device follows
  whoever signs in, only known push-service hosts accepted). Daily Vercel Cron
  `/api/cron/bank-reminders` (Bearer `CRON_SECRET`) reads only our DB, never
  Enable Banking; stages 14/3/1/0 days (`reminder.ts`), the stage is claimed
  with a conditional `updateMany` before sending (at most once), renewal
  resets `remindedStage`. Off without `VAPID_PUBLIC_KEY`/`VAPID_PRIVATE_KEY`.
  Push text names only the bank (lock screen).
- Local end-to-end test: `ENABLE_BANKING_API_URL` points the client at a mock
  (never set in Vercel); `ENABLE_BANKING_REDIRECT_URL` at localhost.

## Account security (2026-12-23)

- **Limits** (`rate-limit.ts`, table `RateLimit`, keys are HMACs, no IP or
  e-mail stored): sign-in per visitor + address, per visitor, per address;
  password prompts in the settings; sign-ups and guest accounts per visitor
  and overall. Count BEFORE the work (`takeAttempt`, one atomic upsert). A new
  action that anonymous visitors can repeat needs a limit there.
- **Accounts by invitation only** (Edu's pick, 2026-12-23): `register` needs
  an open link (`next=/einladung/<token>`) and checks it BEFORE it looks up the
  address, so strangers can't learn who has an account. Two kinds of link share
  that path: a household invite (leads back to it to join) and an **account
  link** (`AccountInvite`, `account-invites.ts`, `account-invite-actions.ts`):
  one account of its own, in nobody's household, 7 days, used up in the same
  transaction that creates the user. Only a user with `User.canInvite` creates
  account links (Einstellungen > Konto > Einladen); the migration set it for the
  oldest account, there is no UI. A fresh database therefore needs its first
  user and that flag set by hand (or use the guest). Guests stay open to
  everyone. Never add an anonymous answer that depends on whether an address
  exists.
- **Passwords are checked only in `credentials.ts`** (`checkSignIn`,
  `confirmPassword`), so no check bypasses the limits. Unknown addresses cost
  the same bcrypt time as known ones.
- **`User.sessionVersion`** is part of every JWT and compared on every
  `auth()` (`session-token.ts`, via the per-request cached `loadUser`, so pages
  pay no extra query). A password change raises it: all other devices are
  signed out. The proxy has no DB and can't check it. After such a change the
  action must end in a **redirect**: rendered in the same request, the page
  still sees the old cookie and lands on `/login`.
- **Passkeys + recovery codes** (Edu's picks A + A, 2026-12-23; `passkeys.ts`,
  `recovery-codes.ts`, `one-time-token.ts`, actions `sign-in-actions.ts` /
  `security-actions.ts`, UI `components/account/`): with at least one passkey
  the password alone never signs in (checked in `checkSignIn`, so Auth.js'
  own endpoint can't skip it); the passkey alone does. 8 one-time codes stand
  in for the passkey and set a forgotten password (`/passwort-vergessen`, no
  mail service). Only scrypt hashes are stored; codes are readable once.
  Challenges and session tickets are single-use rows in `OneTimeToken`.
  `openSession(userId)` signs in WITHOUT any further check: call it only after
  the proof. Adding/deleting a passkey and new codes ask for the password.
- **Bank data needs a passkey** (Edu's pick A, 2026-12-29): `saveCredential`,
  `beginConnection` (also renewals) and `completeConnection` refuse accounts
  without one (`hasPasskey`). `ConnectSheet` starts with that step (`protect`,
  then the codes); `RenewButton` opens it on `status: "passkey"`. The last
  passkey can't be deleted while a bank is connected (`removePasskey`).
- **Passkeys belong to `monatsblick.vercel.app`** (`PRODUCTION_ORIGIN`). A new
  domain means every passkey has to be set up again.
- **Login page**: static with both faces; `data-passkey-device` on `<html>`
  (inline script, localStorage hint, `passkey-device.ts`) picks the passkey
  button or the form. New passwords need 15 characters (`password-rules.ts`),
  older ones keep working.
- `package.json` `overrides`: next-auth's optional peer wants an old
  SimpleWebAuthn for its own passkey provider, which we don't use.
- **E-mail addresses** always go through `normalizeEmail`/`emailSchema`
  (`email.ts`); the column itself is case-sensitive.
- Deleting an account or household ends its bank consents
  (`prepareSessionEnd`). Security headers incl. CSP live in `next.config.ts`;
  a new external script, image or API host must be added there.
- **Vercel Deployment Protection is on** (Standard): previews and old
  deployment URLs need Edu's Vercel login, only the production domain is
  public. Don't turn it off: old deployments run old code on the prod DB.

## Konventionen

- **Secrets nur in `.env`** (gitignored). Schema-Änderungen **immer als
  Migration**, nie per `db push`.
- Beträge: `Decimal(12,2)` in der DB, im Server-Component per `Number()`.
- Alles unter `/dashboard/…` ist durch `src/proxy.ts` (authorized-Callback in
  `auth.config.ts`) automatisch geschützt.
- **Besitzprüfung in jeder Action** über Relation-Filter auf die
  Mitgliedschaft, nie nur über die ID:
  `where: { id, month: { household: memberOf(userId, "EDITOR") } }` bzw.
  `{ id, block: { account: { household: memberOf(userId, "EDITOR") } } }`.
  Haushaltsweite Actions (Monat importieren, Konto anlegen, Vorlage leeren …)
  nehmen `requireEditableHousehold()` in `actions.ts`. Schreiben braucht
  **EDITOR**, VIEWER liest nur; ein Verstoß bricht still ab. Konto löschen
  entfernt nur Haushalte, in denen der User allein ist (`deleteSoleHouseholds`).
- **Editing, one rule for the whole app, phone and desktop:** values in lists
  (label, amount) are edited by tapping them: a filled field (`bg-sunken`,
  accent ring) with a round accent check; Enter/blur saves, Escape discards.
  **Names and emojis have a visible button „Bearbeiten"** (Edu's pick C,
  2026-12-23, replaced tap-to-rename: nobody saw it was possible) that opens a
  sheet with name, emoji and „Speichern". Always use
  **`src/components/EditableHead.tsx`** (category, Einnahmen, Rücklagen, Raten,
  household, savings account, own block); never build a second one. Hidden for
  viewers (disabled fieldset).
- **Own name + emoji of Einnahmen and Rücklagen, own emoji of the Raten row**
  (Edu, 2026-12-23, `section-labels.ts` pure, `section-label-actions.ts`):
  `Household.incomeName/incomeEmoji/reserveName/reserveEmoji/installmentEmoji`,
  null = standard, same in every month and the Monatsgrundlage. The Raten name
  stays, its emoji has nothing to do with any category. Never write
  „Einnahme(n)"/„Rücklage(n)" for the section itself: client `useSectionLabels()`,
  server `loadSectionLabels(householdId)`; `name` = the section, `one` = one
  booking in it. The general words („x % der Einnahmen", money-in filter) stay.
- **Every tap answers at once** (Edu, 2026-12-30: "das muss sitzen"): (1) press
  state for buttons and links on `:active` in `globals.css` (`hover:` does
  nothing on phones); (2) a choice that saves shows the tapped option through
  `useOptimistic`, never only the stored value; (3) a control that changes the
  URL of its own page (month, tab, filter) uses `usePendingNavigation`, which
  also fades the old content (`data-page-pending`, inside a card
  `.pending-scope`), because `loading.tsx` does not show for a changed query;
  (4) submit buttons in `<form action>` are `SubmitButton`/`ConfirmSubmit`
  (locked, spinner). Test with delayed requests, locally the server answers too
  fast to notice a missing one.
- **Input text is at least 16 px** (`text-base`, also `select` and read-only
  fields, 2026-12-30): below that iOS Safari zooms into the page on focus and
  stays zoomed. Never lock the zoom in the viewport instead (WCAG 1.4.4).
- **Undo after deleting** (2026-12-30, `entry-undo.ts`, `UndoDelete`): budget
  entries and savings movements go without a question, a toast „… gelöscht ·
  Rückgängig" (8 s) brings them back with id, bookings, rule/automatic reason
  and deposit. The delete action returns a snapshot; it comes back from the
  browser, so `restoreDeleted` checks every id in it. A new column on `Entry`
  must be added to `DeletedEntrySchema`, or undo loses it. A modal sheet makes
  a toast outside it unreachable: put `UndoToast` inside the sheet.
- **No connection, errors, unknown pages** (2026-12-30): `experimental.useOffline`
  (Next) holds navigations and server actions back while the network is down and
  sends them once it returns, so call sites need no offline handling;
  `OfflineNotice` (root layout, a popover to stay above open sheets) says so.
  Limits: a cold start without network still shows the browser's own page (no
  offline cache), and an action whose ANSWER got lost is sent again, so an
  action that creates something can in rare cases create it twice. Own `fetch()`
  calls are not covered. Any other failure lands in `error.tsx` (`dashboard/`
  keeps the tab bar; `global-error.tsx` = root layout), unknown pages in
  `not-found.tsx`; all share `MessageScreen`.
- **Category order (S6):** hold a category tile in Budget, it lifts, drag it,
  let go (`SortableColumnGrid`, pointer events, no library; a non-passive
  `touchmove` listener stops scrolling while lifted). Keyboard: Alt + arrow
  keys on a focused tile. Saved at once via `reorderColumns`
  (`column-order-actions.ts`): this month, every later month and the
  Standardplan, matched by name (`orderByNames` in `column-order.ts`; a
  column the order doesn't know stays behind its predecessor). Toast with
  „Rückgängig". Viewers (disabled fieldset) can't lift a tile.
- **Create in a sheet (T4, Edu's pick D, 2026-12-22; replaced "create at
  once, name later"):** "Neue Kategorie" (`NewCategoryTile`,
  `category-create.ts`) asks for name, emoji, Feste Beträge | Richtwert and
  amount in one sheet; "Auch in neuen Monaten" (on by default) adds it to
  later months and the Monatsgrundlage too. An empty Richtwert is stored as 0
  (null would mean "Feste Beträge"). "Neues Konto" picks the type, then
  slides to name, target and balance (first deposit "Startguthaben"). These
  fields read amounts with `parseMoney` ("2.400" = 2400 €).
- **Suggested fixed costs (T4, Edu's pick A, `column-suggestions.ts`):** in
  the running month a category tile shows "3 gefunden" for steady charges the
  plan lacks (`suggestPlanEntries`, only kind "fixed"), until its sheet was
  opened on this device (`seen-suggestions.ts`, localStorage). The sheet lists
  them ticked above "Neu"; one tap makes them repeating entries
  (`acceptSuggestions`). Inbox bookings are suggested in the Fixkosten,
  Richtwert categories get none.
- **Inside a `$transaction` never query through the global `prisma`:**
  production has `connection_limit=1`, the query would wait for the
  transaction's own connection until it times out. Pass `db` along.
- **Neuer Eintrag**: with bank data via „Neu" (`AddSheet`, see „Bookings in
  every sheet"). In the Monatsgrundlage the same „Neu" (`TemplateAdd`, Edu
  2026-12-23): it belongs to no month, so „Aus Umsätzen" COPIES name + amount
  as an entry and never touches the booking (`template-bookings.ts`, last 3
  calendar months, what the target already plans is left out). Real months
  without bank data: `AddEntry` (all share `useNewEntry`): a small „+ Eintrag" button (S2,
  2026-12-21) opens two fields „Name" + „0,00 €" (Edu's pick A 2026-12-18);
  the round check appears only once both are filled (`isNewEntryReady` in
  `new-entry.ts`), Enter saves or jumps to the empty field.
- **Sheet order (S2) + Plan und Ist in einer Liste (Edu's pick B,
  2026-12-21):** with bank data every budget sheet lists the bookings
  first („Umsätze im ‹Monat›"), each with the label of the entry it pays as
  a pill (`CategoryTransaction.entryLabel`), then only the entries still
  expected under „Noch erwartet · x €" (`EntryList split`, `splitPaid` in
  `entry-pill.ts`), the paid ones behind „N bezahlte Einträge bearbeiten",
  then „Neu" (`CategoryBookings` takes the entries as
  `children`). So no amount shows twice. Without bank data / in the Vorlage
  only the entries. In Einnahmen the carry-over is a grey line under the
  „Plan …" line, set by hand or not (T3).
- **Nichts klappt mehr:** Budget und Sparkonten bestehen aus Kacheln mit
  Sheets. Der frühere Klapp-Hook `useCollapse` (localStorage `collapse:…`) ist
  seit Session 7 entfernt; alte Schlüssel im Browser sind harmlos.
- **Layout:** alle Flex-/Grid-Elemente in Eintragszeilen brauchen **`min-w-0`**,
  sonst überlaufen die Ausgaben-Spalten ineinander (war ein echter Bug).
- Destruktives immer mit `ConfirmSubmit` (Rückfrage) und rot abgesetzt.
  Never `window.confirm`: ask with `askConfirm({ title, text, action })` (one
  `ConfirmDialog` in the dashboard layout, opens above sheets, focus starts on
  „Abbrechen"), the button named after the action (2026-12-30).
- Anzeigename/E-Mail werden **aus der DB** gelesen (nicht aus dem JWT), damit
  Profil-Änderungen sofort sichtbar sind.

## Wording (simplify S1, Edu 2026-12-17)

**Tone (Edu's approved before/after list, 2026-12-21):** write like a person
talking to „du", in short sentences, and say what happens for the user.
No „Ist", „unwiderruflich", „wird wirksam", „nicht rückwirkend". Name real
money „ausgegeben", „eingegangen" or „überwiesen"; an overspent month is
„Im Minus". A failure without a specific reason is always `FAILED`, refused
input `CHECK_INPUT` (`src/lib/messages.ts`). A field that may stay empty
ends in „(optional)", never „(freiwillig)" (Edu, 2026-12-29).

One name per number, no spreadsheet words in the UI:
- Start ring = **„noch frei"** (forecast). Budget head = **„Übrig"** in real
  months (= the Start hero, `moneyLeft`), **„Laut Plan übrig"** in the
  Vorlage, one number only; „Ist bisher" and the
  „bleibt frei" pill are gone. Savings account: „ohne Rücklagen" (never
  „frei verfügbar").
- Expense columns are **„Kategorien"** in the UI (code keeps `ExpenseColumn`),
  entries are **„Einträge"** (never „Posten").
- Category tiles (S2, Edu's pick 2026-12-21, replaced „x € frei") show the
  emoji inside the ring (`categoryIcon`), lead with what was spent, then
  „ausgegeben von y · x %" (Fixkosten: „von y abgebucht · x %"); over a set
  amount an amber pill „+x € drüber" (no percent then). Without an amount
  (empty Richtwert) only „x € ausgegeben": no ring, no percent, no warning
  (`columnStatus`). The Einnahmen tile leads with the
  income that counts (planned income before it arrives, see Budget-Kopf),
  „x € noch nicht da" or „von Plan" small; the Rücklagen tile leads with the
  actual amount, „von Plan" small. The Vorlage shows plan + share of income.
- Start (S2, Edu's pick A): the inbox is ONE row „N Umsätze prüfen" →
  `/dashboard/umsaetze/pruefen` (the sort cards live in Umsätze only);
  „Plan und Ist" stays compact: one row per category with the `columnStatus`
  text + bar, Rücklagen as „Ist von Plan". The household title shows no member
  avatars (P3: the full name needs the room; the switcher sheet keeps them).

## Farben — KEINE Farbe gehört in eine Komponente

Die Oberfläche kennt nur **Rollen**, nie Farbwerte: `bg-canvas`, `bg-surface`,
`bg-sunken`, `text-ink`, `text-muted`, `text-faint`, `bg-accent`,
`text-on-accent`, `bg-saldo`, `border-line`. Definiert sind sie **ausschließlich
in `globals.css`**, je Welt und Modus. Neue UI immer über die Rollen bauen —
kein `bg-gray-50`, kein `emerald`.

- **7 Farbwelten** (Morgen/Abend · Graphit · Marine · Rosé · Lavendel · Fjord ·
  Pfirsich, Edu 2026-12-17), jede mit Hell- und Dunkel-Satz. Quelle der Werte:
  `design/session3-lab/worlds.js` (Projektdateien). Abweichungen davon sind
  Fehler, keine Freiheit, except the light accents of Morgen, Rosé, Pfirsich
  and Lavendel (darkened 2026-12-30 so text reaches 4.5:1).
  `src/app/contrast.test.ts` checks every world; `text-faint` is only for icons
  and placeholders, red text is `red-700` in light mode. Indigo, Salbei, Pflaume und Sand sind **retired**
  (expand/contract): Das Enum kennt sie noch, `resolvePalette` zeigt dafür den
  Standard, `isPalette` lässt sie nicht mehr speichern. Ein Contract-PR setzt
  sie auf `null` und entfernt die Enum-Werte.
- **Hintergrundmuster** (Profil > Hintergrund, `PatternPicker`,
  `src/lib/patterns.ts`): 10 Muster + „Ohne" (Standard), **pro Gerät** in
  `localStorage` (`pattern`), Inline-Script im Root-Layout setzt
  `data-pattern` auf `<html>` (nur gültige Werte, „Ohne" = kein Attribut).
  Nur auf dem Canvas: `.app-canvas::before` (fixed, `z-index:-1`, Wrapper mit
  `isolation`). Die Muster sind schwarze SVG-Masken in `globals.css`, gefärbt
  mit `var(--line)`, also ohne eigene Farbwerte in jeder Welt passend.
- **`User.palette` ist nullbar**: `null` = „nie gewählt" → es gilt
  `DEFAULT_PALETTE` (Morgen/Abend) aus `src/lib/palette.ts`. Bewusst **kein**
  DB-Default — sonst wäre „nie gewählt" nicht von „genau das gewählt"
  unterscheidbar. Standard ändern = eine Zeile dort (+ der `:root`-Block in
  `globals.css`), keine Migration.
- **Hell/Dunkel** liegt dagegen in `localStorage` (hängt am Gerät, nicht am
  Geschmack). Nie umgeschaltet → **hell**, nicht die Systemeinstellung
  (Edu, 2026-12-17). `meta theme-color` = das `--canvas` der aktiven Welt und des Modus
  (`syncThemeColor` / `SYNC_THEME_COLOR_JS` in `theme-color.ts`, aufgerufen
  von `PaletteSync`, `PaletteToggle`, `ThemeToggle`; seit 2026-12-21, vorher
  nur Morgen/Abend).
- **`@theme inline`** ist Pflicht: Nur dadurch erzeugt Tailwind
  `color: var(--ink)` statt einer Indirektion — und nur dadurch funktioniert
  **`.saldo-scope`**, das die Rollen im Teilbaum der gefüllten Saldo-Kachel
  umdefiniert. So bleiben `EntryRow` & Co. darauf lesbar, ohne Sondervariante.
- **Rot und Grün bleiben hart kodiert**: Löschen/Fehler = rot, Erfolg = grün.
  Das sind Aussagen, keine Akzente, und sollen in jeder Welt gleich lesen.
- **Gemeinsame Bausteine in `src/components/styles.ts`** (`tile`, `tileAccent`,
  `tileFlush`, `filledHeader`, `tileHeading`, `bigNumber`, `sumRow`,
  `primaryButton`, `fieldClass` …). Kacheln immer daher nehmen.
- **`tileBase` enthält absichtlich KEINEN Hintergrund.** Stehen `bg-surface` und
  `bg-saldo` am selben Element, entscheidet die Reihenfolge im **erzeugten
  Stylesheet**, nicht die im `className` — daran ist die Saldo-Kachel schon
  einmal unsichtbar geworden. Nicht „aufräumen".
- **Einstellungen (S7, Edu's pick A, 2026-12-20):** `/dashboard/profil`
  is titled „Einstellungen“ and split by `SettingsTabs` (segmented control
  of links, `replace`, so Back leaves the page): Darstellung · Bank (only
  with bank sync) · Konto. The Budget tab is gone since P3 (it only linked
  the Monatsgrundlage, now in the Monat tab; `?tab=budget` falls back to the
  first tab). `ConsentHint` stays above the tabs; reminders and push link to
  `?tab=bank`. New settings go into one of these tabs.
- **App-Shell (Session 6, `src/components/shell/`)**: Das Dashboard-Layout
  rendert Seitenleiste (ab `lg`) und schwebende Tab-Leiste (darunter); beide
  lesen dieselben Ziele aus `nav-items.tsx` (Monat · Umsätze ·
  Verlauf · Sparen; Start and Budget merged, see "Monat tab"; the Monatsgrundlage is a button in the Monat tab). Jede Seite rendert ihren Kopf selbst:
  **`AppHeader`** (Haushalts-Titel + optionales Werkzeug wie `MonthChip` +
  Profil-Avatar) für Tabs, **`SubPageHeader`** (Zurück-Link + Titel) für
  Unterseiten. Hell/Dunkel und Farbwelt sitzen im Profil. Skeletons:
  `loading.tsx` je Route mit `MonthSkeleton`/`PageSkeleton`. Revalidieren
  nach Budget-Änderungen über `revalidatePath("/dashboard", "layout")`.
- **CSV import only in Einstellungen > Bank** (review 2026-12-21): Umsätze,
  its empty state and the guided setup do not offer it (the first setup step is
  „Bank verbinden", not for guests). Kept for PayPal's export,
  which names the shop behind „PayPal Europe".
- **„+ Umsatz" left the Umsätze tab** (review 2026-12-21; Edu wants manual
  bookings only from the Budget sheets, wiring pending): `QuickAddSheet` legt seit
  Session 7 einen **manuellen Umsatz** (`source = MANUAL`, Ist) im Monat der
  Seite an (`?y=&m=`, sonst aktueller Monat), schon zugeordnet: Ausgabe in eine
  Spalte oder Einnahme. Der Plan bleibt unberührt. Buchungsdatum über
  `manualBookingDate` (heute, sonst letzter/erster Tag des Monats). Optionen
  lädt das Sheet beim Öffnen (`loadQuickAddOptions`), speichern über
  `addQuickEntry`. Felder sind controlled, weil React ein `<form action>` nach
  jedem Submit leert. Für VIEWER ausgeblendet.
- **Umsätze tab layout A (Edu's pick, 2026-12-17):** `InboxStack` (one inbox
  card on a visual stack, counter "2 / 4" since the page opened; tapping the card's head, not its
  buttons, opens `/dashboard/umsaetze/pruefen` with every inbox card), the 4 newest
  transactions of the month + "Alle X Umsätze" (`/dashboard/umsaetze/alle`),
  then bank + rules as `LinkRow`s (`ui/LinkRow.tsx`). Tapping a rule opens
  `/dashboard/umsaetze/regeln/[ruleId]`: target card ("Ändern" = `RuleSheet`)
  and every transaction the rule assigned (`ruleId`), by month
  (`loadRuleTransactions`). Delete there returns to the list, which shows the
  undo toast (`rule-undo.ts` hands the deleted rule over in module state).
  Rule label helpers live in `rule-labels.ts` (server pages call them; a
  `"use client"` module can't export plain functions to the server).
- **Umsätze-UI (`src/components/transactions/`)**: `InboxList` (Karten mit
  zwei Vorschlags-Knöpfen + „…" für alle Optionen), `BookingSheet` (Detail
  eines Umsatzes, siehe „One booking detail sheet"),
  `TransactionList` (Monatsliste, Tippen = umordnen/zurück), `ImportSheet`
  (Upload + Ergebnis), alles über `useAssign` (Action, Zeile sofort weg,
  Toast mit „Rückgängig" = `unassignTransaction`). Zuordnen lernt die Regel
  automatisch (mit Edu entschieden). Vorschlag: letzte Spalte des Händlers,
  sonst die Spalte mit ähnlichstem typischem Betrag (`closestColumnByAmount`).
  Toast-Baustein: `Toast` + `useToast` in `ui/`. Start zeigt eine
  „Umsätze prüfen"-Zeile und „Plan und Ist" je Spalte, Budget eine Ist-Zeile unter jeder
  Spaltensumme. Monat importieren wendet danach die Regeln an.
- **Gast**: `seedTransactions` liest `buildDemoStatement` (synthetischer
  DKB-Export, `src/lib/demo-statement.ts`) über den echten Import-Pfad ein,
  mit `DEMO_RULES`. `/beispiel-umsaetze.csv` liefert dieselbe Datei für den
  Vormonat zum Ausprobieren (öffentlich, keine Nutzerdaten).
- **Farbwelten-Wähler = Dropdown** (`PaletteToggle`, war früher ein
  Durchschalt-Knopf), mit einem **Vorschau-Punkt je Welt**. Diese Punkte sind
  die **einzige weitere Ausnahme** von „Farbe nur als Rolle": Weil das Menü alle
  Welten gleichzeitig zeigt, stehen ihre Akzentwerte als `.swatch-<welt>`-
  Klassen (hell **und** dunkel) in `globals.css`. Ändert sich ein `--accent`,
  gehört der passende Swatch mitgeändert. **Nicht** in eine Komponente ziehen,
  und nicht als „toten Code" entfernen.
- **Ausgaben-Spalten = Kacheln + Sheet** (`src/components/budget/`, Richtung C,
  von Edu gewählt 2026-12-16): 2er-Raster (Container-Query: 3 bzw. 4 Spalten
  breiter), je Kachel ein kleiner `ProgressRing` (Ist/Plan, überzogen =
  `warning`), Ist, „von Plan", „x € frei/drüber" (`columnStatus`). In der
  Vorlage (kein Ist) zeigt der Ring den Anteil an den Einnahmen. Tippen öffnet
  ein `Sheet` mit den Posten (`EntryRow`/`AddEntry` wie gehabt), Name und Emoji über
  „Bearbeiten“, Gedrückthalten verschiebt die Kachel, „Spalte löschen" unten. Der Auslöser ist `TileTrigger`, bewusst ein
  `<a role=button>`: `ReadOnlyScope` sperrt alle Buttons, ein Link bleibt für
  VIEWER klickbar. „Neue Spalte" ist die getönte Kachel am Ende des Rasters.
- **Budget-Kopf = Variante B** (Edu, 2026-12-17): `SaldoSummary` (schlanker
  Saldo ohne gefüllte Kachel, Pille „bleibt frei"/„über Plan", ein
  Aufteilungs-Balken Ausgaben · Rücklagen · frei) und zwei `SectionTile`s
  (Einnahmen, Rücklagen → Sheet mit den Posten, Übertrag-Zeile im
  Einnahmen-Sheet). Echte Monate zeigen überall **Plan und Ist**
  (`budgetSummary`). **Geplante Einnahmen zählen sofort** (Edu,
  2026-12-19, `countedIncome`): Die Einnahmen-Kachel zeigt groß Übertrag +
  je Einnahme-Eintrag max(Plan, verknüpftes Ist) + Geldeingänge ohne Eintrag
  (= Ist + offene Plan-Beträge). Negative entries (typed corrections such
  as "Vormonat −74,98") always count with their plan amount (2026-12-21,
  July diff). Ein früh eingegangenes Nebeneinkommen
  verdeckt so kein fehlendes Gehalt. Darunter „x € noch nicht da", solange
  etwas fehlt, sonst „von Plan"; das Sheet nennt „eingegangen" (nur Ist).
  Übertragskette und Start bleiben unverändert. Die Vorlage zeigt nur den
  Plan.
- **Budget-Limit je Spalte** (Edu, 2026-12-17): `ExpenseColumn.budgetLimit`
  (nullbar). Gesetzt ersetzt es die Summe der Posten als Plan der Spalte
  (`columnPlan`, `totalsOfView`, `computeTotals(entries, limits)`), also auch
  im Saldo und in der Übertrags-Kette. Monat importieren kopiert es. UI
  seit 2026-12-18: Umschalter „Feste Beträge | Richtwert" im Spalten-Sheet
  (siehe Richtwerte), unter „Richtwert" keine Einträge. Zurück auf „Feste
  Beträge" parkt Limit, Wochenwert und Auto in `parkedLimit/parkedWeekly/
  parkedAuto` (nur der aktive Modus zählt), zurück auf „Richtwert" holt sie
  wieder (`switchEstimateMode`, `setColumnLimit` mit `mode`; Edu
  2026-12-19). Vergessen wird der Richtwert nur, wenn man das Feld leert
  (gespeichert beim Verlassen des Felds, nicht mitten im Tippen).
  `buildCopy` kopiert auch den geparkten Wert.
- **Vorlage-Kopf = V2**: Erklärung hinter dem ⓘ (`TemplateInfoButton`, ohne
  Hintergrund), „Rest in Folgemonat mitnehmen" (`CarryOverSwitch`, Edu 2026-12-23) und „Vorlage
  leeren" als Chips (beide auf Edus Wunsch behalten).
- **Start**: Rücklagen stehen nicht als Balken („übrig" las sich wie
  Ausgabegeld), sondern als Zeile „laut Budget-Plan" mit Ist daneben. Der
  Betrag unter dem Ring folgt `User.freeAmountPeriod` (DAY | WEEK, Profil >
  Darstellung, am Konto wie die Farbwelt), Rechnung in `free-amount.ts`
  (Woche = Tag × 7, höchstens der freie Betrag). Das Wort „Verplant" bleibt
  (nur ohne Bankdaten; mit Bankdaten steht dort „Noch offen", Session A2).

## Monat tab (Edu's pick C, 2026-12-21)

- Start and Budget are ONE tab „Monat“ at `/dashboard` (they showed the same
  number and opened the same sheets). Order: `MoneyLeftHero` (+ `HeldIncomeNote`),
  inbox row, heading „Monat“ with the **Monatsgrundlage button** right-aligned
  (`MonthBasisButton`), Einnahmen and Rücklagen as two tiles
  (`SectionTile variant="card"`, built like the category tiles), the tinted
  „Geht in den ‹Monat›“ card (`CarryOutRow`) when a next month exists, then the
  category tiles (`SortableColumnGrid`) and the delete links (P3, Edu's pick
  A + heading from C, 2026-12-21).
- **Monatsgrundlage** = the UI name of the template (was „Standardplan“;
  code and route keep `template`/`/dashboard/vorlage`). The button shows icon
  + text until its first tap on this device; back on the Monat tab the label
  then slides away 600 ms after the button is fully on screen, so the person
  sees it become the icon (Edu, 2026-12-21). localStorage `monthBasisSeen`:
  `1` = opened, animation still due; `2` = played, the root layout's inline
  script then sets `data-month-basis-seen` on `<html>` before paint
  (`month-basis-hint.ts`, Tailwind `in-data-month-basis-seen:`).
- **Header (P3):** `AppHeader` shows the full household name (no member
  avatars any more) and the profile avatar; a page tool (`MonthChip`) gets its
  own full-width row below on phones („Dezember 2026“), a chip from lg.
- `BudgetBoard` renders the Monat layout when the page passes `head`;
  without it (Monatsgrundlage) it keeps Budget variant B (`SaldoSummary` +
  two tiles). `/dashboard/budget` only redirects.

## Design-System (Prototyp Richtung C · Fokus)

- **Basis-Bausteine in `src/components/ui/`** (Barrel `index.ts`): `Button`
  (+ `buttonClasses` für Links), `Card`, `StatTile`, `Chip`,
  `SegmentedControl`, `TextField`, `AmountField`, `ProgressBar`,
  `ProgressRing`, `Sheet` (natives `<dialog>` mit `showModal`; Griff/Titel
  nach unten ziehen schließt, `html:has(dialog[open])` sperrt den
  Hintergrund-Scroll; das Sheet fokussiert sich selbst, nie das erste Feld,
  damit die Handy-Tastatur nicht ungefragt aufspringt, also kein `autoFocus`;
  mindestens 40 % hoch; Griff + Titel sind sticky, schließen also auch
  gescrollt; verschachtelte Sheets schließen einzeln, weil React `close`/
  `cancel` an Vorfahren-Dialoge weiterreicht und `isOwnDialogEvent` das
  filtert). `outline`-Knöpfe und die „Neu"-Kacheln sind
  seit 2026-12-18 gefüllt (`bg-ink/7`, kein Rand; Edu: dünne Ränder wirkten altmodisch), `TabBar`
  (schwebend). Neue Screens (ab Session 6) bauen NUR darauf auf.
- **Tokens in `globals.css` (`@theme inline`)**: `font-ui` (Inter via
  `next/font`, Variable `--font-inter`), Typo `text-display|title|headline|
  section|body|callout|caption|micro`, Radien `rounded-field|tile|card|sheet`,
  `shadow-float`, `ease-standard|enter`, `animate-sheet-in|fade-in`,
  Dauern `duration-(--motion-fast|base|slow)`. `prefers-reduced-motion` wird
  global respektiert. Abstände = Tailwinds 4-px-Raster.
- **Bedeutungs-Rollen `positive` / `warning`** je Welt. Überzogen = `warning`
  (weiches Bernstein), **nie Rot**. Rot bleibt Löschen/Fehler.
- **Farbwelt Morgen (hell) / Abend (dunkel)** = `Palette.MORGEN`, steht als
  `[data-palette="morgen"]` in `globals.css` und ist **`DEFAULT_PALETTE`**
  (auch der `:root`-Fallback). Steht im Menü an erster Stelle.
- **App-Icon „Money Bunny" + PWA** (Edus Idee): weißer Hase mit €-Münze auf
  Petrol. Master `public/icons/money-bunny.svg`, Favicon `src/app/icon.svg`,
  `src/app/apple-icon.png`, PNGs 192/512 + maskable (Motiv auf 78 %
  verkleinert, Android schneidet rund zu). `src/app/manifest.ts` macht die App
  installierbar (Chrome braucht seit v108 keinen Service Worker mehr).
  `theme_color` = Morgen-Canvas (nicht Petrol, sonst färbt Android die
  Gestenleiste grün), dazu `viewport-fit=cover` im Root-Layout.
  Prüfen: CDP `Page.getInstallabilityErrors` gegen `next start` muss leer sein.
- **Vorschau: `/design`** (öffentlich, `noindex`, nur Beispieldaten, braucht
  keine DB) zeigt alle Bausteine in Morgen/Abend.

## Routen

| Route | Inhalt |
|---|---|
| `/dashboard` | Monat (Start + Budget merged): hero „Wirklich übrig", Umsätze prüfen, „Monat" + Monatsgrundlage button, Einnahmen/Rücklagen tiles, „Geht in den ‹Monat›" card, category tiles, delete month; redirects to the guided setup when nothing exists, `?y=&m=` |
| `/dashboard/umsaetze` | Inbox „zu prüfen" (alle Monate) als Stapel, 4 neueste Umsätze des Monats, Bank/Regeln-Zeilen, `?y=&m=` |
| `/dashboard/umsaetze/pruefen` | Alle zu prüfenden Umsätze als Karten untereinander (Tippen auf den Kopf der Stapel-Karte) |
| `/dashboard/umsaetze/alle` | Alle Umsätze: Suche, Kategorie, Art, Zeitraum (`?q=&kat=&typ=&von=&bis=`) |
| `/dashboard/umsaetze/suche` | Redirect to `/dashboard/umsaetze/alle` (keeps the filters) |
| `/dashboard/umsaetze/abos` | Abos & Verträge (erkannt aus den Umsätzen) |
| `/dashboard/umsaetze/haendler` | Händlernamen: eigene Namen für Händler (gelten überall, auch künftig) |
| `/dashboard/umsaetze/haendler/[key]` | Ein Händler: Zahlen, Umbenennen, Kategorie, Passt so, alle Umsätze nach Monat |
| `/dashboard/umsaetze/bank` | Bankverbindungen (Status, abrufen, verlängern, verbinden), Ziel des Bank-Callbacks |
| `/dashboard/umsaetze/regeln/[ruleId]` | Eine Regel: Ziel ändern/löschen, alle von ihr zugeordneten Umsätze |
| `/dashboard/budget` | Redirect to `/dashboard` (keeps `?y=&m=`) |
| `/dashboard/verlauf` | Verlauf: Ausgaben je Kategorie über Monate/Wochen, Highlight, Top-Händler ohne Fixkosten (`?zeit=4w\|8w\|3m\|6m\|12m`, `?y=&m=`) |
| `/dashboard/verlauf/kategorie` | Eine Kategorie über die Zeit gegen ihren Richtwert, Händler (`?name=&zeit=`) |
| `/dashboard/vorlage` | Monatsgrundlage (the template) — same layout, reached from the button beside „Monat“ |
| `/dashboard/raten` | Raten: load per month, running, coming and paid-off ones, new Rate (`?rate=<id>` opens one, `?aus=grundlage`) |
| `/dashboard/einrichten` | Guided setup: bank, salary, categories; only while the household has no plan |
| `/dashboard/sparkonten` | Übersicht: Kachel je Konto (Typ-Icon, Saldo, Untertitel), „Neues Konto" mit Typwahl |
| `/dashboard/sparkonten/[accountId]` | Ein Konto: Kontostand + Einzahlen/Abheben, Rücklagen aus dem Budget („Eingezahlt"), Bewegungen nach Monat, Zahnrad oben (Name/Art/Löschen) |
| `/dashboard/profil` | Einstellungen mit Reitern (`?tab=darstellung|bank|konto`, `settings-tabs.ts`): Darstellung, Bankverbindungen + CSV-Import, Konto as a list, each row opens a sheet (Name, E-Mail, Passkeys, Codes, Passwort, Abmelden, Löschen) |
| `/dashboard/haushalt` | Aktiver Haushalt: Name, Mitglieder + Rollen, Einladen (`?einladen=1` öffnet das Sheet), Verlassen/Löschen |
| `/beispiel-umsaetze.csv` | Öffentlich: synthetischer DKB-Export des Vormonats (Gast-Demo) |
| `/passwort-vergessen` | Public: new password with a recovery code |
| `/einladung/[token]` | Öffentlich, `noindex`, `no-referrer`: Einladung ansehen, annehmen oder erst anmelden/registrieren; ein Konto-Link zeigt hier direkt die Registrierung |

## Stand & offene Punkte

- **Gemerged in `main`:** PR #2 (Excel-Budgetlogik), #3 (Profil),
  #4 + #6 (flexible Spalten), #5 (Sparkonten).
- **Farbwelten + Bento-Layout sind umgesetzt** (7 Welten, hell/dunkel,
  Palette-Dropdown mit Vorschau-Punkten) — der frühere `design`-Branch ist damit
  abgeschlossen.
- **Branch `small-additions`:** Klappzustand seitenbezogen gespeichert,
  Farbwelten-Wähler als Dropdown mit Vorschau-Punkten, Eingabefeld-Fläche in
  Ausgaben-Spalten (`onSunken`), und die **Vorlage wirkt nicht mehr rückwirkend**
  (automatischer Sync + `customized`-Flag entfernt; ein Monat übernimmt die
  Vorlage nur beim Import).
- **Aktueller Branch `klappstatus`** (diese Session): Der Klappzustand wandert
  von `User.collapsed` (DB) **aufs Gerät** (`localStorage`). `User.collapsed`,
  die Server-Action `setBlockCollapsed` und alle `defaultOpen`/`collapsed`-Props
  aus den Seiten sind entfernt (Migration `20260806120000_drop_user_collapsed`).
- **Bento-Layout ist umgesetzt** (nicht mehr nur Mockup): PC = Einnahmen oben
  links, Saldo oben rechts, Ausgaben volle Breite darunter. Handy = Saldo,
  Einnahmen, Ausgaben. Anteilsbalken (Anteil an den Einnahmen) bei den
  Abzügen; die Ausgaben-Spalten zeigen Plan/Ist als Ring-Kacheln.
- **E-Mail-Änderung ohne Verifizierungs-Mail** (passwortgeschützt, sofort
  wirksam). Echte Verifizierung bräuchte einen Mail-Dienst (Resend/SMTP) +
  Token-Flow — bewusst vertagt.
- **Deployment ist live** (Vercel + Supabase, Production-Deploy bei jedem Merge
  nach `main`). Env-Vars in Vercel: `DATABASE_URL`, `DIRECT_URL`,
  `AUTH_SECRET` je einmal für Production und einmal für Preview (eigene
  Preview-DB, siehe oben). Migrationen laufen
  automatisch im Production-Build (siehe „Umgebung & Verifikation").
- **Gast-Modus ist umgesetzt** (`src/lib/guest.ts`). Zweck: Recruitern die App
  ohne Registrierung zeigen. Entschieden gegen eine reine localStorage-Lösung
  (wäre eine zweite Implementierung der halben App und würde ausgerechnet die
  Server-Logik verstecken, die das Projekt interessant macht). Umsetzung wie
  empfohlen: anonymes Konto in der DB (`isGuest`), **mit Beispieldaten** (ein
  leerer Gast zeigt nichts) und Lazy-Cleanup alter Gäste beim nächsten
  Gast-Login — kein Cron nötig. Speicher ist kein Argument: ~10 KB pro Gast.
- **`/login`, `/register`, `/passwort-vergessen`, `/design` sind statisch** (CDN, kein Function-Kaltstart).
  Deshalb liest das Root-Layout **keine Session**: Es rendert immer
  `DEFAULT_PALETTE`; die Farbwelt des Nutzers setzt erst das Dashboard-Layout
  über `PaletteSync` (Inline-Script beim Hard-Load, `useLayoutEffect` bei
  Client-Navigation, Reset beim Verlassen). Keine Session-/Cookie-Lesung ins
  Root-Layout zurückholen, sonst wird jede Seite wieder dynamisch. Der Proxy
  läuft nur noch auf `/dashboard/:path*`.
- **Kein „Systemeinstellung folgen":** Ohne eigene Wahl ist die App hell,
  dunkel nur nach Umschalten im Profil (seit 2026-12-17).
- **Haushalte (Session 3):** Datenmodell + Autorisierung + Datenübernahme
  (jeder User → persönlicher Haushalt, OWNER). Noch keine UI: Einladen,
  Rollen ändern und Umschalter folgen in Session 4. Offen für Session 4: Was
  passiert, wenn der letzte OWNER eines geteilten Haushalts sein Konto löscht
  (gelöst in Session 4: automatische Übergabe). Prüf-SQL nach der
  Migration: `scripts/verify-households.sql` (nur SELECT, prod-sicher).
