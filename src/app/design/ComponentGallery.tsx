"use client";

import { useState } from "react";

import { IconHome, IconList, IconPie, IconPiggy } from "@/components/icons";
import {
  AmountField,
  Button,
  Card,
  Chip,
  ProgressBar,
  ProgressRing,
  SegmentedControl,
  Sheet,
  StatTile,
  TabBar,
  TextField,
  type TabItem,
} from "@/components/ui";
import { formatEuro } from "@/lib/format";

// Sample numbers from the approved prototype (household "Ich", Dec 2026).
const INCOME = 2850 + 64.2;
const BUDGET = [
  { name: "Fixkosten", plan: 1240, spent: 1240 },
  { name: "Lebensmittel", plan: 380, spent: 214.6 },
  { name: "Freizeit", plan: 250, spent: 268.4 },
  { name: "Abos", plan: 90, spent: 61.97 },
] as const;
const RUECKLAGEN = 300;

const TABS: TabItem[] = [
  { href: "/design", label: "Start", icon: <IconHome /> },
  { href: "/design#umsaetze", label: "Umsätze", icon: <IconList /> },
  { href: "/design#budget", label: "Budget", icon: <IconPie /> },
  { href: "/design#sparen", label: "Sparen", icon: <IconPiggy /> },
];

const CATEGORIES = BUDGET.map((b) => b.name);
const WHEN = ["Heute", "Gestern", "Datum wählen"] as const;

function Section({ id, title, children }: { id?: string; title: string; children: React.ReactNode }) {
  return (
    <section id={id} className="mt-8 scroll-mt-6">
      <h2 className="mx-1 mb-3 text-section">{title}</h2>
      {children}
    </section>
  );
}

export function ComponentGallery() {
  const [addOpen, setAddOpen] = useState(false);
  const [kind, setKind] = useState<"out" | "in">("out");
  const [category, setCategory] = useState<string | null>(null);
  const [when, setWhen] = useState<string>("Heute");

  const used = BUDGET.reduce((sum, b) => sum + Math.max(b.plan, b.spent), 0) + RUECKLAGEN;
  const spent = BUDGET.reduce((sum, b) => sum + b.spent, 0);
  const free = INCOME - used;

  return (
    <div data-palette="morgen" className="min-h-dvh bg-canvas font-ui text-ink">
      <main className="mx-auto max-w-[430px] px-5 pt-5 pb-36">
        <p className="mx-1 text-caption font-semibold text-muted">Design-System · Vorschau</p>
        <h1 className="mx-1 mt-1 text-title">Bausteine</h1>
        <p className="mx-1 mt-1 text-body text-muted">
          Farbwelt Morgen (hell) und Abend (dunkel, folgt dem System). Beispieldaten aus dem Prototyp.
        </p>

        <Section title="Ring und Kennzahlen">
          <ProgressRing value={used} max={INCOME} label="Anteil der Einnahmen, der verplant oder ausgegeben ist">
            <span className="text-caption font-medium text-muted">frei verfügbar</span>
            <span className="mt-0.5 text-display tabular-nums">{formatEuro(free)}</span>
            <span className="mt-1 text-caption text-muted tabular-nums">≈ {formatEuro(free / 15)} / Tag</span>
          </ProgressRing>
          <div className="mt-5 grid grid-cols-3 gap-2">
            <StatTile label="Einnahmen" value={formatEuro(INCOME)} />
            <StatTile label="Ausgegeben" value={formatEuro(spent)} />
            <StatTile label="Verplant" value={`${Math.round((used / INCOME) * 100)} %`} />
          </div>
        </Section>

        <Section id="umsaetze" title="Karte mit Aktionen">
          <Card>
            <div className="flex items-center justify-between">
              <span className="text-body font-bold">3 Umsätze zu prüfen</span>
              <Button variant="ghost" size="sm">Alle</Button>
            </div>
            <div className="mt-1 flex justify-between gap-3 text-[17px] font-bold">
              <span className="min-w-0 truncate">REWE</span>
              <span className="tabular-nums">{formatEuro(-42.37)}</span>
            </div>
            <div className="mt-0.5 text-caption text-muted">Bank · Heute</div>
            <div className="mt-3.5 flex gap-2">
              <Button className="flex-1">Lebensmittel</Button>
              <Button variant="secondary" className="flex-1">Freizeit</Button>
            </div>
          </Card>
        </Section>

        <Section id="budget" title="Plan und Ist">
          <Card className="flex flex-col gap-3.5">
            {BUDGET.map((b) => {
              const over = b.spent > b.plan;
              const rest = over
                ? `${formatEuro(b.spent - b.plan)} drüber`
                : `${formatEuro(b.plan - b.spent)} übrig`;
              return (
                <div key={b.name}>
                  <div className="flex justify-between gap-3 text-callout">
                    <span className="min-w-0 truncate font-semibold">{b.name}</span>
                    <span className={over ? "text-warning tabular-nums" : "text-muted tabular-nums"}>{rest}</span>
                  </div>
                  <ProgressBar
                    className="mt-2"
                    value={b.spent}
                    max={b.plan}
                    label={b.name}
                    valueText={`${formatEuro(b.spent)} von ${formatEuro(b.plan)}`}
                  />
                </div>
              );
            })}
          </Card>
          <p className="mx-1 mt-2 text-caption text-muted">
            Überzogen = weiches Bernstein, nie Alarm-Rot.
          </p>
        </Section>

        <Section title="Knöpfe">
          <Card className="flex flex-col gap-2">
            <Button block size="lg">Speichern</Button>
            <Button block variant="secondary">Zweitweg</Button>
            <Button block variant="outline">Vorlage bearbeiten</Button>
            <div className="flex gap-2">
              <Button size="sm" variant="ghost">Abbrechen</Button>
              <Button size="sm" disabled>Deaktiviert</Button>
            </div>
          </Card>
        </Section>

        <Section id="sparen" title="Eingaben und Auswahl">
          <Card className="flex flex-col gap-4">
            <SegmentedControl
              label="Art des Umsatzes"
              value={kind}
              onChange={setKind}
              options={[
                { value: "out", label: "Ausgabe" },
                { value: "in", label: "Einnahme" },
              ]}
            />
            <TextField label="Wofür" placeholder="z. B. Bäcker" autoComplete="off" />
            <TextField label="Name" defaultValue="" hint="Sieht nur dein Haushalt." />
            <TextField label="Betrag" defaultValue="12,3,4" error="Bitte einen Betrag wie 12,34 eingeben." />
            <div role="group" aria-label="Kategorie" className="flex flex-wrap gap-2">
              {CATEGORIES.map((c) => (
                <Chip key={c} selected={category === c} onClick={() => setCategory(c)}>
                  {c}
                </Chip>
              ))}
            </div>
          </Card>
        </Section>

        <Section title="Bottom-Sheet">
          <Button block variant="outline" onClick={() => setAddOpen(true)}>
            Sheet „Neuer Umsatz“ öffnen
          </Button>
          <p className="mx-1 mt-2 text-caption text-muted">Oder der Plus-Knopf unten rechts.</p>
        </Section>
      </main>

      <TabBar items={TABS} activeHref="/design" onAdd={() => setAddOpen(true)} />

      <Sheet open={addOpen} onClose={() => setAddOpen(false)} title="Neuer Umsatz" hideTitle>
        <SegmentedControl
          label="Art des Umsatzes"
          value={kind}
          onChange={setKind}
          options={[
            { value: "out", label: "Ausgabe" },
            { value: "in", label: "Einnahme" },
          ]}
        />
        <AmountField label="Betrag in Euro" className="mt-4" />
        <TextField label="Wofür" placeholder="z. B. Bäcker" autoComplete="off" className="mt-3" />
        <div className="mt-3.5 text-caption font-semibold text-muted" id="cat-label">Kategorie</div>
        <div role="group" aria-labelledby="cat-label" className="mt-2 flex flex-wrap gap-2">
          {(kind === "in" ? ["Einnahmen"] : CATEGORIES).map((c) => (
            <Chip key={c} selected={category === c} onClick={() => setCategory(c)}>
              {c}
            </Chip>
          ))}
        </div>
        <div role="group" aria-label="Datum" className="mt-3 flex flex-wrap gap-2">
          {WHEN.map((w) => (
            <Chip key={w} selected={when === w} onClick={() => setWhen(w)}>
              {w}
            </Chip>
          ))}
        </div>
        <Button block size="lg" className="mt-5" onClick={() => setAddOpen(false)}>
          Speichern
        </Button>
      </Sheet>
    </div>
  );
}
