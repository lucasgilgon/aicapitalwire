'use client';

import { useId, useState } from 'react';
import type { Entidad, Proyecto } from '@/lib/infra';
import ProyectoCard from './ProyectoCard';
import { paisNombre } from './formato';
import { INFRA_TEXT, type InfraLang } from './textos';

/*
 * The tracker's filters (status, country, company) over the project cards.
 * The page renders every card on the server, so without JavaScript the
 * reader sees them all; the filters only narrow what is shown.
 */

export interface ItemFiltro {
  id: string;
  estado: string;
  pais: string;
  empresas: string[];
}

export default function InfraTracker({
  proyectos,
  entidades,
  items,
  facetas,
  lang = 'en',
}: {
  proyectos: Proyecto[];
  entidades: Entidad[];
  items: ItemFiltro[];
  facetas: { estados: string[]; paises: string[]; empresas: [string, string][] };
  lang?: InfraLang;
}) {
  const t = INFRA_TEXT[lang];
  const [estado, setEstado] = useState('');
  const [pais, setPais] = useState('');
  const [empresa, setEmpresa] = useState('');
  const uid = useId();
  const porId = new Map(items.map((i) => [i.id, i]));
  const visibles = proyectos.filter((p) => {
    const i = porId.get(p.id);
    if (!i) return true;
    return (!estado || i.estado === estado) && (!pais || i.pais === pais) && (!empresa || i.empresas.includes(empresa));
  });
  const activo = Boolean(estado || pais || empresa);
  const select = 'mt-1 block w-full min-w-0 rounded border border-rule-strong bg-surface px-2 py-2 text-[0.95rem] text-ink';

  return (
    <div>
      <form className="grid gap-3 border-y border-rule py-4 sm:grid-cols-3" aria-label={t.filters} onSubmit={(e) => e.preventDefault()}>
        <label className="block text-xs font-semibold uppercase tracking-wide text-ink-mute" htmlFor={`${uid}-estado`}>
          {t.status}
          <select id={`${uid}-estado`} className={select} value={estado} onChange={(e) => setEstado(e.target.value)}>
            <option value="">{t.all}</option>
            {facetas.estados.map((s) => (
              <option key={s} value={s}>
                {t.estados[s] ?? s}
              </option>
            ))}
          </select>
        </label>
        <label className="block text-xs font-semibold uppercase tracking-wide text-ink-mute" htmlFor={`${uid}-pais`}>
          {t.country}
          <select id={`${uid}-pais`} className={select} value={pais} onChange={(e) => setPais(e.target.value)}>
            <option value="">{t.all}</option>
            {facetas.paises.map((c) => (
              <option key={c} value={c}>
                {paisNombre(c, lang)}
              </option>
            ))}
          </select>
        </label>
        <label className="block text-xs font-semibold uppercase tracking-wide text-ink-mute" htmlFor={`${uid}-empresa`}>
          {t.company}
          <select id={`${uid}-empresa`} className={select} value={empresa} onChange={(e) => setEmpresa(e.target.value)}>
            <option value="">{t.all}</option>
            {facetas.empresas.map(([id, nombre]) => (
              <option key={id} value={id}>
                {nombre}
              </option>
            ))}
          </select>
        </label>
      </form>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <p className="meta" aria-live="polite">
          {t.shown(visibles.length, proyectos.length)}
        </p>
        {activo && (
          <button
            type="button"
            className="text-sm underline underline-offset-2"
            onClick={() => {
              setEstado('');
              setPais('');
              setEmpresa('');
            }}
          >
            {t.reset}
          </button>
        )}
      </div>

      {visibles.length ? (
        visibles.map((p) => <ProyectoCard key={p.id} p={p} entidades={entidades} lang={lang} />)
      ) : (
        <p className="mt-6 italic text-ink-mute">{t.none}</p>
      )}
    </div>
  );
}
