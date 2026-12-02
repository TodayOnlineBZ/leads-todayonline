// Standaardteksten van de uitwerking. Per voorstel aan te passen via Teksten bewerken.
export type Maintenance = { tonen: boolean; titel: string; bedrag: string; eenheid: string; tekst: string };
export type PlanStep = { wanneer: string; titel: string; tekst: string };

export const DEFAULT_MAINTENANCE: Maintenance = {
  tonen: true,
  titel: "Optioneel onderhoud",
  bedrag: "€ 35",
  eenheid: "per maand, exclusief btw",
  tekst: "Standaard hosting, domeinnaam, onderhoud en wijzigingen waar nodig. Bij grotere aanpassingen nemen we contact op om te kijken wat er precies moet gebeuren. Jaarlijks vooraf gefactureerd, voor het eerst op de tweede factuur na livegang.",
};
export const DEFAULT_PLANNING: PlanStep[] = [
  { wanneer: "KOMENDE WEEK", titel: "Kennismaken", tekst: "Na akkoord op de offerte plannen we een moment om alles vooraf samen door te nemen." },
  { wanneer: "WEEK 1", titel: "Uitwerken", tekst: "We leggen de inhoud vast en maken het design concreet." },
  { wanneer: "WEEK 2", titel: "Bouwen en feedback", tekst: "De site komt op een testadres te staan, met een feedbackronde voor de laatste aanpassingen." },
  { wanneer: "WEEK 2 TOT 3", titel: "Livegang", tekst: "Zodra we samen tevreden zijn, gaat de nieuwe website live." },
];
export const DEFAULT_PLANNING_INTRO = "We rekenen op 2 tot 3 weken, als de teksten, het beeld en de feedback op tijd beschikbaar zijn.";
export const DEFAULT_PAYMENT: [string, string] = ["Na akkoord op de offerte", "Na livegang van de website"];

export type PriceLine = { omschrijving: string; cents: number; soort: "eenmalig" | "maand" };
export type PayTerm = { procent: number; moment: string };
export type Pricing = { posten: PriceLine[]; termijnen: PayTerm[]; maand_tekst: string };
export const DEFAULT_BUILD_LINE = "Bouw van de website, oplevering en standaard SEO-optimalisatie";
export const DEFAULT_MONTH_TEXT = "Hiermee zet ik de website online en zorg ik voor de hosting. Maandelijks gefactureerd, exclusief btw.";
type PricedDoc = { betaling?: [string, string] | null; prijs?: Partial<Pricing> | null } | null | undefined;

// De prijsopbouw van een voorstel. Oudere voorstellen hebben er geen: dan één post met de prijs en 50/50.
export function pricingOf(doc: PricedDoc, priceCents: number): Pricing {
  const p = doc?.prijs;
  const pay = doc?.betaling ?? DEFAULT_PAYMENT;
  return {
    posten: p?.posten?.length ? p.posten.map((x) => ({ ...x })) : [{ omschrijving: DEFAULT_BUILD_LINE, cents: priceCents, soort: "eenmalig" }],
    termijnen: p?.termijnen?.length ? p.termijnen.map((x) => ({ ...x })) : [{ procent: 50, moment: pay[0] }, { procent: 50, moment: pay[1] }],
    maand_tekst: p?.maand_tekst ?? DEFAULT_MONTH_TEXT,
  };
}

// Korting geldt alleen voor de eenmalige posten.
export function priceTotals(pricing: Pricing, discountPercent: number) {
  const once = pricing.posten.filter((x) => x.soort === "eenmalig").reduce((t, x) => t + x.cents, 0);
  const month = pricing.posten.filter((x) => x.soort === "maand").reduce((t, x) => t + x.cents, 0);
  const final = Math.round((once * (100 - discountPercent)) / 100);
  return { once, discount: once - final, final, month };
}

// Bedrag per termijn; de laatste termijn krijgt de afronding, zodat het totaal altijd klopt.
export function termAmounts(total: number, terms: PayTerm[]) {
  let rest = total;
  return terms.map((t, i) => {
    const cents = i === terms.length - 1 ? rest : Math.round((total * t.procent) / 100);
    rest -= cents;
    return cents;
  });
}

const lower = (t: string) => t.charAt(0).toLowerCase() + t.slice(1);
const euro = (cents: number) => new Intl.NumberFormat("nl-NL", { style: "currency", currency: "EUR" }).format(cents / 100);
export function offerClosing(doc: (PricedDoc & { onderhoud?: Maintenance | null }) | null | undefined, priceCents = 0, discountPercent = 0) {
  const m = doc?.onderhoud ?? DEFAULT_MAINTENANCE;
  const pricing = pricingOf(doc, priceCents);
  const totals = priceTotals(pricing, discountPercent);
  const parts: string[] = [];
  if (totals.once > 0) {
    const t = pricing.termijnen;
    parts.push(t.length === 1 ? `Betaling: het volledige bedrag ${lower(t[0].moment)}.` : `Betaling: ${t.map((x, i) => `${x.procent}% ${lower(x.moment)}`).join(", ").replace(/, ([^,]*)$/, " en $1")}.`);
  }
  if (totals.month > 0) {
    const lines = pricing.posten.filter((x) => x.soort === "maand");
    parts.push(`Per maand: ${lines.map((x) => `${x.omschrijving} ${euro(x.cents)}`).join(", ")}${lines.length > 1 ? `, samen ${euro(totals.month)}` : ""} per maand, exclusief btw. ${pricing.maand_tekst}`.replace(/\s+/g, " ").trim());
  }
  if (m.tonen) parts.push(doc?.onderhoud
    ? `${m.titel}: ${m.bedrag} ${m.eenheid}. ${m.tekst} Dit bedrag is geen onderdeel van het totaal van deze offerte.`.replace(/\s+/g, " ").trim()
    : "Optioneel onderhoud: € 35 per maand, exclusief btw, voor standaard hosting, domeinnaam, onderhoud en wijzigingen waar nodig. Bij grotere aanpassingen nemen we contact op om te kijken wat er precies moet gebeuren. Dit onderhoud is geen onderdeel van het totaalbedrag van deze offerte. Kiest u ervoor, dan wordt het jaarlijks vooraf gefactureerd en voor het eerst meegenomen op de tweede factuur na livegang.");
  return parts.join("\n\n");
}
