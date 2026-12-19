import type { Dato, Entidad, Proyecto } from '@/lib/infra';
import { INFRA_TEXT, type InfraLang } from './textos';

/*
 * How each tracker field reads, shared by the React card (tracker page) and
 * the HTML card in articles, so a value never reads two ways.
 */

export const FIELDS = ['operador', 'ubicacion', 'potencia_mw', 'inversion', 'financiacion', 'estado', 'fecha_anuncio', 'operacion_prevista'] as const;
export type Campo = (typeof FIELDS)[number];
type DatoAny = Dato<unknown>;

/*
 * Formatting is done by hand, not with Intl: the server (Node) and the
 * browser ship different ICU data, and a card the filters re-render in the
 * browser must read exactly as the server wrote it.
 */
const MESES = {
  en: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
  es: ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'],
};

/** 1234.5 -> "1,234.5" (en) or "1234,5" / "12.345,5" (es), at most `dec` decimals. */
export function fmtNum(n: number, lang: InfraLang, dec = 1): string {
  const fixed = Number(n.toFixed(dec)).toString();
  const [int, frac] = fixed.split('.');
  const sep = lang === 'es' ? '.' : ',';
  // Spanish groups thousands only from five digits (RAE): 1234 but 12.345.
  const grouped = lang === 'es' && int.replace('-', '').length <= 4 ? int : int.replace(/\B(?=(\d{3})+(?!\d))/g, sep);
  return frac ? `${grouped}${lang === 'es' ? ',' : '.'}${frac}` : grouped;
}

export function fmtDate(iso: string | null | undefined, lang: InfraLang): string | null {
  if (!iso) return null;
  const m = /^(\d{4})(?:-(\d{2}))?(?:-(\d{2}))?$/.exec(iso);
  if (!m) return iso;
  const [, y, mo, d] = m;
  const mes = mo ? MESES[lang][Number(mo) - 1] : null;
  if (!mes) return y;
  return d ? `${Number(d)} ${mes} ${y}` : `${mes} ${y}`;
}

const SIMBOLO: Record<string, string> = { USD: '$', EUR: '€', GBP: '£', JPY: '¥' };

/** 15e9 USD -> "$15bn" (en) or "15.000 M$" (es); other currencies by code. */
export function fmtMoney(v: number, moneda: string | undefined, lang: InfraLang): string {
  const code = moneda || 'USD';
  const sym = SIMBOLO[code];
  if (lang === 'es') {
    const cifra = v >= 1e6 ? `${fmtNum(v / 1e6, 'es', 0)} M` : fmtNum(v, 'es', 0);
    return sym ? `${cifra}${sym}` : `${cifra} ${code}`;
  }
  const cifra = v >= 1e9 ? `${fmtNum(v / 1e9, 'en')}bn` : v >= 1e6 ? `${fmtNum(v / 1e6, 'en', 0)}m` : fmtNum(v, 'en', 0);
  return sym ? `${sym}${cifra}` : `${code} ${cifra}`;
}

export function fmtPotencia(mw: number, lang: InfraLang): string {
  return mw >= 1000 ? `${fmtNum(mw / 1000, lang, 2)} GW` : `${fmtNum(mw, lang, 0)} MW`;
}

const PAISES: Record<string, { en: string; es: string }> = {
  US: { en: 'United States', es: 'Estados Unidos' },
  ES: { en: 'Spain', es: 'España' },
  GB: { en: 'United Kingdom', es: 'Reino Unido' },
  IE: { en: 'Ireland', es: 'Irlanda' },
  FR: { en: 'France', es: 'Francia' },
  DE: { en: 'Germany', es: 'Alemania' },
  NL: { en: 'Netherlands', es: 'Países Bajos' },
  NO: { en: 'Norway', es: 'Noruega' },
  SE: { en: 'Sweden', es: 'Suecia' },
  FI: { en: 'Finland', es: 'Finlandia' },
  PT: { en: 'Portugal', es: 'Portugal' },
  IT: { en: 'Italy', es: 'Italia' },
  AE: { en: 'United Arab Emirates', es: 'Emiratos Árabes Unidos' },
  SA: { en: 'Saudi Arabia', es: 'Arabia Saudí' },
  IN: { en: 'India', es: 'India' },
  JP: { en: 'Japan', es: 'Japón' },
  KR: { en: 'South Korea', es: 'Corea del Sur' },
  TW: { en: 'Taiwan', es: 'Taiwán' },
  MY: { en: 'Malaysia', es: 'Malasia' },
  SG: { en: 'Singapore', es: 'Singapur' },
  AU: { en: 'Australia', es: 'Australia' },
  CA: { en: 'Canada', es: 'Canadá' },
  MX: { en: 'Mexico', es: 'México' },
  BR: { en: 'Brazil', es: 'Brasil' },
  CL: { en: 'Chile', es: 'Chile' },
};

/** ISO country code to its name in the edition's language; an unlisted code as written. */
export function paisNombre(code: string | undefined | null, lang: InfraLang): string {
  if (!code || code === 'desconocido') return INFRA_TEXT[lang].unknown;
  return PAISES[code]?.[lang] ?? code;
}

export const nombreEntidad = (id: string | null | undefined, entidades: Entidad[], fallback = '') =>
  (id ? entidades.find((e) => e.id === id)?.nombre : null) ?? (fallback || id || '');

/** The field's value as text, or null when no document gives it (it then reads "unknown"). */
export function valorDe(campo: Campo, d: DatoAny, p: Proyecto, entidades: Entidad[], lang: InfraLang): string | null {
  if (d?.valor == null) return null;
  const base = valorBase(campo, d, p, entidades, lang);
  // A note is shown only in its own edition: a Spanish note never reaches the English page.
  const nota = lang === 'en' ? d.nota_en : d.nota;
  return nota ? `${base} (${nota})` : base;
}

function valorBase(campo: Campo, d: DatoAny, p: Proyecto, entidades: Entidad[], lang: InfraLang): string {
  const t = INFRA_TEXT[lang];
  const mas = d.minimo ? t.moreThan : '';
  const texto = String(lang === 'en' && d.valor_en ? d.valor_en : d.valor);
  switch (campo) {
    case 'potencia_mw':
      return mas + fmtPotencia(Number(d.valor), lang);
    case 'inversion':
      return `${mas}${fmtMoney(Number(d.valor), d.moneda, lang)}${d.tipo ? ` · ${t.inversion[d.tipo] ?? d.tipo}` : ''}`;
    case 'estado':
      return t.estados[String(d.valor)] ?? String(d.valor);
    case 'fecha_anuncio':
    case 'operacion_prevista':
      return fmtDate(String(d.valor), lang) ?? String(d.valor);
    case 'operador':
      return nombreEntidad(String(d.valor), entidades, String(d.valor));
    case 'ubicacion':
      return p.ubicacion.pais ? `${texto}, ${paisNombre(p.ubicacion.pais, lang)}` : texto;
    default:
      return texto;
  }
}

/** A history entry read the way the current value reads (it may carry its own currency or type). */
export function valorHistorial(campo: Campo, d: DatoAny, h: NonNullable<DatoAny['historial']>[number], p: Proyecto, entidades: Entidad[], lang: InfraLang) {
  // The entry reads with its own qualifiers, never the current value's.
  return valorDe(campo, { valor: h.valor, fuente: h.fuente, moneda: h.moneda ?? d.moneda, tipo: h.tipo, minimo: h.minimo, nota: h.nota, nota_en: h.nota_en, valor_en: h.valor_en }, p, entidades, lang);
}
