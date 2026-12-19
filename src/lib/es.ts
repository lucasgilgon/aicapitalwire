/**
 * The Spanish edition, under /es/. Its own sections, its own voice, the same
 * publication: same editor, same standards, same organisation in the
 * structured data. Nothing here is a translation of the English edition — the
 * office writes for Spanish readers about Spanish and European politics, the
 * economy and artificial intelligence.
 */

import { site } from './site';

export const edicion = {
  name: `${site.name}`,
  label: 'Edición en español',
  tagline: 'IA, política y dinero, contados desde la fuente.',
  description:
    'Inteligencia artificial, política y economía al momento, en español. Cada noticia sale ' +
    'del documento original —el BOE, el Consejo de Ministros, el Congreso, el INE, el Banco de ' +
    'España, los propios laboratorios de IA— y se publica con sus fuentes enlazadas.',
  url: `${site.url}/es`,
  locale: 'es_ES',
  language: 'es',
  /** Below this many articles the edition is not announced to search engines or linked from the English site. */
  minimoParaIndexar: 3,
} as const;

export type SeccionSlug = 'inteligencia-artificial' | 'politica' | 'economia' | 'internacional';

export interface Seccion {
  slug: SeccionSlug;
  name: string;
  short: string;
  description: string;
}

export const secciones: Seccion[] = [
  {
    slug: 'inteligencia-artificial',
    name: 'Inteligencia artificial',
    short: 'IA',
    description:
      'Los modelos, los laboratorios, los chips y el dinero detrás de la IA: lo que sale, lo que ' +
      'cuesta, lo que de verdad hace y quién gana con ello.',
  },
  {
    slug: 'politica',
    name: 'Política',
    short: 'Política',
    description:
      'España y Europa al momento: el BOE, el Consejo de Ministros, el Congreso y Bruselas, ' +
      'contados desde el documento original y con la versión de cada parte.',
  },
  {
    slug: 'economia',
    name: 'Economía',
    short: 'Economía',
    description:
      'Tipos, inflación, empleo, vivienda, bolsa y empresas: los datos oficiales y lo que ' +
      'significan para el bolsillo.',
  },
  {
    slug: 'internacional',
    name: 'Internacional',
    short: 'Internacional',
    description:
      'Geopolítica, aranceles, sanciones, energía y defensa: lo que pasa fuera y cómo llega ' +
      'a España.',
  },
];

export const seccionMap = Object.fromEntries(secciones.map((s) => [s.slug, s])) as Record<
  SeccionSlug,
  Seccion
>;

export const isSeccionSlug = (slug: string): slug is SeccionSlug => slug in seccionMap;

export const navEs = [
  ...secciones.map((s) => ({ href: `/es/${s.slug}`, label: s.short })),
  { href: '/terminal', label: 'Terminal' },
  { href: '/es/archivo', label: 'Archivo' },
];

/** The same person as `author` in site.ts, told in Spanish. Nothing added, nothing dropped. */
export const autorEs = {
  role: 'Fundador y director',
  bio:
    'Lucas Gil Gonzalez fundó AI Capital Wire en 2026. Estudia Relaciones Internacionales, en ' +
    'inglés, en la Universidad Camilo José Cela de Madrid, donde se centra en el análisis ' +
    'macroeconómico y la economía política internacional, y tiene el título de Técnico Superior ' +
    'en Comercio Internacional por el IES Clara del Rey. Desde 2024 opera con su propio capital ' +
    'en divisas y arbitraje de materias primas físicas, dimensionando posiciones según los datos ' +
    'macro —IPC, decisiones de los bancos centrales— y el riesgo geopolítico, con el control de ' +
    'pérdidas como primera regla. Escribe sobre los mercados en los que opera, y lo dice cuando ' +
    'tiene una posición.',
} as const;

export const avisoArticulo =
  'Este artículo es periodismo y análisis, no asesoramiento financiero ni una recomendación de ' +
  'voto. No tiene en cuenta tus objetivos ni tu situación. Invertir conlleva el riesgo de perder ' +
  'capital.';

/** Spanish dates as a Spanish newspaper prints them: «18 dic 2026», «18 de diciembre de 2026». */
export const fechaCorta = (iso: string) =>
  new Date(iso)
    .toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
    .replace('.', '');

export const fechaLarga = (iso: string) =>
  new Date(iso).toLocaleDateString('es-ES', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });

/** «18 dic, 09:40» in Madrid time, for the breaking-news rail. */
export const horaMadrid = (iso: string) =>
  new Date(iso).toLocaleTimeString('es-ES', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Europe/Madrid',
  });
