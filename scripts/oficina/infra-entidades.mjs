#!/usr/bin/env node
/**
 * Builds the company registry the tracker, the analysis desk and the article
 * pages share (content/infra/entidades.json): one id per company, its name,
 * listing, SEC CIK and role in AI infrastructure.
 *
 * The listed companies' identifiers come from the SEC's own list
 * (company_tickers.json), read by code; names and roles are ours. Private
 * companies carry no ticker or CIK. Ids are stable: re-running keeps every id
 * already in the file and only adds or refreshes.
 *
 *   node scripts/oficina/infra-entidades.mjs
 *
 * The starting group is deliberately small (the operators, chip makers, power
 * suppliers, builders and financiers that recur in AI data-centre deals). The
 * ~300-company base the editorial plan mentions is not in this repository:
 * when it exists, add its tickers to BASE and run this again.
 */

import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { get } from './lib/fuentes.mjs';
import { INFRA_DIR } from './lib/entidades.mjs';

export const TIPOS_ENTIDAD = ['operador', 'nube', 'chips', 'energia', 'construccion', 'equipos', 'financiador', 'laboratorio'];

/** [id, name, ticker or '', role, country] — ticker '' for private companies. */
export const BASE = [
  ['microsoft', 'Microsoft', 'MSFT', 'nube', 'US'],
  ['alphabet', 'Alphabet (Google)', 'GOOGL', 'nube', 'US'],
  ['amazon', 'Amazon (AWS)', 'AMZN', 'nube', 'US'],
  ['meta', 'Meta Platforms', 'META', 'operador', 'US'],
  ['oracle', 'Oracle', 'ORCL', 'nube', 'US'],
  ['coreweave', 'CoreWeave', 'CRWV', 'nube', 'US'],
  ['nebius', 'Nebius Group', 'NBIS', 'nube', 'NL'],
  ['equinix', 'Equinix', 'EQIX', 'operador', 'US'],
  ['digital-realty', 'Digital Realty', 'DLR', 'operador', 'US'],
  ['nvidia', 'Nvidia', 'NVDA', 'chips', 'US'],
  ['amd', 'AMD', 'AMD', 'chips', 'US'],
  ['broadcom', 'Broadcom', 'AVGO', 'chips', 'US'],
  ['tsmc', 'TSMC', 'TSM', 'chips', 'TW'],
  ['micron', 'Micron Technology', 'MU', 'chips', 'US'],
  ['intel', 'Intel', 'INTC', 'chips', 'US'],
  ['asml', 'ASML', 'ASML', 'equipos', 'NL'],
  ['vertiv', 'Vertiv', 'VRT', 'equipos', 'US'],
  ['eaton', 'Eaton', 'ETN', 'equipos', 'IE'],
  ['ge-vernova', 'GE Vernova', 'GEV', 'equipos', 'US'],
  ['constellation', 'Constellation Energy', 'CEG', 'energia', 'US'],
  ['vistra', 'Vistra', 'VST', 'energia', 'US'],
  ['nextera', 'NextEra Energy', 'NEE', 'energia', 'US'],
  ['entergy', 'Entergy', 'ETR', 'energia', 'US'],
  ['talen', 'Talen Energy', 'TLN', 'energia', 'US'],
  ['blackstone', 'Blackstone', 'BX', 'financiador', 'US'],
  ['kkr', 'KKR', 'KKR', 'financiador', 'US'],
  ['blue-owl', 'Blue Owl Capital', 'OWL', 'financiador', 'US'],
  ['brookfield', 'Brookfield Asset Management', 'BAM', 'financiador', 'CA'],
  ['apollo', 'Apollo Global Management', 'APO', 'financiador', 'US'],
  ['softbank', 'SoftBank Group', '', 'financiador', 'JP'],
  ['openai', 'OpenAI', '', 'laboratorio', 'US'],
  ['anthropic', 'Anthropic', '', 'laboratorio', 'US'],
  ['xai', 'xAI', '', 'laboratorio', 'US'],
  ['crusoe', 'Crusoe', '', 'construccion', 'US'],
];

const SEC_LIST = 'https://www.sec.gov/files/company_tickers.json';

/** The registry from BASE and the SEC list; ids already in `previas` keep their fields. */
export function construirEntidades(secList, { previas = [], now = new Date() } = {}) {
  const byTicker = new Map(Object.values(secList ?? {}).map((r) => [String(r.ticker).toUpperCase(), r]));
  const prev = new Map(previas.map((e) => [e.id, e]));
  const out = [];
  for (const [id, nombre, ticker, tipo, pais] of BASE) {
    const sec = ticker ? byTicker.get(ticker) : null;
    out.push({
      ...prev.get(id),
      id,
      nombre,
      ticker: ticker || null,
      cik: sec ? String(sec.cik_str).padStart(10, '0') : (prev.get(id)?.cik ?? null),
      tipo,
      pais,
      cotiza: Boolean(ticker),
    });
  }
  // Companies added by hand (or by an earlier base) stay.
  for (const e of previas) if (!out.some((x) => x.id === e.id)) out.push(e);
  return {
    _lee_esto:
      'Registro de empresas del tracker de infraestructura de IA, del análisis y de las fichas. Lo genera scripts/oficina/infra-entidades.mjs: el ticker y el CIK salen de la lista de la SEC; el nombre, el papel (tipo) y el país son nuestros. Los ids no cambian nunca: otros ficheros los usan.',
    fuente: { nombre: 'SEC company_tickers.json', url: SEC_LIST, consultado: now.toISOString().slice(0, 10) },
    entidades: out,
  };
}

async function main() {
  const file = join(INFRA_DIR, 'entidades.json');
  let previas = [];
  try {
    const j = JSON.parse(await readFile(file, 'utf8'));
    previas = Array.isArray(j) ? j : (j.entidades ?? []);
  } catch {
    // First run.
  }
  const secList = await get(SEC_LIST, 'json');
  const registro = construirEntidades(secList, { previas });
  const sinCik = registro.entidades.filter((e) => e.ticker && !e.cik).map((e) => e.ticker);
  await mkdir(INFRA_DIR, { recursive: true });
  await writeFile(file, `${JSON.stringify(registro, null, 2)}\n`, 'utf8');
  console.log(`${registro.entidades.length} empresas en content/infra/entidades.json${sinCik.length ? `; sin CIK en la SEC: ${sinCik.join(', ')}` : ''}.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
