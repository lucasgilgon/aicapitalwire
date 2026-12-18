/**
 * The Radar's sources. Primary only: regulators, the companies' own filings,
 * official statistics and our own trackers. Nothing here is a news site — a
 * story the office writes starts from the document, not from someone else's
 * write-up of it.
 *
 * Each source returns candidates of one shape:
 *   { clave, fuente, titulo, url, fecha, resumen, tickers, categoria, tipo, texto_url? }
 * `clave` is stable across runs, so the office never proposes the same
 * document twice. A source that fails is reported, not fatal: the Radar works
 * with whatever answered.
 */

import * as cheerio from 'cheerio';
import { htmlToText } from './texto.mjs';
import { valueAt } from './contenido.mjs';

// The same identification the tracker bot sends: SEC asks automated clients to name themselves.
export const USER_AGENT = 'AI Capital Wire tracker bot (giladvisory@proton.me)';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function get(url, as = 'text', { timeoutMs = 30000 } = {}) {
  const res = await fetch(url, { headers: { 'User-Agent': USER_AGENT }, signal: AbortSignal.timeout(timeoutMs) });
  if (!res.ok) throw new Error(`${res.status} ${res.statusText} — ${url}`);
  return as === 'json' ? res.json() : res.text();
}

const inWindow = (iso, since) => Date.parse(iso) >= since.getTime();

function rssItems(xml) {
  const $ = cheerio.load(xml, { xmlMode: true });
  return $('item')
    .map((_, el) => {
      const $el = $(el);
      return {
        title: $el.find('title').first().text().trim(),
        link: $el.find('link').first().text().trim(),
        date: new Date($el.find('pubDate').first().text().trim() || Date.now()).toISOString(),
        category: $el.find('category').first().text().trim(),
        description: htmlToText($el.find('description').first().text() || ''),
      };
    })
    .get();
}

// --- SEC EDGAR --------------------------------------------------------------

const ITEMS_8K = {
  '1.01': 'material agreement',
  '1.02': 'agreement terminated',
  '1.05': 'cybersecurity incident',
  '2.01': 'acquisition or disposal completed',
  '2.02': 'results of operations',
  '2.03': 'new debt obligation',
  '2.05': 'restructuring costs',
  '2.06': 'impairment',
  '3.01': 'delisting notice',
  '4.02': 'restatement',
  '5.02': 'executive or director change',
  '7.01': 'Regulation FD disclosure',
  '8.01': 'other material event',
};

/** Ticker -> zero-padded CIK, from the SEC's own mapping. */
export async function cikMap() {
  const data = await get('https://www.sec.gov/files/company_tickers.json', 'json');
  return new Map(Object.values(data).map((c) => [c.ticker.toUpperCase(), String(c.cik_str).padStart(10, '0')]));
}

export async function secFilings({ tickers, forms, since }) {
  const ciks = await cikMap();
  const out = [];
  for (const t of tickers) {
    const cik = ciks.get(t.ticker.replace('.', '-'));
    if (!cik) continue;
    await sleep(150); // well inside the SEC's 10 requests a second
    const sub = await get(`https://data.sec.gov/submissions/CIK${cik}.json`, 'json');
    const r = sub.filings.recent;
    for (let i = 0; i < r.form.length; i++) {
      if (!forms.includes(r.form[i]) || !inWindow(r.filingDate[i], since)) continue;
      const accession = r.accessionNumber[i];
      const folder = `https://www.sec.gov/Archives/edgar/data/${Number(cik)}/${accession.replace(/-/g, '')}`;
      const items = (r.items[i] || '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const described = items.map((it) => `${it} ${ITEMS_8K[it] ?? ''}`.trim()).join('; ');
      out.push({
        clave: `sec:${accession}`,
        fuente: 'SEC EDGAR',
        titulo: `${t.nombre} (${t.ticker}) filed a ${r.form[i]}${described ? `: ${described}` : ''}`,
        url: `${folder}/${r.primaryDocument[i]}`,
        indice: `${folder}/`,
        fecha: r.filingDate[i],
        resumen: r.primaryDocDescription[i] || r.form[i],
        tickers: [t.ticker],
        categoria: t.tema ?? 'finance-markets',
        tipo: 'news',
      });
    }
  }
  return out;
}

/**
 * The readable part of a filing. For an 8-K that is usually the press release
 * filed as exhibit 99.1, not the two-page cover form.
 */
export async function filingText(candidate) {
  if (candidate.indice) {
    try {
      const index = await get(`${candidate.indice}index.json`, 'json');
      const ex99 = index.directory.item.find((f) => /ex-?99/i.test(f.name) && /\.html?$/i.test(f.name));
      if (ex99) return htmlToText(await get(`${candidate.indice}${ex99.name}`));
    } catch {
      // Fall through to the primary document.
    }
  }
  return htmlToText(await get(candidate.url));
}

// --- Federal Reserve -------------------------------------------------------

export async function fedPress({ since }) {
  const items = rssItems(await get('https://www.federalreserve.gov/feeds/press_all.xml'));
  return items
    .filter((it) => inWindow(it.date, since) && !/enforcement/i.test(it.category))
    .map((it) => ({
      clave: `fed:${it.link}`,
      fuente: 'Federal Reserve',
      titulo: it.title,
      url: it.link,
      fecha: it.date.slice(0, 10),
      resumen: `${it.category}. ${it.description}`.slice(0, 400),
      tickers: [],
      categoria: 'finance-markets',
      tipo: 'news',
    }));
}

// --- Federal Register (export controls, tariffs, sanctions, executive orders) ---

const FR_AGENCIES = [
  ['industry-and-security-bureau', 'Bureau of Industry and Security', 'artificial-intelligence'],
  ['trade-representative-office-of-united-states', 'USTR', 'geopolitics-markets'],
  ['foreign-assets-control-office', 'OFAC', 'geopolitics-markets'],
];

// Most presidential documents are holidays and land ports; these words mark the ones markets read.
const MARKET_WORDS =
  /tariff|import|export|trade|sanction|dut(?:y|ies)|semiconductor|chip|artificial intelligence|energy|oil|petroleum|defen[cs]e|national security|China|Russia|Iran|Taiwan|critical mineral|Section 232|Section 301/i;

export async function federalRegister({ since }) {
  const fields = ['title', 'type', 'abstract', 'html_url', 'publication_date', 'document_number', 'raw_text_url', 'significant'];
  const q = (extra) =>
    `https://www.federalregister.gov/api/v1/documents.json?per_page=20&order=newest` +
    `&conditions%5Bpublication_date%5D%5Bgte%5D=${since.toISOString().slice(0, 10)}` +
    fields.map((f) => `&fields%5B%5D=${f}`).join('') +
    extra;

  const out = [];
  const add = (doc, who, categoria) =>
    out.push({
      clave: `fr:${doc.document_number}`,
      fuente: `Federal Register — ${who}`,
      titulo: doc.title,
      url: doc.html_url,
      texto_url: doc.raw_text_url,
      fecha: doc.publication_date,
      resumen: `${doc.type}${doc.significant ? ' (significant)' : ''}. ${doc.abstract ?? ''}`.slice(0, 500),
      tickers: [],
      categoria,
      tipo: 'news',
    });

  for (const [slug, who, categoria] of FR_AGENCIES) {
    const data = await get(q(`&conditions%5Bagencies%5D%5B%5D=${slug}`), 'json');
    for (const doc of data.results ?? []) add(doc, who, categoria);
  }
  // Presidential documents: tariff proclamations and executive orders.
  const pres = await get(q('&conditions%5Btype%5D%5B%5D=PRESDOCU'), 'json');
  for (const doc of pres.results ?? []) {
    if (MARKET_WORDS.test(`${doc.title} ${doc.abstract ?? ''}`)) add(doc, 'Presidential documents', 'geopolitics-markets');
  }

  // The same document can sit under two agencies.
  return [...new Map(out.map((c) => [c.clave, c])).values()];
}

// --- Department of Defense contract awards --------------------------------

const DEFENSE_NAMES = [
  ['Lockheed Martin', 'LMT'],
  ['Raytheon', 'RTX'],
  ['RTX', 'RTX'],
  ['Northrop Grumman', 'NOC'],
  ['General Dynamics', 'GD'],
  ['Electric Boat', 'GD'],
  ['Boeing', 'BA'],
  ['L3Harris', 'LHX'],
  ['Huntington Ingalls', 'HII'],
  ['Palantir', 'PLTR'],
];

const MONEY = /\$([\d,]+(?:\.\d+)?)/g;

export async function defenseContracts({ since, minimumUsd }) {
  const feed = 'https://www.defense.gov/DesktopModules/ArticleCS/RSS.ashx?ContentType=400&Site=945&max=6';
  const items = rssItems(await get(feed)).filter((it) => inWindow(it.date, since));
  const out = [];
  for (const it of items) {
    const text = htmlToText(await get(it.link));
    for (const para of text.split(/\n{2,}/)) {
      const who = DEFENSE_NAMES.find(([n]) => para.includes(n));
      if (!who) continue;
      const amounts = [...para.matchAll(MONEY)].map((m) => Number(m[1].replace(/,/g, '')));
      const top = Math.max(0, ...amounts);
      if (top < minimumUsd) continue;
      out.push({
        clave: `dod:${it.link}:${who[1]}:${top}`,
        fuente: 'U.S. Department of Defense — contract announcements',
        titulo: `${who[0]} awarded a contract worth $${top.toLocaleString('en-US')}`,
        url: it.link,
        fecha: it.date.slice(0, 10),
        resumen: para.slice(0, 600),
        tickers: [who[1]],
        categoria: 'geopolitics-markets',
        tipo: 'news',
      });
    }
  }
  return out;
}

// --- EIA and USTR ------------------------------------------------------------

export async function eiaToday({ since }) {
  return rssItems(await get('https://www.eia.gov/rss/todayinenergy.xml'))
    .filter((it) => inWindow(it.date, since))
    .map((it) => ({
      clave: `eia:${it.link}`,
      fuente: 'U.S. Energy Information Administration',
      titulo: it.title,
      url: it.link.replace(/^http:/, 'https:'),
      fecha: it.date.slice(0, 10),
      resumen: it.description.slice(0, 400),
      tickers: [],
      categoria: 'geopolitics-markets',
      tipo: 'news',
    }));
}

export async function ustrPress({ since }) {
  return rssItems(await get('https://ustr.gov/rss.xml'))
    .filter((it) => inWindow(it.date, since) && /press-releases/.test(it.link))
    .map((it) => ({
      clave: `ustr:${it.link}`,
      fuente: 'Office of the U.S. Trade Representative',
      titulo: it.title,
      url: it.link,
      fecha: it.date.slice(0, 10),
      resumen: it.title,
      tickers: [],
      categoria: 'geopolitics-markets',
      tipo: 'news',
    }));
}

// --- Our own trackers -------------------------------------------------------

export function thresholdFor(config, slug) {
  return config.trackers?.umbral?.[slug] ?? config.trackers?.umbral_por_defecto ?? { relativo: 0.08 };
}

/**
 * A tracker whose latest reading moved more than its threshold is a data
 * note: a short piece whose every number comes from a primary series.
 */
export function trackerMoves({ trackers, config }) {
  const out = [];
  for (const t of trackers) {
    if (t.series.length < 2) continue;
    const last = t.series.at(-1);
    const prev = t.series.at(-2);
    const change = last.value - prev.value;
    const relative = prev.value === 0 ? Infinity : change / Math.abs(prev.value);
    const u = thresholdFor(config, t.slug);
    const moved = (u.absoluto !== undefined && Math.abs(change) >= u.absoluto) ||
      (u.relativo !== undefined && Math.abs(relative) >= u.relativo);
    if (!moved) continue;
    const yearAgo = valueAt(t.series, new Date(Date.parse(last.date) - 365 * 864e5).toISOString());
    out.push({
      clave: `tracker:${t.slug}:${last.date}`,
      fuente: `AI Capital Wire tracker — ${t.source?.name}`,
      titulo: `${t.title}: ${prev.value} → ${last.value} ${t.unit} (${prev.date} → ${last.date})`,
      url: t.source?.url,
      fecha: last.date,
      resumen:
        `${t.question} Latest ${last.value} on ${last.date}, previous ${prev.value} on ${prev.date}` +
        (yearAgo ? `, a year earlier ${yearAgo.value} on ${yearAgo.date}` : '') +
        `. Method: ${t.method}`,
      tickers: [],
      categoria: t.category ?? 'finance-markets',
      tipo: 'nota-de-datos',
      tracker: t.slug,
    });
  }
  return out;
}

export const SOURCES = {
  sec: (ctx) => secFilings({ tickers: ctx.config.radar.tickers, forms: ctx.config.radar.formularios_sec, since: ctx.since }),
  fed: (ctx) => fedPress(ctx),
  federal_register: (ctx) => federalRegister(ctx),
  defensa: (ctx) => defenseContracts({ since: ctx.since, minimumUsd: ctx.config.radar.contratos_defensa_minimo_usd }),
  eia: (ctx) => eiaToday(ctx),
  ustr: (ctx) => ustrPress(ctx),
  trackers: (ctx) => trackerMoves(ctx),
};
