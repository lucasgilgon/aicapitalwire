/**
 * Official data series the office can chart inside an article. The planner
 * picks one by its id; the numbers are then downloaded from the institution
 * that publishes them (INE, Eurostat, the ECB), never written by the model,
 * and go into the fact sheet too, so the text and the chart say the same.
 *
 * Every entry names its source page, so the caption can link it. A series
 * whose last reading is older than its frequency allows is refused rather
 * than charted: a chart that stops a year ago reads as today's.
 */

const INE = 'https://servicios.ine.es/wstempus/js/ES';
const EUROSTAT = 'https://ec.europa.eu/eurostat/api/dissemination/statistics/1.0/data';
const ECB = 'https://data-api.ecb.europa.eu/service/data';

/** How old the last reading may be, in days, by frequency (publication lags included). */
const MAX_AGE = { M: 120, Q: 270, B: 20 };

export const SERIES = {
  'ipc-espana': {
    titulo: { es: 'Inflación en España (IPC, variación anual)', en: 'Spain inflation (CPI, annual rate)' },
    unidad: '%',
    frecuencia: 'M',
    puntos: 36,
    fuente: { nombre: 'INE', url: 'https://www.ine.es/jaxiT3/Tabla.htm?t=76134' },
    ine: { tabla: 76134, serie: /^Nacional\. Índice general\. Variación anual/ },
  },
  'inflacion-subyacente-espana': {
    titulo: { es: 'Inflación subyacente en España (IPCA sin energía ni alimentos, anual)', en: 'Spain core inflation (HICP excl. energy and food, annual rate)' },
    unidad: '%',
    frecuencia: 'M',
    puntos: 36,
    fuente: { nombre: 'Eurostat', url: 'https://ec.europa.eu/eurostat/databrowser/view/prc_hicp_minr/default/table' },
    eurostat: { dataset: 'prc_hicp_minr', filtros: { geo: 'ES', coicop18: 'TOT_X_NRG_FOOD', unit: 'RCH_A' } },
  },
  'paro-espana': {
    titulo: { es: 'Tasa de paro en España (desestacionalizada)', en: 'Spain unemployment rate (seasonally adjusted)' },
    unidad: '% de la población activa',
    frecuencia: 'M',
    puntos: 36,
    fuente: { nombre: 'Eurostat', url: 'https://ec.europa.eu/eurostat/databrowser/view/une_rt_m/default/table' },
    eurostat: { dataset: 'une_rt_m', filtros: { geo: 'ES', s_adj: 'SA', age: 'TOTAL', sex: 'T', unit: 'PC_ACT' } },
  },
  'paro-juvenil-espana': {
    titulo: { es: 'Paro juvenil en España (menores de 25, desestacionalizado)', en: 'Spain youth unemployment (under 25, seasonally adjusted)' },
    unidad: '% de la población activa',
    frecuencia: 'M',
    puntos: 36,
    fuente: { nombre: 'Eurostat', url: 'https://ec.europa.eu/eurostat/databrowser/view/une_rt_m/default/table' },
    eurostat: { dataset: 'une_rt_m', filtros: { geo: 'ES', s_adj: 'SA', age: 'Y_LT25', sex: 'T', unit: 'PC_ACT' } },
  },
  'pib-espana': {
    titulo: { es: 'PIB de España (variación trimestral, volumen)', en: 'Spain GDP (quarter-on-quarter, volume)' },
    unidad: '%',
    frecuencia: 'Q',
    puntos: 16,
    fuente: { nombre: 'Eurostat', url: 'https://ec.europa.eu/eurostat/databrowser/view/namq_10_gdp/default/table' },
    eurostat: { dataset: 'namq_10_gdp', filtros: { geo: 'ES', unit: 'CLV_PCH_PRE', s_adj: 'SCA', na_item: 'B1GQ' } },
  },
  'deuda-publica-espana': {
    titulo: { es: 'Deuda pública de España', en: 'Spain government debt' },
    unidad: '% del PIB',
    frecuencia: 'Q',
    puntos: 16,
    fuente: { nombre: 'Eurostat', url: 'https://ec.europa.eu/eurostat/databrowser/view/gov_10q_ggdebt/default/table' },
    eurostat: { dataset: 'gov_10q_ggdebt', filtros: { geo: 'ES', unit: 'PC_GDP', sector: 'S13', na_item: 'GD' } },
  },
  'vivienda-espana': {
    titulo: { es: 'Precio de la vivienda en España (variación anual)', en: 'Spain house prices (annual rate)' },
    unidad: '%',
    frecuencia: 'Q',
    puntos: 16,
    fuente: { nombre: 'Eurostat', url: 'https://ec.europa.eu/eurostat/databrowser/view/prc_hpi_q/default/table' },
    eurostat: { dataset: 'prc_hpi_q', filtros: { geo: 'ES', purchase: 'TOTAL', unit: 'RCH_A' } },
  },
  'tipo-bce': {
    titulo: { es: 'Tipo de la facilidad de depósito del BCE', en: 'ECB deposit facility rate' },
    unidad: '%',
    frecuencia: 'B',
    puntos: 36,
    fuente: { nombre: 'Banco Central Europeo', url: 'https://data.ecb.europa.eu/data/datasets/FM/FM.B.U2.EUR.4F.KR.DFR.LEV' },
    ecb: { flujo: 'FM', clave: 'B.U2.EUR.4F.KR.DFR.LEV' },
  },
  'euribor-12m': {
    titulo: { es: 'Euríbor a 12 meses (media mensual)', en: '12-month Euribor (monthly average)' },
    unidad: '%',
    frecuencia: 'M',
    puntos: 36,
    fuente: { nombre: 'Banco Central Europeo', url: 'https://data.ecb.europa.eu/data/datasets/FM/FM.M.U2.EUR.RT.MM.EURIBOR1YD_.HSTA' },
    ecb: { flujo: 'FM', clave: 'M.U2.EUR.RT.MM.EURIBOR1YD_.HSTA' },
  },
  'inflacion-zona-euro': {
    titulo: { es: 'Inflación en la zona euro (IPCA, variación anual)', en: 'Euro area inflation (HICP, annual rate)' },
    unidad: '%',
    frecuencia: 'M',
    puntos: 36,
    fuente: { nombre: 'Eurostat', url: 'https://ec.europa.eu/eurostat/databrowser/view/prc_hicp_minr/default/table' },
    eurostat: { dataset: 'prc_hicp_minr', filtros: { geo: 'EA', coicop18: 'TOTAL', unit: 'RCH_A' } },
  },
  'paro-zona-euro': {
    titulo: { es: 'Tasa de paro en la zona euro (desestacionalizada)', en: 'Euro area unemployment rate (seasonally adjusted)' },
    unidad: '% de la población activa',
    frecuencia: 'M',
    puntos: 36,
    fuente: { nombre: 'Eurostat', url: 'https://ec.europa.eu/eurostat/databrowser/view/une_rt_m/default/table' },
    eurostat: { dataset: 'une_rt_m', filtros: { geo: 'EA21', s_adj: 'SA', age: 'TOTAL', sex: 'T', unit: 'PC_ACT' } },
  },
  'pib-zona-euro': {
    titulo: { es: 'PIB de la zona euro (variación trimestral, volumen)', en: 'Euro area GDP (quarter-on-quarter, volume)' },
    unidad: '%',
    frecuencia: 'Q',
    puntos: 16,
    fuente: { nombre: 'Eurostat', url: 'https://ec.europa.eu/eurostat/databrowser/view/namq_10_gdp/default/table' },
    eurostat: { dataset: 'namq_10_gdp', filtros: { geo: 'EA21', unit: 'CLV_PCH_PRE', s_adj: 'SCA', na_item: 'B1GQ' } },
  },
};

export const SERIES_IDS = Object.keys(SERIES);

/** The catalog as the planner reads it: one line per series. */
export function catalogoParaPlan(edicion = 'es') {
  return SERIES_IDS.map((id) => `- ${id}: ${SERIES[id].titulo[edicion === 'es' ? 'es' : 'en']} (${SERIES[id].fuente.nombre})`).join('\n');
}

const pad = (n) => String(n).padStart(2, '0');

/** "2026-11", "2026M11", "2026-Q3", "2026Q3" or "2026-11-28" -> the period's first day (days kept). */
export function periodDate(period) {
  let m = /^(\d{4})-?M?(\d{2})$/.exec(period);
  if (m) return `${m[1]}-${m[2]}-01`;
  m = /^(\d{4})-?Q([1-4])$/.exec(period);
  if (m) return `${m[1]}-${pad((Number(m[2]) - 1) * 3 + 1)}-01`;
  m = /^(\d{4}-\d{2}-\d{2})$/.exec(period);
  if (m) return m[1];
  throw new Error(`periodo que no entiendo: ${period}`);
}

async function getJson(fetchFn, url) {
  const res = await fetchFn(url, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(30000) });
  if (!res.ok) throw new Error(`${res.status} en ${new URL(url).hostname}`);
  return res.json();
}

async function fromIne(fetchFn, { tabla, serie }, n) {
  const data = await getJson(fetchFn, `${INE}/DATOS_TABLA/${tabla}?nult=${n}`);
  const s = data.find((x) => serie.test(x.Nombre ?? ''));
  if (!s) throw new Error(`el INE ya no tiene esa serie en la tabla ${tabla}`);
  return s.Data.filter((d) => typeof d.Valor === 'number' && !d.Secreto)
    .map((d) => ({ date: `${d.Anyo}-${pad(d.FK_Periodo)}-01`, value: d.Valor }))
    .sort((a, b) => a.date.localeCompare(b.date));
}

async function fromEurostat(fetchFn, { dataset, filtros }, n) {
  const q = new URLSearchParams({ ...filtros, lastTimePeriod: String(n) });
  const data = await getJson(fetchFn, `${EUROSTAT}/${dataset}?${q}`);
  const times = data.dimension?.time?.category?.index ?? {};
  const others = data.id.filter((d) => d !== 'time');
  if (others.some((d) => data.size[data.id.indexOf(d)] !== 1)) throw new Error('Eurostat devolvió más de una serie: filtros incompletos');
  return Object.entries(times)
    .map(([period, i]) => ({ date: periodDate(period), value: data.value?.[i] }))
    .filter((p) => typeof p.value === 'number')
    .sort((a, b) => a.date.localeCompare(b.date));
}

/**
 * A rate published only on the days it changes, as one reading per month:
 * each month takes the rate in force on its last day. Without this, the
 * chart would space years of calm and months of moves evenly.
 */
export function monthlyFromChanges(changes, n, now) {
  const out = [];
  const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  for (let k = n - 1; k >= 0; k--) {
    const month = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth() - k, 1));
    const monthEnd = new Date(Date.UTC(month.getUTCFullYear(), month.getUTCMonth() + 1, 0)).toISOString().slice(0, 10);
    const inForce = changes.filter((c) => c.date <= monthEnd).at(-1);
    if (inForce) out.push({ date: month.toISOString().slice(0, 10), value: inForce.value, dia: inForce.date });
  }
  return out;
}

async function fromEcb(fetchFn, { flujo, clave }, n, frecuencia, now) {
  // Rates that change on set days come as change dates only: a long history is a few dozen rows.
  const obs = frecuencia === 'B' ? 400 : n;
  const data = await getJson(fetchFn, `${ECB}/${flujo}/${clave}?format=jsondata&lastNObservations=${obs}`);
  const series = Object.values(data.dataSets?.[0]?.series ?? {})[0];
  const periods = data.structure?.dimensions?.observation?.[0]?.values ?? [];
  if (!series) throw new Error('el BCE no devolvió la serie');
  let points = Object.entries(series.observations)
    .map(([i, v]) => ({ date: periodDate(periods[Number(i)].id), value: v[0] }))
    .filter((p) => typeof p.value === 'number')
    .sort((a, b) => a.date.localeCompare(b.date));
  if (frecuencia === 'B') points = monthlyFromChanges(points, n, now).map((p) => ({ ...p, dia: now.toISOString().slice(0, 10) }));
  return points;
}

/**
 * Downloads a series and returns it ready to chart and to cite.
 *
 * @returns {Promise<{serie, titulo, unidad, frecuencia, fuente, consultado, puntos: {date, value}[]}>}
 */
export async function bajarSerie(id, { edicion = 'es', fetchFn = fetch, now = new Date() } = {}) {
  const def = SERIES[id];
  if (!def) throw new Error(`serie desconocida: ${id}`);
  let puntos;
  if (def.ine) puntos = await fromIne(fetchFn, def.ine, def.puntos);
  else if (def.eurostat) puntos = await fromEurostat(fetchFn, def.eurostat, def.puntos);
  else puntos = await fromEcb(fetchFn, def.ecb, def.puntos, def.frecuencia, now);
  puntos = puntos.slice(-def.puntos);
  if (puntos.length < 4) throw new Error(`${id}: solo ${puntos.length} datos`);
  const last = puntos.at(-1);
  const age = (now.getTime() - Date.parse(last.dia ?? last.date)) / 864e5;
  if (age > MAX_AGE[def.frecuencia]) throw new Error(`${id}: el último dato es de ${last.date}, demasiado viejo para presentarlo como actual`);
  return {
    serie: id,
    titulo: def.titulo[edicion === 'es' ? 'es' : 'en'],
    unidad: def.unidad,
    frecuencia: def.frecuencia,
    fuente: def.fuente,
    consultado: now.toISOString().slice(0, 10),
    // Three decimals at most: the Euribor comes with seven.
    puntos: puntos.map(({ date, value }) => ({ date, value: Math.round(value * 1000) / 1000 })),
  };
}

/** The series as a tracker-shaped object, so the fact sheet's tracker helpers can read it. */
export const comoTracker = (g) => ({
  slug: g.serie,
  title: g.titulo,
  unit: g.unidad,
  source: { name: g.fuente.nombre, url: g.fuente.url },
  series: g.puntos,
});
