import { formatEuro, type Values } from "@/lib/domain";
import type { ProposalDocument } from "@/lib/proposalAi";
import { DEFAULT_MAINTENANCE, DEFAULT_PLANNING, DEFAULT_PLANNING_INTRO, priceTotals, pricingOf, termAmounts } from "@/lib/proposalDefaults";

const escapeHtml = (value: unknown) =>
  String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c] as string));
const nlDate = (at: string | Date) => new Date(at).toLocaleDateString("nl-NL", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Amsterdam" });

const COMMON_HEADERS = { "Content-Type": "text/html; charset=utf-8", "X-Robots-Tag": "noindex, nofollow", "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" };

// De MVP komt van een AI-model: de sandbox isoleert hem volledig van de inlog en de rest van de app.
export const mvpHeaders = {
  ...COMMON_HEADERS,
  "Content-Security-Policy": "sandbox allow-scripts allow-popups; default-src 'none'; style-src 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com data:; img-src data: https:; script-src 'unsafe-inline'; form-action 'none'; base-uri 'none'",
};
// Een eigen bestand mag bekende bibliotheken laden. Ook dan blijft het volledig afgeschermd van de leadtool.
const CDN = "https://cdnjs.cloudflare.com https://cdn.jsdelivr.net https://unpkg.com https://cdn.tailwindcss.com https://code.jquery.com";
export const ownMvpHeaders = {
  ...COMMON_HEADERS,
  "Content-Security-Policy": `sandbox allow-scripts allow-popups; default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' ${CDN}; style-src 'unsafe-inline' https://fonts.googleapis.com ${CDN}; font-src https://fonts.gstatic.com data: ${CDN}; img-src data: blob: https:; media-src data: blob: https:; connect-src ${CDN}; form-action 'none'; base-uri 'none'`,
};
export const pageHeaders = {
  ...COMMON_HEADERS,
  "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self'; form-action 'none'; base-uri 'none'",
};

// De balk staat in de normale paginastroom en scrolt mee weg. Een sticky header begint daardoor vanzelf eronder;
// een fixed of absolute header staat tegen de bovenrand en wordt hier onder de balk geschoven.
const MVP_BANNER_SCRIPT = `(function(){
var bar=document.getElementById("todayonline-mvp-balk");if(!bar)return;
var fixed=new Map(),moved=new Set();
function scan(){
  var h=bar.offsetHeight;
  document.querySelectorAll("body *").forEach(function(el){
    if(el===bar||bar.contains(el)||fixed.has(el)||moved.has(el))return;
    var cs=getComputedStyle(el);
    if(cs.position!=="fixed"&&cs.position!=="absolute")return;
    var r=el.getBoundingClientRect();
    if(!r.height||r.height>innerHeight*.5||r.width<innerWidth*.5)return;
    if(cs.position==="fixed"){if(r.top<=1&&parseFloat(cs.top)<=1)fixed.set(el,parseFloat(cs.top)||0);return;}
    var parent=el.offsetParent;
    if((!parent||parent===document.body||parent===document.documentElement)&&getComputedStyle(document.body).position==="static"&&r.top+scrollY<h){el.style.setProperty("top",((parseFloat(cs.top)||0)+h)+"px","important");moved.add(el);}
  });
}
function place(){
  var offset=Math.max(0,bar.offsetHeight-scrollY);
  fixed.forEach(function(top,el){el.style.setProperty("top",(top+offset)+"px","important");});
}
function all(){scan();place();}
var last=0;
addEventListener("scroll",function(){var now=Date.now();if(now-last>300){last=now;scan();}place();},{passive:true});
addEventListener("resize",all);
addEventListener("DOMContentLoaded",all);
addEventListener("load",function(){all();setTimeout(all,500);});
})();`;

export function withMvpBanner(html: string, expiresAt: string) {
  const banner = `<div id="todayonline-mvp-balk" style="position:relative;z-index:2147483647;display:block;box-sizing:border-box;width:100%;margin:0;background:#0f3d2e;color:#f5f7f4;font:14px/1.4 Arial,sans-serif;padding:8px 16px;text-align:center">Eerste opzet door TodayOnline, geldig tot ${escapeHtml(nlDate(expiresAt))}</div><script>${MVP_BANNER_SCRIPT}</script>`;
  return /<body[^>]*>/i.test(html) ? html.replace(/<body[^>]*>/i, (m) => m + banner) : banner + html;
}

export function statusPage(title: string, text: string) {
  return `<!doctype html><html lang="nl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(title)}</title></head>
<body style="margin:0;background:#f5f7f4;color:#15261e;font:16px/1.5 Arial,sans-serif"><div style="background:#0f3d2e;padding:24px;text-align:center"><img src="/logo.png" alt="TodayOnline" height="36"></div>
<main style="max-width:520px;margin:48px auto;padding:0 20px"><h1 style="font-size:26px;line-height:1.2">${escapeHtml(title)}</h1><p>${escapeHtml(text)}</p><p>Mail gerust naar <a href="mailto:bart@todayonline.nl" style="color:#b4500c">bart@todayonline.nl</a>.</p></main></body></html>`;
}

const WORK = [
  ["kinnie-benelux.nl", "Kinnie Benelux", "Webshop", ["Webshop", "Shopify"], "Online winkel voor Kinnie, de bitterzoete, alcoholvrije frisdrank uit Malta, op een eigen Shopify-thema.", "green"],
  ["albertus.nl", "Albertus Magnus", "Vereniging", ["Web development", "Technische ondersteuning"], "Website van de Groningse studentenvereniging Albertus Magnus.", "slot"],
  ["buddyrun-noord.nl", "Buddy Run Noord", "Evenement", ["Website-ontwerp", "Development"], "Een obstacle run in Groningen voor mensen met een verstandelijke beperking en hun buddy's.", "orange"],
] as const;

type DocInput = { values: Values; document: ProposalDocument; priceCents: number; discountPercent: number; finalCents: number; createdAt: string; expiresAt: string; mvpUrl: string };

// Huisstijl: TodayOnline Brand Sheet v1.0 (kleuren, League Spartan / Instrument Sans / Geist Mono, balk, hairlines, pills).
const DOC_CSS = `
:root{--green:#083422;--orange:#FE6F24;--otext:#B84A0E;--paper:#F5F8F5;--white:#fff;--ink:#10231C;--muted:#56675F;--line:#DBE3DD;--ls:#B4C2B9;--slot:#E9EFEA;--og:#EEF4EF;--ogm:#A9C0B4;--gl:#2B5646;--night:#0B1511}
*{box-sizing:border-box}html{color-scheme:light}body{margin:0;background:#dfe6e1;color:var(--ink);font:15px/1.6 "Instrument Sans",Arial,sans-serif}
a{color:var(--otext)}h1,h2,h3{font-family:"League Spartan",Arial,sans-serif;font-weight:700;letter-spacing:-.03em;line-height:1;color:var(--green);margin:0}
.mono{font:500 12px/1.4 "Geist Mono",ui-monospace,monospace;text-transform:uppercase;letter-spacing:.06em}
.page,.cover{width:100%;max-width:794px;margin:24px auto;background:var(--white);box-shadow:0 2px 14px rgba(8,52,34,.14);overflow:hidden}
.page{min-height:1123px;display:flex;flex-direction:column;padding:32px 56px 26px}
.run{display:flex;justify-content:space-between;align-items:center;gap:16px;color:var(--muted);margin-bottom:34px}.run img{height:22px;width:22px}.run span{text-align:right}
.body{flex:1;display:grid;gap:34px;align-content:start;min-width:0}.foot{display:flex;justify-content:space-between;border-top:1px solid var(--line);padding-top:10px;margin-top:30px;color:var(--muted)}.foot b{font-weight:500;color:var(--green)}
.chap{display:flex;align-items:center;gap:12px;margin:0 0 14px;color:var(--otext)}.chap i{display:block;width:28px;height:2px;background:var(--orange)}
h2{font-size:40px;text-wrap:balance}h2:before{content:"";display:block;width:56px;height:8px;background:var(--orange);margin-bottom:18px}.intro{color:var(--muted);margin:14px 0 0;max-width:58ch}
.cover{display:flex;flex-direction:column;min-height:1123px;background:var(--green);color:var(--og);position:relative;isolation:isolate}
.cover:before{content:"";position:absolute;inset:0;z-index:-1;background-image:linear-gradient(var(--gl) 1px,transparent 1px),linear-gradient(90deg,var(--gl) 1px,transparent 1px);background-size:64px 64px;opacity:.45;-webkit-mask-image:linear-gradient(180deg,#000 0%,transparent 78%);mask-image:linear-gradient(180deg,#000 0%,transparent 78%)}
.cover-top{flex:1;padding:48px 56px;display:flex;flex-direction:column}.cover-top>img{height:34px;width:auto;align-self:flex-start}
.cover-tag{margin-top:14px;color:var(--ogm)}.cover-main{margin-top:auto;padding-top:150px}.cover .chap{color:var(--orange)}
.cover h1{font-size:64px;color:var(--white);max-width:11em;text-wrap:balance}.cover h1 em{font-style:normal;background:linear-gradient(var(--orange),var(--orange)) 0 96%/100% 8px no-repeat;padding-bottom:4px}.cover-sub{font-size:17px;max-width:32em;margin:26px 0 0;color:var(--og)}
.cover-band{padding:30px 56px 34px;border-top:1px solid var(--gl)}
.meta{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:18px;font-size:14px;color:var(--white)}.meta b{display:block;font-weight:500;color:var(--ogm);margin-bottom:6px}.band-foot{display:flex;justify-content:space-between;gap:16px;margin-top:44px;font-size:12px;color:var(--ogm)}
.two{display:grid;grid-template-columns:minmax(0,1.5fr) minmax(0,1fr);gap:28px;align-items:start}.dark{background:var(--green);color:var(--og);border-radius:14px;padding:26px}.dark h2,.dark h3{color:var(--white)}.dark .chap{color:var(--orange)}.dark h2:before{background:var(--orange)}
.side h3{font-size:24px;margin-bottom:12px}.side p{font-size:13.5px;margin:0 0 16px;color:var(--og)}.fact{display:flex;justify-content:space-between;gap:10px;border-top:1px solid var(--gl);padding:9px 0;font-size:13px}.fact span{color:var(--ogm)}.fact b{font-weight:600;color:var(--white)}
.sign{display:flex;align-items:center;gap:14px;margin-top:20px;font-size:13px}.sign img{width:56px;height:56px;border-radius:50%;object-fit:cover;border:2px solid var(--green)}.sign b{display:block;font-size:14px}
.benefits{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:20px 28px;margin-top:20px}.benefit{border-top:1px solid var(--gl);padding-top:12px;font-size:13.5px}.benefit b{display:block;font-size:14.5px;color:var(--white);margin-bottom:2px}.benefit span{color:var(--og)}
.rows{display:grid;margin-top:20px}.row{display:grid;grid-template-columns:44px minmax(0,1fr);border-top:1px solid var(--line);padding:18px 0}.row>b{font:500 12px "Geist Mono",ui-monospace,monospace;letter-spacing:.06em;color:var(--otext);padding-top:6px}.row h3{font-size:22px;margin-bottom:7px}.row p{margin:0}
.promise{border:2px dashed var(--orange);border-radius:14px;padding:18px 22px;font:700 22px/1.15 "League Spartan",Arial,sans-serif;letter-spacing:-.03em;color:var(--green)}
.cta{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:14px;background:var(--paper);border:1px solid var(--line);border-radius:10px;padding:18px 20px}.cta b{display:block;font:700 18px/1.1 "League Spartan",Arial,sans-serif;letter-spacing:-.03em;color:var(--green);margin-bottom:4px}.cta small{color:var(--muted)}.pill{background:var(--orange);color:var(--green);font-weight:600;border-radius:999px;padding:10px 20px;text-decoration:none;white-space:nowrap}
.timeline{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:16px;margin-top:24px}.step{border-top:2px solid var(--green);padding-top:12px;font-size:13px}.step:last-child{border-top-color:var(--orange)}.num{display:block;font:500 12px "Geist Mono",ui-monospace,monospace;letter-spacing:.06em;color:var(--muted);margin-bottom:8px}.step small{display:block;font:500 11px "Geist Mono",ui-monospace,monospace;letter-spacing:.06em;text-transform:uppercase;color:var(--otext)}.step b{display:block;font:700 18px/1.1 "League Spartan",Arial,sans-serif;letter-spacing:-.03em;color:var(--green);margin:4px 0 6px}.step p{margin:0;color:var(--muted)}
.tiles{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:14px;margin-top:20px}.tile{background:var(--slot);border-radius:10px;padding:16px;font-size:13.5px}.tile h3{font-size:19px;margin-bottom:6px}.tile p{margin:0;color:var(--muted)}
.work{display:grid;grid-template-columns:190px minmax(0,1fr);gap:20px;border-top:1px solid var(--line);padding-top:16px}.shot{border-radius:10px;padding:10px 14px 16px;min-height:132px;display:flex;flex-direction:column;justify-content:space-between}.shot i{font:500 10px "Geist Mono",ui-monospace,monospace;font-style:normal;letter-spacing:.04em;opacity:.8}.shot b{font:700 24px/1 "League Spartan",Arial,sans-serif;letter-spacing:-.03em}.shot small{display:block;font:500 10px "Geist Mono",ui-monospace,monospace;letter-spacing:.06em;text-transform:uppercase;margin-top:6px}.green{background:var(--green);color:var(--white)}.slot{background:var(--slot);color:var(--green)}.orange{background:var(--orange);color:var(--green)}.work h3{font-size:22px}.tags{display:flex;flex-wrap:wrap;gap:6px;margin:8px 0}.tags span{background:var(--slot);color:var(--green);border-radius:999px;font-size:11.5px;padding:2px 10px}.work p{margin:0 0 6px;font-size:13.5px}.work a{font-size:13px;font-weight:600;text-decoration:none}
table{width:100%;border-collapse:collapse;margin-top:16px}th{font:500 11px "Geist Mono",ui-monospace,monospace;text-transform:uppercase;letter-spacing:.06em;text-align:left;color:var(--muted);padding:6px 0;border-bottom:2px solid var(--green)}td{padding:12px 0;border-bottom:1px solid var(--line);vertical-align:top}th:last-child,td:last-child{text-align:right;white-space:nowrap;padding-left:14px;font-variant-numeric:tabular-nums}tr.total td{font:700 22px "League Spartan",Arial,sans-serif;letter-spacing:-.03em;color:var(--green);border-bottom:0}
.money{display:grid;grid-template-columns:minmax(0,1.1fr) minmax(0,1fr);gap:18px;align-items:start}.money.single{grid-template-columns:minmax(0,1fr)}.money h3{font-size:22px;margin-bottom:8px}.pay{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}.pay div{background:var(--slot);border-radius:10px;padding:12px;font-size:12.5px;color:var(--muted)}.pay b{display:block;font:700 22px "League Spartan",Arial,sans-serif;letter-spacing:-.03em;color:var(--green)}.keep{background:var(--slot);border-radius:10px;padding:16px;font-size:13px}.keep b{font:700 24px "League Spartan",Arial,sans-serif;letter-spacing:-.03em;color:var(--green)}.keep p{margin:6px 0 0;color:var(--muted)}
.next{display:grid;grid-template-columns:minmax(0,1.3fr) minmax(0,1fr);gap:22px}.next p{margin:8px 0 0;font-size:13.5px;color:var(--og)}.next a{color:var(--orange)}.next dl{display:grid;grid-template-columns:auto minmax(0,1fr);gap:6px 14px;margin:0;font-size:13px}.next dt{color:var(--ogm)}.next dd{margin:0;overflow-wrap:anywhere;color:var(--white)}
@media(max-width:720px){body{background:#fff}.page,.cover{margin:0;box-shadow:none;min-height:0;border-bottom:8px solid var(--slot)}.page{padding:20px 16px}.cover-top{padding:28px 16px 34px}.cover-main{padding-top:90px}.cover-band{padding:24px 16px}.cover h1{font-size:42px}h2{font-size:32px}.two,.money,.next{grid-template-columns:minmax(0,1fr)}.benefits,.meta,.work{grid-template-columns:minmax(0,1fr)}.timeline{grid-template-columns:minmax(0,1fr)!important}.run span{display:none}}
@page{size:A4;margin:0}@media print{body{background:#fff;-webkit-print-color-adjust:exact;print-color-adjust:exact}.page,.cover{margin:0;box-shadow:none;max-width:none;break-after:page;min-height:296mm}}
`;

export function documentPage({ values, document: d, priceCents, discountPercent, finalCents, createdAt, expiresAt, mvpUrl }: DocInput) {
  const org = escapeHtml(values.organisatie);
  const contact = (values.contact ?? "").trim();
  const firstName = contact.split(/\s+/)[0];
  // De kop is modeltekst: eerst escapen, dan pas één woord accentueren.
  const safeKop = escapeHtml(d.kop);
  const accent = (d.kop_accent ?? "").trim();
  const kop = accent && safeKop.includes(escapeHtml(accent)) ? safeKop.replace(escapeHtml(accent), `<em>${escapeHtml(accent)}</em>`) : safeKop;
  const TOTAL = 6;
  const page = (n: number, body: string) => `<section class="page"><header class="run mono"><img src="/voorstel/mark.svg" alt="TodayOnline"><span>Toelichting bij de offerte · ${org}</span></header><div class="body">${body}</div><footer class="foot mono"><span>TodayOnline · todayonline.nl</span><b>${String(n).padStart(2, "0")} / ${String(TOTAL).padStart(2, "0")}</b></footer></section>`;
  const head = (label: string, title: string, intro = "") => `<p class="chap mono"><i></i>${label}</p><h2>${title}</h2>${intro ? `<p class="intro">${intro}</p>` : ""}`;
  const steps = d.planning?.length ? d.planning : DEFAULT_PLANNING;
  const maintenance = d.onderhoud ?? DEFAULT_MAINTENANCE;
  const pricing = pricingOf(d, priceCents);
  const totals = priceTotals(pricing, Number(discountPercent));
  const terms = termAmounts(totals.final, pricing.termijnen);
  const once = pricing.posten.filter((x) => x.soort === "eenmalig");
  const monthly = pricing.posten.filter((x) => x.soort === "maand");
  const planIntro = d.planning_intro ?? d.deadline ?? DEFAULT_PLANNING_INTRO;
  return `<!doctype html><html lang="nl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Toelichting bij de offerte - ${org}</title>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Geist+Mono:wght@500&family=Instrument+Sans:wght@400;500;600&family=League+Spartan:wght@600;700&display=swap">
<style>${DOC_CSS}</style></head><body>
<section class="cover"><div class="cover-top"><img src="/voorstel/logo-dark.svg" alt="TodayOnline"><span class="cover-tag mono">Toelichting bij de offerte</span><div class="cover-main"><p class="chap mono"><i></i>Nieuwe website</p><h1>${kop}</h1><p class="cover-sub">Toelichting op de aanpak, planning en investering voor de nieuwe website van ${org}.</p></div></div>
<div class="cover-band"><div class="meta"><div><b class="mono">Voor</b>${org}${contact ? `<br>t.a.v. ${escapeHtml(contact)}` : ""}</div><div><b class="mono">Datum</b>${escapeHtml(nlDate(createdAt))}</div><div><b class="mono">Van</b>Bart Ziemerink<br>TodayOnline</div></div><div class="band-foot mono"><span>Hoort bij de offerte en licht die inhoudelijk toe.</span><span>todayonline.nl</span></div></div></section>
${page(2, `<div class="two"><div><p class="chap mono"><i></i>Voorwoord</p><h2>Beste ${escapeHtml(firstName || values.organisatie)},</h2>${d.voorwoord.map((p) => `<p>${escapeHtml(p)}</p>`).join("")}<div class="sign"><img src="/voorstel/bart.jpg" alt=""><span><b>Bart Ziemerink</b>Eigenaar TodayOnline · todayonline.nl</span></div></div>
<aside class="dark side"><p class="chap mono"><i></i>Even voorstellen</p><h3>Eén vast aanspreekpunt</h3><p>Bij TodayOnline schakel je rechtstreeks met mij: van het eerste gesprek tot de livegang en daarna.</p><div class="fact"><span>Standplaats</span><b>Amsterdam</b></div><div class="fact"><span>Actief sinds</span><b>2019</b></div><div class="fact"><span>Gemaakt</span><b>25+ websites</b></div></aside></div>
<div class="dark"><p class="chap mono"><i></i>Wat het jullie oplevert</p><h2>In het kort</h2><div class="benefits">${d.voordelen.map((v) => `<div class="benefit"><b>${escapeHtml(v.titel)}</b><span>${escapeHtml(v.tekst)}</span></div>`).join("")}</div></div>`)}
${page(3, `<div>${head("01 / De aanpak", "Zo pakken we het aan.")}<div class="rows">${d.aanpak.map((v, i) => `<div class="row"><b>${"ABCDEF"[i] ?? ""}</b><div><h3>${escapeHtml(v.titel)}</h3><p>${escapeHtml(v.tekst)}</p></div></div>`).join("")}</div></div>
<p class="promise">Scope, kosten en planning liggen vast voordat ik ga bouwen.</p>
<div class="cta"><div><b>Bekijk de eerste opzet van jullie nieuwe homepage</b><small>Dit is een eerste richting, geldig tot ${escapeHtml(nlDate(expiresAt))}.</small></div><a class="pill" href="${escapeHtml(mvpUrl)}">Open de opzet ↗</a></div>`)}
${page(4, `<div>${head("02 / Planning", "Van akkoord naar livegang.", escapeHtml(planIntro))}<div class="timeline" style="grid-template-columns:repeat(${steps.length},minmax(0,1fr))">${steps.map((step, i) => `<div class="step"><span class="num">${String(i + 1).padStart(2, "0")}</span><small>${escapeHtml(step.wanneer)}</small><b>${escapeHtml(step.titel)}</b><p>${escapeHtml(step.tekst)}</p></div>`).join("")}</div></div>
<div class="cta"><div><b>Waarom de eerste week zo belangrijk is</b><small>Zodra de bouw begint, zijn grote wijzigingen lastiger door te voeren. Een goede voorbereiding zorgt ervoor dat we daarna vlot en gericht kunnen bouwen.</small></div></div>
<div>${head("03 / Techniek", "Ook achter de schermen op orde.")}<div class="tiles"><div class="tile"><h3>Oplevering</h3><p>Ik controleer de site en zet hem veilig live.</p></div><div class="tile"><h3>Standaard SEO-optimalisatie</h3><p>De basis staat goed, zodat Google jullie site goed kan lezen.</p></div></div></div>`)}
${page(5, `<div>${head("04 / Eerder werk", "Websites die ik eerder bouwde.", "Een greep uit eerder werk. Klik op een website om hem live te bekijken.")}</div>${WORK.map(([url, name, kind, tags, text, color]) => `<article class="work"><div class="shot ${color}"><i>● ● ● ${url}</i><div><b>${name}</b><small>${kind}</small></div></div><div><h3>${name}</h3><div class="tags">${tags.map((t) => `<span>${t}</span>`).join("")}</div><p>${text}</p><a href="https://${url}">Bekijk website ↗</a></div></article>`).join("")}`)}
${page(6, `<div>${head("05 / Investering", "Overzicht van de investering.", "De offerte zelf bevat de officiële bedragen en voorwaarden.")}${once.length ? `<table><tr><th>Onderdeel</th><th>Bedrag</th></tr>${once.map((x) => `<tr><td>${escapeHtml(x.omschrijving)}</td><td>${formatEuro(x.cents)}</td></tr>`).join("")}${once.length && totals.discount > 0 ? `<tr><td>Korting ${Number(discountPercent)}%</td><td>- ${formatEuro(totals.discount)}</td></tr>` : ""}${once.length ? `<tr class="total"><td>Totaal eenmalig, exclusief btw</td><td>${formatEuro(totals.final)}</td></tr>` : ""}</table>` : ""}${monthly.length ? `<table${once.length ? ' style="margin-top:26px"' : ""}><tr><th>Per maand</th><th>Bedrag</th></tr>${monthly.map((x) => `<tr><td>${escapeHtml(x.omschrijving)}</td><td>${formatEuro(x.cents)}</td></tr>`).join("")}<tr class="total"><td>Totaal per maand, exclusief btw</td><td>${formatEuro(totals.month)}</td></tr></table>${pricing.maand_tekst ? `<p class="intro">${escapeHtml(pricing.maand_tekst)}</p>` : ""}` : ""}</div>
${once.length || maintenance.tonen ? `<div class="money${once.length && maintenance.tonen ? "" : " single"}">${once.length ? `<div><h3>Betaling</h3><div class="pay" style="grid-template-columns:repeat(${Math.min(terms.length, 3)},minmax(0,1fr))">${pricing.termijnen.map((t, i) => `<div><b>${formatEuro(terms[i])}</b>${terms.length > 1 ? `${t.procent}% · ` : ""}${escapeHtml(t.moment)}</div>`).join("")}</div></div>` : ""}${maintenance.tonen ? `<div class="keep"><h3>${escapeHtml(maintenance.titel)}</h3><b>${escapeHtml(maintenance.bedrag)}</b> ${escapeHtml(maintenance.eenheid)}<p>${escapeHtml(maintenance.tekst)}</p></div>` : ""}</div>` : ""}
<div class="dark next"><div><p class="chap mono"><i></i>Volgende stap</p><h2>Samen aan de slag.</h2><p>Na akkoord op de offerte plan ik een moment in om alles door te nemen. Heb je tussendoor vragen? Bel of mail me gerust.</p></div><dl><dt>Contact</dt><dd>Bart Ziemerink</dd><dt>E-mail</dt><dd><a href="mailto:bart@todayonline.nl">bart@todayonline.nl</a></dd><dt>Telefoon</dt><dd>+31 6 345 40 298</dd><dt>Web</dt><dd><a href="https://todayonline.nl">todayonline.nl ↗</a></dd></dl></div>`)}
</body></html>`;
}
