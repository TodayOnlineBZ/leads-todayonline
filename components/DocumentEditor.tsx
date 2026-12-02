"use client";
import { useState } from "react";
import BusyButton from "@/components/BusyButton";
import { centsToInput, formatEuro, parseEuroToCents } from "@/lib/domain";
import { DEFAULT_MAINTENANCE, DEFAULT_MONTH_TEXT, DEFAULT_PLANNING, DEFAULT_PLANNING_INTRO, priceTotals, pricingOf, termAmounts, type Maintenance, type PlanStep, type Pricing } from "@/lib/proposalDefaults";

type Pair = { titel: string; tekst: string };
export type EditableDocument = { kop: string; kop_accent?: string; voorwoord: string[]; voordelen: Pair[]; aanpak: Pair[]; deadline?: string | null; planning?: PlanStep[] | null; planning_intro?: string | null; onderhoud?: Maintenance | null; betaling?: [string, string] | null; prijs?: Pricing | null };

type Line = { omschrijving: string; bedrag: string; soort: "eenmalig" | "maand" };
type Term = { procent: string; moment: string };
// Leest een bedrag uit het veld; 0 mag, bijvoorbeeld voor iets dat inbegrepen is.
const toCents = (v: string) => (/^\s*(€\s*)?0+([.,]0+)?\s*$/.test(v) ? 0 : parseEuroToCents(v));

export default function DocumentEditor({ proposalId, document: d, priceCents, discountPercent, onSaved, onCancel }: { proposalId: string; document: EditableDocument; priceCents: number; discountPercent: number; onSaved: () => Promise<void> | void; onCancel: () => void }) {
  const start = pricingOf(d, priceCents);
  const [lines, setLines] = useState<Line[]>(() => start.posten.map((x) => ({ omschrijving: x.omschrijving, bedrag: centsToInput(x.cents) || "0", soort: x.soort })));
  const [terms, setTerms] = useState<Term[]>(() => start.termijnen.map((x) => ({ procent: String(x.procent), moment: x.moment })));
  const [monthText, setMonthText] = useState(start.maand_tekst || DEFAULT_MONTH_TEXT);
  const parsed = lines.map((x) => ({ omschrijving: x.omschrijving.trim(), cents: toCents(x.bedrag), soort: x.soort }));
  const valid = parsed.every((x) => x.cents !== null && !Number.isNaN(x.cents));
  const totals = valid ? priceTotals({ posten: parsed as Pricing["posten"], termijnen: [], maand_tekst: "" }, discountPercent) : null;
  const percentSum = terms.reduce((t, x) => t + (Number(x.procent) || 0), 0);
  const amounts = totals ? termAmounts(totals.final, terms.map((x) => ({ procent: Number(x.procent) || 0, moment: x.moment }))) : [];
  const setLine = (i: number, change: Partial<Line>) => setLines((old) => old.map((x, j) => (j === i ? { ...x, ...change } : x)));
  const setTerm = (i: number, change: Partial<Term>) => setTerms((old) => old.map((x, j) => (j === i ? { ...x, ...change } : x)));
  const [doc, setDoc] = useState(() => ({
    ...d,
    kop_accent: d.kop_accent ?? "",
    planning: (d.planning?.length ? d.planning : DEFAULT_PLANNING).map((s) => ({ ...s })),
    planning_intro: d.planning_intro ?? d.deadline ?? DEFAULT_PLANNING_INTRO,
    onderhoud: { ...(d.onderhoud ?? DEFAULT_MAINTENANCE) },
  }));
  const [error, setError] = useState("");
  const patch = (change: Partial<typeof doc>) => setDoc((old) => ({ ...old, ...change }));
  const pairList = (key: "voordelen" | "aanpak", label: string) => (
    <fieldset className="doc-group">
      <legend>{label}</legend>
      {doc[key].map((row, i) => (
        <div className="q" key={i}>
          <label htmlFor={`${key}T${i}`}>Titel {i + 1}</label><input id={`${key}T${i}`} value={row.titel} onChange={(e) => patch({ [key]: doc[key].map((x, j) => (j === i ? { ...x, titel: e.target.value } : x)) })} />
          <label htmlFor={`${key}X${i}`}>Tekst {i + 1}</label><textarea id={`${key}X${i}`} value={row.tekst} onChange={(e) => patch({ [key]: doc[key].map((x, j) => (j === i ? { ...x, tekst: e.target.value } : x)) })} />
        </div>
      ))}
    </fieldset>
  );
  async function save() {
    setError("");
    if (!valid) { setError("Een bedrag bij de investering klopt niet. Schrijf het als 2500 of 2.500,50."); return; }
    const once = parsed.some((x) => x.soort === "eenmalig" && (x.cents ?? 0) > 0);
    if (once && percentSum !== 100) { setError(`De percentages bij de betaling zijn samen ${percentSum}%. Dat moet 100% zijn.`); return; }
    const prijs = { posten: parsed, termijnen: terms.map((x) => ({ procent: Number(x.procent), moment: x.moment.trim() })), maand_tekst: monthText };
    const res = await fetch("/api/admin/proposals/document-edit", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: proposalId, document: { ...doc, prijs } }), signal: AbortSignal.timeout(30_000) }).catch(() => null);
    const data = res ? await res.json().catch(() => ({})) : {};
    if (!res?.ok) { setError(String(data.error ?? "Opslaan is niet gelukt. Je tekst staat er nog, dus probeer het opnieuw.")); return; }
    await onSaved();
  }
  return (
    <div className="confirm-box doc-editor" id="documentEditor">
      <p className="hint">Dit geldt alleen voor dit voorstel. De klant ziet de tekst na opslaan, als de link online staat. Controleer bedragen goed: ze komen precies zo in de uitwerking en de offerte.</p>
      <fieldset className="doc-group">
        <legend>Onderhoud</legend>
        <label className="check-line"><input id="docMaintenanceOn" type="checkbox" checked={doc.onderhoud.tonen} onChange={(e) => patch({ onderhoud: { ...doc.onderhoud, tonen: e.target.checked } })} /> Toon onderhoud in de uitwerking en de offerte</label>
        {doc.onderhoud.tonen && <>
          <div className="q"><label htmlFor="docMTitle">Titel</label><input id="docMTitle" value={doc.onderhoud.titel} onChange={(e) => patch({ onderhoud: { ...doc.onderhoud, titel: e.target.value } })} /></div>
          <div className="q"><label htmlFor="docMAmount">Bedrag</label><input id="docMAmount" value={doc.onderhoud.bedrag} onChange={(e) => patch({ onderhoud: { ...doc.onderhoud, bedrag: e.target.value } })} /></div>
          <div className="q"><label htmlFor="docMUnit">Achter het bedrag</label><input id="docMUnit" value={doc.onderhoud.eenheid} onChange={(e) => patch({ onderhoud: { ...doc.onderhoud, eenheid: e.target.value } })} /></div>
          <div className="q"><label htmlFor="docMText">Tekst</label><textarea id="docMText" value={doc.onderhoud.tekst} onChange={(e) => patch({ onderhoud: { ...doc.onderhoud, tekst: e.target.value } })} /></div>
        </>}
      </fieldset>
      <fieldset className="doc-group">
        <legend>Planning</legend>
        <div className="q"><label htmlFor="docPlanIntro">Inleiding</label><textarea id="docPlanIntro" value={doc.planning_intro} onChange={(e) => patch({ planning_intro: e.target.value })} /></div>
        {doc.planning.map((step, i) => (
          <div className="q" key={i}>
            <label htmlFor={`docStepW${i}`}>Stap {i + 1}: wanneer</label><input id={`docStepW${i}`} value={step.wanneer} onChange={(e) => patch({ planning: doc.planning.map((x, j) => (j === i ? { ...x, wanneer: e.target.value } : x)) })} />
            <label htmlFor={`docStepT${i}`}>Stap {i + 1}: titel (leeg laten om weg te halen)</label><input id={`docStepT${i}`} value={step.titel} onChange={(e) => patch({ planning: doc.planning.map((x, j) => (j === i ? { ...x, titel: e.target.value } : x)) })} />
            <label htmlFor={`docStepX${i}`}>Stap {i + 1}: tekst</label><textarea id={`docStepX${i}`} value={step.tekst} onChange={(e) => patch({ planning: doc.planning.map((x, j) => (j === i ? { ...x, tekst: e.target.value } : x)) })} />
          </div>
        ))}
      </fieldset>
      <fieldset className="doc-group" id="docPricing">
        <legend>Investering</legend>
        <p className="hint">Deze posten worden ook de prijs van dit voorstel en de regels van de offerte in Moneybird. Kies per post of het eenmalig is of per maand.{discountPercent > 0 ? ` De korting van ${discountPercent}% geldt alleen voor eenmalige posten.` : ""}</p>
        {lines.map((line, i) => (
          <div className="q price-line" key={i}>
            <label htmlFor={`docLineD${i}`}>Post {i + 1}: omschrijving</label><input id={`docLineD${i}`} value={line.omschrijving} onChange={(e) => setLine(i, { omschrijving: e.target.value })} />
            <label htmlFor={`docLineA${i}`}>Post {i + 1}: bedrag, exclusief btw</label><input id={`docLineA${i}`} inputMode="decimal" autoComplete="off" value={line.bedrag} onChange={(e) => setLine(i, { bedrag: e.target.value })} />
            <label htmlFor={`docLineS${i}`}>Post {i + 1}: soort</label><select id={`docLineS${i}`} value={line.soort} onChange={(e) => setLine(i, { soort: e.target.value === "maand" ? "maand" : "eenmalig" })}><option value="eenmalig">Eenmalig</option><option value="maand">Per maand</option></select>
            {lines.length > 1 && <button className="btn alt small" type="button" onClick={() => setLines((old) => old.filter((_, j) => j !== i))}>Post {i + 1} verwijderen</button>}
          </div>
        ))}
        {lines.length < 12 && <div className="actions"><button className="btn alt small" id="docLineAdd" type="button" onClick={() => setLines((old) => [...old, { omschrijving: "", bedrag: "", soort: "eenmalig" }])}>Post toevoegen</button></div>}
        <p className="hint" id="docPriceTotal" role="status">{totals ? [totals.once > 0 ? `Eenmalig ${formatEuro(totals.final)}${totals.discount > 0 ? ` na ${discountPercent}% korting` : ""}` : "", totals.month > 0 ? `per maand ${formatEuro(totals.month)}` : ""].filter(Boolean).join(", ").replace(/^p/, "P") || "Nog geen bedrag." : "Een bedrag klopt nog niet."}</p>
        {totals && totals.month > 0 && <div className="q"><label htmlFor="docMonthText">Uitleg bij de maandbedragen</label><textarea id="docMonthText" value={monthText} onChange={(e) => setMonthText(e.target.value)} /></div>}
      </fieldset>
      {(!totals || totals.once > 0) && <fieldset className="doc-group" id="docTerms">
        <legend>Betaling van het eenmalige bedrag</legend>
        <p className="hint">Bijvoorbeeld 50% en 50%, of één moment met 100%. Samen nu {percentSum}%.</p>
        {terms.map((term, i) => (
          <div className="q" key={i}>
            <label htmlFor={`docTermP${i}`}>Moment {i + 1}: percentage</label><input id={`docTermP${i}`} inputMode="numeric" value={term.procent} onChange={(e) => setTerm(i, { procent: e.target.value.replace(/[^0-9]/g, "") })} />
            <label htmlFor={`docTermM${i}`}>Moment {i + 1}: wanneer{amounts[i] != null && percentSum === 100 ? ` (${formatEuro(amounts[i])})` : ""}</label><input id={`docTermM${i}`} value={term.moment} onChange={(e) => setTerm(i, { moment: e.target.value })} />
            {terms.length > 1 && <button className="btn alt small" type="button" onClick={() => setTerms((old) => old.filter((_, j) => j !== i))}>Moment {i + 1} verwijderen</button>}
          </div>
        ))}
        {terms.length < 4 && <div className="actions"><button className="btn alt small" id="docTermAdd" type="button" onClick={() => setTerms((old) => [...old, { procent: "", moment: "" }])}>Betaalmoment toevoegen</button></div>}
      </fieldset>}
      <fieldset className="doc-group">
        <legend>Voorkant en voorwoord</legend>
        <div className="q"><label htmlFor="docKop">Kop</label><input id="docKop" value={doc.kop} onChange={(e) => patch({ kop: e.target.value })} /></div>
        <div className="q"><label htmlFor="docAccent">Oranje woord uit de kop</label><input id="docAccent" value={doc.kop_accent} onChange={(e) => patch({ kop_accent: e.target.value })} /></div>
        {doc.voorwoord.map((p, i) => <div className="q" key={i}><label htmlFor={`docIntro${i}`}>Alinea {i + 1}</label><textarea id={`docIntro${i}`} value={p} onChange={(e) => patch({ voorwoord: doc.voorwoord.map((x, j) => (j === i ? e.target.value : x)) })} /></div>)}
      </fieldset>
      {pairList("voordelen", "In het kort")}
      {pairList("aanpak", "De aanpak")}
      {error && <p className="status err" role="status" id="docEditError">{error}</p>}
      <div className="actions"><BusyButton className="btn" id="docEditSave" type="button" busyText="Opslaan…" onAction={save}>Teksten opslaan</BusyButton><button className="btn alt" type="button" onClick={onCancel}>Annuleren</button></div>
    </div>
  );
}
