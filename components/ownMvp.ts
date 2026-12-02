import type { SupabaseClient } from "@supabase/supabase-js";
import { unzipSync } from "fflate";

const MAX_FILE = 50 * 1024 * 1024;
const MAX_PAGE = 4_000_000;
const MAX_ENTRY = 20 * 1024 * 1024;
const MAX_UNZIPPED = 150 * 1024 * 1024;
const INLINE_IMAGE = 40_000;
const encoder = new TextEncoder();
const decoder = new TextDecoder();

// De server vervangt dit door het adres van het voorstel, omdat een nieuw voorstel nog geen link heeft.
export const FILE_TOKEN = "__TODAYONLINE_BESTAND__";

const IMAGE: Record<string, string> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", gif: "image/gif", svg: "image/svg+xml", avif: "image/avif", ico: "image/x-icon" };
const FONT: Record<string, string> = { woff2: "font/woff2", woff: "font/woff", ttf: "font/ttf", otf: "font/otf" };
// De opslag accepteert alleen deze soorten foto's. Andere foto's gaan in de pagina zelf.
const STORABLE = new Set(["image/png", "image/jpeg", "image/webp", "image/gif", "image/svg+xml"]);

type Ctx = { leadId: string; supabase: SupabaseClient; baseName: string; onProgress: (text: string) => void; moved: number };

const ext = (path: string) => path.split(".").pop()?.toLowerCase() ?? "";
const fileBase = (name: string) => name.replace(/\.(html?|zip)$/i, "").replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 60) || "mvp";

function base64(bytes: Uint8Array) {
  let out = "";
  for (let i = 0; i < bytes.length; i += 0x8000) out += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(out);
}

async function storeImage(ctx: Ctx, bytes: Uint8Array, mime: string, label: string) {
  const name = `${ctx.baseName}-${label.replace(/[^A-Za-z0-9._-]/g, "_").slice(-60)}`;
  const path = `${ctx.leadId}/${crypto.randomUUID()}-${name}`;
  const up = await ctx.supabase.storage.from("lead-files").upload(path, new Blob([bytes as BlobPart], { type: mime }), { contentType: mime, upsert: false });
  if (up.error) throw new Error(`De foto ${label} kon niet worden opgeslagen.`);
  const row = await ctx.supabase.from("lead_files").insert({ lead_id: ctx.leadId, name, path, size_bytes: bytes.length, mime_type: mime, kind: "overig" }).select("id").single();
  if (row.error || !row.data) { await ctx.supabase.storage.from("lead-files").remove([path]); throw new Error(`De foto ${label} kon niet worden opgeslagen.`); }
  ctx.moved += 1;
  return `${FILE_TOKEN}/${row.data.id}`;
}

async function replaceAsync(text: string, pattern: RegExp, fn: (...m: string[]) => Promise<string>) {
  const parts: (string | Promise<string>)[] = [];
  let last = 0;
  for (const m of text.matchAll(pattern)) {
    parts.push(text.slice(last, m.index), fn(...(m as unknown as string[])));
    last = (m.index ?? 0) + m[0].length;
  }
  parts.push(text.slice(last));
  return (await Promise.all(parts)).join("");
}

// Pakt een zip uit en maakt er één webpagina van: stijlen, scripts en lettertypes gaan in de pagina, grote foto's naar de opslag.
async function htmlFromZip(file: File, ctx: Ctx) {
  ctx.onProgress("Zip uitpakken");
  let total = 0;
  let entries: Record<string, Uint8Array>;
  try {
    entries = unzipSync(new Uint8Array(await file.arrayBuffer()), {
      filter: (e) => {
        if (e.name.endsWith("/") || e.name.includes("__MACOSX/") || /(^|\/)\./.test(e.name)) return false;
        if (e.originalSize > MAX_ENTRY || total + e.originalSize > MAX_UNZIPPED) return false;
        total += e.originalSize;
        return true;
      },
    });
  } catch {
    throw new Error("Deze zip kon niet worden uitgepakt. Is hij beschadigd of met een wachtwoord beveiligd?");
  }
  const files = new Map(Object.entries(entries).map(([k, v]) => [k.replace(/\\/g, "/").replace(/^\.?\//, ""), v]));
  const pages = [...files.keys()].filter((k) => /\.html?$/i.test(k));
  const depth = (k: string) => k.split("/").length;
  const index = pages.filter((k) => /(^|\/)index\.html?$/i.test(k)).sort((a, b) => depth(a) - depth(b))[0];
  const entry = index ?? (pages.length === 1 ? pages[0] : undefined);
  if (!entry) throw new Error(pages.length ? "Deze zip bevat meerdere pagina's. Noem de hoofdpagina index.html." : "Deze zip bevat geen .html-bestand.");

  const missing = new Set<string>();
  const skipped = new Set<string>();
  const cache = new Map<string, Promise<string | null>>();

  const resolve = (from: string, ref: string) => {
    let clean = ref.trim().split(/[?#]/)[0];
    if (!clean || /^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i.test(clean) || clean.startsWith(FILE_TOKEN)) return null;
    try { clean = decodeURIComponent(clean); } catch { /* laat staan */ }
    const root = entry.includes("/") ? entry.slice(0, entry.lastIndexOf("/") + 1) : "";
    const parts = (clean.startsWith("/") ? root + clean.slice(1) : from.slice(0, from.lastIndexOf("/") + 1) + clean).split("/");
    const out: string[] = [];
    for (const p of parts) { if (p === "..") out.pop(); else if (p && p !== ".") out.push(p); }
    return out.join("/");
  };

  // Geeft het nieuwe adres voor een los bestand, of null als het niet in de zip zit.
  const asset = (from: string, ref: string) => {
    const path = resolve(from, ref);
    if (!path) return Promise.resolve(null);
    if (!files.has(path)) { if (/\.[a-z0-9]{2,5}$/i.test(path) && !/\.html?$/i.test(path)) missing.add(path); return Promise.resolve(null); }
    if (!cache.has(path)) cache.set(path, (async () => {
      const bytes = files.get(path)!;
      const e = ext(path);
      if (IMAGE[e]) {
        const mime = IMAGE[e];
        if (bytes.length <= INLINE_IMAGE || !STORABLE.has(mime)) return `data:${mime};base64,${base64(bytes)}`;
        ctx.onProgress(`Foto opslaan: ${path.split("/").pop()}`);
        return storeImage(ctx, bytes, mime, path.split("/").pop() ?? "foto");
      }
      if (FONT[e]) return `data:${FONT[e]};base64,${base64(bytes)}`;
      if (e === "css") return `data:text/css;base64,${base64(encoder.encode(await css(path, decoder.decode(bytes))))}`;
      skipped.add(path);
      return null;
    })());
    return cache.get(path)!;
  };

  // In stijlen verwijzen url() en @import naar bestanden ten opzichte van het stijlbestand zelf.
  async function css(from: string, text: string, seen = new Set<string>()): Promise<string> {
    const withImports = await replaceAsync(text, /@import\s+(?:url\()?\s*(["']?)([^"')\s;]+)\1\s*\)?([^;]*);/gi, async (all, _q, ref) => {
      const path = resolve(from, ref);
      if (!path || !files.has(path) || seen.has(path)) return all;
      seen.add(path);
      return css(path, decoder.decode(files.get(path)!), seen);
    });
    return replaceAsync(withImports, /url\(\s*(["']?)([^"')]+)\1\s*\)/gi, async (all, q, ref) => {
      const next = await asset(from, ref);
      return next ? `url(${q}${next}${q})` : all;
    });
  }

  const attr = (tag: string, name: string) => tag.match(new RegExp(`\\s${name}\\s*=\\s*(["'])(.*?)\\1`, "i"))?.[2] ?? tag.match(new RegExp(`\\s${name}\\s*=\\s*([^\\s>"']+)`, "i"))?.[1];

  ctx.onProgress("Pagina samenstellen");
  let html = decoder.decode(files.get(entry)!);
  // Stijlbestanden in de pagina zetten.
  html = await replaceAsync(html, /<link\b[^>]*>/gi, async (tag) => {
    const href = attr(tag, "href");
    if (!href || !/\brel\s*=\s*["']?stylesheet/i.test(tag)) return tag;
    const path = resolve(entry, href);
    if (!path) return tag;
    if (!files.has(path)) { missing.add(path); return tag; }
    const media = attr(tag, "media");
    return `<style${media ? ` media="${media}"` : ""}>\n${await css(path, decoder.decode(files.get(path)!))}\n</style>`;
  });
  // Scripts in de pagina zetten.
  html = await replaceAsync(html, /<script\b([^>]*?)\ssrc\s*=\s*(["'])(.*?)\2([^>]*)>\s*<\/script>/gi, async (all, before, _q, src, after) => {
    const path = resolve(entry, src);
    if (!path) return all;
    if (!files.has(path)) { missing.add(path); return all; }
    const code = decoder.decode(files.get(path)!).replace(/<\/script/gi, "<\\/script");
    return `<script${before}${after}>\n${code}\n</script>`;
  });
  // Stijlen die al in de pagina staan.
  html = await replaceAsync(html, /(<style\b[^>]*>)([\s\S]*?)(<\/style>)/gi, async (_all, open, body, close) => open + (await css(entry, body)) + close);
  html = await replaceAsync(html, /\sstyle\s*=\s*(["'])([\s\S]*?)\1/gi, async (all, q, body) => (/url\(/i.test(body) ? ` style=${q}${await css(entry, body)}${q}` : all));
  // Losse verwijzingen naar foto's, video-posters en pictogrammen.
  html = await replaceAsync(html, /(\s(?:src|href|poster|data-src|data-bg|data-background|xlink:href)\s*=\s*)(["'])(.*?)\2/gi, async (all, lead, q, ref) => {
    if (/\.html?$/i.test(ref.split(/[?#]/)[0])) return all;
    const next = await asset(entry, ref);
    return next ? `${lead}${q}${next}${q}` : all;
  });
  html = await replaceAsync(html, /(\s(?:srcset|data-srcset)\s*=\s*)(["'])(.*?)\2/gi, async (_all, lead, q, list) => {
    const items = await Promise.all(list.split(",").map(async (item) => {
      const [ref, ...rest] = item.trim().split(/\s+/);
      const next = ref ? await asset(entry, ref) : null;
      return [next ?? ref, ...rest].join(" ");
    }));
    return `${lead}${q}${items.join(", ")}${q}`;
  });

  const warnings: string[] = [];
  if (missing.size) warnings.push(`Deze bestanden staan niet in de zip: ${[...missing].slice(0, 5).join(", ")}${missing.size > 5 ? " en meer" : ""}.`);
  if (skipped.size) warnings.push(`Deze bestanden kunnen niet mee en zijn weggelaten: ${[...skipped].slice(0, 5).join(", ")}${skipped.size > 5 ? " en meer" : ""}. Plaats video's op een externe https-link.`);
  if (pages.length > 1) warnings.push(`Alleen ${entry} is gebruikt; de andere pagina's in de zip niet.`);
  return { html, warnings };
}

// Een webpagina mag door de limiet van de server maar beperkt groot zijn. Ingebouwde foto's gaan daarom naar de opslag.
export async function prepareOwnMvp(file: File, leadId: string, supabase: SupabaseClient, onProgress: (text: string) => void) {
  const isZip = /\.zip$/i.test(file.name);
  if (!isZip && !/\.html?$/i.test(file.name)) throw new Error("Kies een .html- of .zip-bestand.");
  if (file.size > MAX_FILE) throw new Error("Dit bestand is groter dan 50 MB.");
  const ctx: Ctx = { leadId, supabase, baseName: fileBase(file.name), onProgress, moved: 0 };
  let html: string;
  let warnings: string[] = [];
  if (isZip) ({ html, warnings } = await htmlFromZip(file, ctx));
  else html = await file.text();
  if (!/<html[\s>]|<!doctype html/i.test(html)) throw new Error(isZip ? "De pagina in deze zip is geen volledige webpagina." : "Dit lijkt geen volledige webpagina. Exporteer het artifact als HTML.");
  if (encoder.encode(html).length > MAX_PAGE) {
    const seen = new Map<string, string>();
    const matches = [...html.matchAll(/data:(image\/(?:png|jpeg|webp|gif));base64,([A-Za-z0-9+/=]{20000,})/g)];
    for (const [i, m] of matches.entries()) {
      if (seen.has(m[0])) continue;
      onProgress(`Foto ${i + 1} van ${matches.length} verwerken`);
      const bytes = Uint8Array.from(atob(m[2]), (c) => c.charCodeAt(0));
      seen.set(m[0], await storeImage(ctx, bytes, m[1], `foto-${i + 1}.${m[1].split("/")[1].replace("jpeg", "jpg")}`));
    }
    for (const [from, to] of seen) html = html.split(from).join(to);
    if (encoder.encode(html).length > MAX_PAGE) throw new Error("Dit bestand blijft te groot: de pagina zelf mag maximaal 4 MB zijn. Verwijder grote ingebouwde video's of lettertypes, of plaats ze op een externe https-link.");
  }
  return { html, moved: ctx.moved, warnings };
}
