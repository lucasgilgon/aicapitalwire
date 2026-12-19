/**
 * The Radar's sources. Primary only: regulators, governments, the companies'
 * and the AI labs' own announcements, official statistics and our own
 * trackers. Nothing here is a news site — a story the office writes starts
 * from the document, not from someone else's write-up of it. The one
 * exception is the social radar (lib/social.mjs): a post is an alarm that
 * something may be happening, and the research then goes to the document.
 *
 * Each source returns candidates of one shape:
 *   { clave, fuente, titulo, url, fecha, t?, resumen, tickers, categoria, tipo, edicion, texto_url? }
 * `t` is the exact time when the source gives one; `edicion` the edition the
 * story suits (en, es or ambas).
 * `clave` is stable across runs, so the office never proposes the same
 * document twice. A source that fails is reported, not fatal: the Radar works
 * with whatever answered.
 */

import * as cheerio from 'cheerio';
import { htmlToText } from './texto.mjs';
import { valueAt } from './contenido.mjs';
import { blueskyPosts, xPosts } from './social.mjs';

// The same identification the tracker bot sends: SEC asks automated clients to name themselves.
export const USER_AGENT = 'AI Capital Wire tracker bot (giladvisory@proton.me)';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function get(url, as = 'text', { timeoutMs = 30000, headers = {} } = {}) {
  const res = await fetch(url, {
    headers: { 'User-Agent': USER_AGENT, ...(as === 'json' ? { Accept: 'application/json' } : {}), ...headers },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) {
    const err = new Error(`${res.status} ${res.statusText} — ${url}`);
    err.status = res.status;
    throw err;
  }
  return as === 'json' ? res.json() : res.text();
}

const inWindow = (iso, since) => Date.parse(iso) >= since.getTime();

export function rssItems(xml) {
  const $ = cheerio.load(xml, { xmlMode: true });
  return $('item')
    .map((_, el) => {
      const $el = $(el);
      return {
        title: $el.find('title').first().text().replace(/&nbsp;|\u00a0/g, ' ').trim(),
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
      // The previous filing of the same form (an 8-K with the same lead item), so Research can compare the two versions.
      let anterior = null;
      for (let j = i + 1; j < r.form.length; j++) {
        if (r.form[j] !== r.form[i]) continue;
        if (r.form[i] === '8-K' && items[0] && !(r.items[j] || '').includes(items[0])) continue;
        const f = `https://www.sec.gov/Archives/edgar/data/${Number(cik)}/${r.accessionNumber[j].replace(/-/g, '')}`;
        anterior = { url: `${f}/${r.primaryDocument[j]}`, indice: `${f}/`, fecha: r.filingDate[j] };
        break;
      }
      out.push({
        clave: `sec:${accession}`,
        fuente: 'SEC EDGAR',
        titulo: `${t.nombre} (${t.ticker}) filed a ${r.form[i]}${described ? `: ${described}` : ''}`,
        url: `${folder}/${r.primaryDocument[i]}`,
        indice: `${folder}/`,
        fecha: r.filingDate[i],
        form: r.form[i],
        cik,
        ...(anterior ? { anterior } : {}),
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
      t: it.date,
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
        t: it.date,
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
      t: it.date,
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
      t: it.date,
      resumen: it.title,
      tickers: [],
      categoria: 'geopolitics-markets',
      tipo: 'news',
    }));
}

// --- BOE: the Official State Gazette ------------------------------------------

const isoDay = (d) => d.toISOString().slice(0, 10);

/** Days from `since` to `now`, newest first, at most `max`. */
export function daysBetween(since, now, max = 7) {
  const out = [];
  for (let t = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()); t >= since.getTime() - 864e5 && out.length < max; t -= 864e5) {
    out.push(new Date(t));
  }
  return out;
}

const asList = (x) => (Array.isArray(x) ? x : x ? [x] : []);

// Laws and decrees, not appointments, competitions or corrections.
const BOE_RANGO = /^(Ley Orgánica|Ley|Real Decreto-ley|Real Decreto Legislativo|Real Decreto)\b/;
const BOE_ECONOMIA = /HACIENDA|ECONOM|TRABAJO|INCLUSI|SEGURIDAD SOCIAL|VIVIENDA|INDUSTRIA|AGRICULTURA|TRANSPORTES|ENERG|TRANSICI/i;

/** The items of section I of one day's BOE summary that are laws or decrees. */
export function boeItems(sumario, fecha) {
  const out = [];
  for (const diario of asList(sumario?.data?.sumario?.diario)) {
    for (const seccion of asList(diario.seccion)) {
      if (String(seccion.codigo) !== '1') continue;
      for (const dep of asList(seccion.departamento)) {
        const items = [...asList(dep.item), ...asList(dep.epigrafe).flatMap((e) => asList(e.item).map((it) => ({ ...it, epigrafe: e.nombre })))];
        for (const it of items) {
          const titulo = String(it.titulo ?? '');
          if (!BOE_RANGO.test(titulo) || /corrección de errores/i.test(titulo)) continue;
          out.push({
            clave: `boe:${it.identificador}`,
            fuente: `BOE — ${dep.nombre}`,
            titulo,
            url: it.url_html ?? `https://www.boe.es/diario_boe/txt.php?id=${it.identificador}`,
            fecha,
            resumen: `${it.epigrafe ? `${it.epigrafe}. ` : ''}${titulo}`.slice(0, 500),
            tickers: [],
            categoria: BOE_ECONOMIA.test(dep.nombre ?? '') ? 'economia' : 'politica',
            tipo: 'news',
            rango: titulo.match(BOE_RANGO)[1],
          });
        }
      }
    }
  }
  return out;
}

export async function boeSumario({ since, now = new Date() }) {
  const out = [];
  for (const day of daysBetween(since, now, 5)) {
    const ymd = isoDay(day).replace(/-/g, '');
    try {
      const sumario = await get(`https://www.boe.es/datosabiertos/api/boe/sumario/${ymd}`, 'json');
      out.push(...boeItems(sumario, isoDay(day)));
    } catch (err) {
      // No BOE on Sundays, and today's may not be out yet.
      if (err.status !== 404) throw err;
    }
  }
  return out;
}

// --- La Moncloa, the INE, the Banco de España, the European Commission --------

export async function moncloa({ since }) {
  return rssItems(await get('https://www.lamoncloa.gob.es/Paginas/rss.aspx'))
    .filter((it) => inWindow(it.date, since))
    .map((it) => ({
      clave: `moncloa:${it.link.replace(/\?.*$/, '')}`,
      fuente: 'La Moncloa',
      titulo: it.title,
      url: it.link.replace(/\?.*$/, ''),
      fecha: it.date.slice(0, 10),
      t: it.date,
      resumen: `${it.category}. ${it.description}`.slice(0, 400),
      tickers: [],
      categoria: 'politica',
      tipo: 'news',
    }));
}

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

/** "18 Diciembre 26. Estadística de Hipotecas (H)" -> { fecha: "2026-12-18", titulo: "Estadística de Hipotecas (H)" } */
export function ineTitle(raw) {
  const m = /^(\d{1,2})\s+([A-Za-záéíóú]+)\s+(\d{2})\.\s*(.+)$/.exec(raw.replace(/\s+/g, ' ').trim());
  if (!m) return null;
  const month = MESES.indexOf(m[2].toLowerCase());
  if (month < 0) return null;
  const fecha = `20${m[3]}-${String(month + 1).padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  return { fecha, titulo: m[4].trim() };
}

// The statistics that make the news in Spain. The INE publishes some 170 a month.
const INE_PORTADA =
  /Índice de Precios de Consumo|IPC|Encuesta de Población Activa|EPA|Contabilidad Nacional|PIB|Precios de Vivienda|Hipotecas|Coste Laboral|Salarios|Condiciones de Vida|Cifras de Población|Estadística Continua de Población|Movimientos Turísticos|Frontur|Comercio al por Menor|Producción Industrial|Compraventa de Viviendas|Transmisiones de Derechos de la Propiedad/i;

export async function ineNovedades({ since }) {
  return rssItems(await get('https://ine.es/dyngs/Prensa/es/rssNovedades.xml'))
    .map((it) => ({ ...it, parsed: ineTitle(it.title) }))
    .filter((it) => it.parsed && it.link && inWindow(it.parsed.fecha, since) && INE_PORTADA.test(it.parsed.titulo))
    .map((it) => ({
      clave: `ine:${it.link}`,
      fuente: 'INE',
      titulo: it.parsed.titulo,
      url: it.link,
      fecha: it.parsed.fecha,
      resumen: `Nota de prensa del Instituto Nacional de Estadística: ${it.parsed.titulo}.`,
      tickers: [],
      categoria: 'economia',
      tipo: 'news',
    }));
}

export async function bancoDeEspana({ since }) {
  return rssItems(await get('https://www.bde.es/wbe/es/inicio/rss/rss-noticias/'))
    .filter((it) => inWindow(it.date, since) && /bde\.es/.test(it.link))
    .map((it) => ({
      clave: `bde:${it.link}`,
      fuente: /actualidad-bce/.test(it.link) ? 'BCE, vía Banco de España' : 'Banco de España',
      titulo: it.title,
      url: it.link,
      fecha: it.date.slice(0, 10),
      t: it.date,
      resumen: it.description.slice(0, 400) || it.title,
      tickers: [],
      categoria: 'economia',
      tipo: 'news',
    }));
}

export async function comisionEuropea({ since }) {
  return rssItems(await get('https://ec.europa.eu/commission/presscorner/api/rss?language=es'))
    .filter((it) => inWindow(it.date, since) && /\/detail\/[a-z]{2}\/(?:ip|statement)_/.test(it.link))
    .map((it) => ({
      clave: `ce:${it.link.replace(/\/detail\/[a-z]{2}\//, '/detail/')}`,
      fuente: 'Comisión Europea',
      titulo: it.title,
      url: it.link,
      fecha: it.date.slice(0, 10),
      t: it.date,
      resumen: it.description.slice(0, 400) || it.title,
      tickers: [],
      categoria: 'internacional',
      tipo: 'news',
    }));
}

// --- Artificial intelligence -------------------------------------------------

/** The labs' own feeds. A model launch is announced here before anywhere else. */
export const LAB_FEEDS = [
  ['OpenAI', 'https://openai.com/news/rss.xml'],
  ['Google DeepMind', 'https://deepmind.google/blog/rss.xml'],
  ['Google', 'https://blog.google/innovation-and-ai/technology/ai/rss/'],
];

export async function laboratoriosIA({ since }) {
  const out = [];
  for (const [lab, feed] of LAB_FEEDS) {
    for (const it of rssItems(await get(feed)).filter((i) => inWindow(i.date, since))) {
      out.push({
        clave: `ia:${it.link}`,
        fuente: lab,
        titulo: it.title,
        url: it.link,
        fecha: it.date.slice(0, 10),
        t: it.date,
        resumen: it.description.slice(0, 400) || it.title,
        tickers: [],
        categoria: 'inteligencia-artificial',
        tipo: 'news',
      });
    }
  }
  return out;
}

/** The research papers the field is upvoting on Hugging Face today, above a floor. */
export async function papersIA({ since, config }) {
  const floor = config.radar.ia_papers_votos_minimos ?? 100;
  const papers = await get('https://huggingface.co/api/daily_papers?limit=100', 'json');
  return papers
    .filter((p) => (p.paper?.upvotes ?? 0) >= floor && inWindow(p.publishedAt ?? p.paper?.publishedAt, since))
    .map((p) => ({
      clave: `paper:${p.paper.id}`,
      fuente: `arXiv, vía Hugging Face Papers (${p.paper.upvotes} votos)`,
      titulo: p.paper.title,
      url: `https://arxiv.org/abs/${p.paper.id}`,
      fecha: String(p.publishedAt ?? p.paper.publishedAt).slice(0, 10),
      resumen: String(p.paper.summary ?? '').slice(0, 500),
      tickers: [],
      categoria: 'inteligencia-artificial',
      tipo: 'news',
      votos: p.paper.upvotes,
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

/** Marks every candidate of a source with the edition it suits ('en', 'es' or 'ambas'). The planner has the last word. */
const forEdition = (edicion, fetchSource) => async (ctx) => (await fetchSource(ctx)).map((c) => ({ edicion, ...c }));

export const SOURCES = {
  sec: forEdition('en', (ctx) => secFilings({ tickers: ctx.config.radar.tickers, forms: ctx.config.radar.formularios_sec, since: ctx.since })),
  fed: forEdition('en', (ctx) => fedPress(ctx)),
  federal_register: forEdition('en', (ctx) => federalRegister(ctx)),
  defensa: forEdition('en', (ctx) => defenseContracts({ since: ctx.since, minimumUsd: ctx.config.radar.contratos_defensa_minimo_usd })),
  eia: forEdition('en', (ctx) => eiaToday(ctx)),
  ustr: forEdition('en', (ctx) => ustrPress(ctx)),
  trackers: forEdition('en', (ctx) => trackerMoves(ctx)),
  // The Spanish edition: the State's own documents and statistics.
  boe: forEdition('es', (ctx) => boeSumario(ctx)),
  moncloa: forEdition('es', (ctx) => moncloa(ctx)),
  ine: forEdition('es', (ctx) => ineNovedades(ctx)),
  banco_de_espana: forEdition('es', (ctx) => bancoDeEspana(ctx)),
  comision_europea: forEdition('es', (ctx) => comisionEuropea(ctx)),
  // Artificial intelligence goes to the English edition: the labs' own announcements and the papers researchers are reading.
  // (Spanish or European AI news reaches the Spanish edition through the BOE, La Moncloa and the European Commission.)
  ia_laboratorios: forEdition('en', (ctx) => laboratoriosIA(ctx)),
  ia_papers: forEdition('en', (ctx) => papersIA(ctx)),
  // Social networks: alarms, never sources (lib/social.mjs).
  bluesky: (ctx) => blueskyPosts(ctx),
  x: (ctx) => xPosts(ctx),
};
