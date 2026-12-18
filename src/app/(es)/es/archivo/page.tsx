import type { Metadata } from 'next';
import Listado from '@/components/es/Listado';
import { getArticulos } from '@/lib/articles';

export const metadata: Metadata = {
  title: 'Archivo',
  description: 'Todo lo publicado en la edición en español de AI Capital Wire, de lo más reciente a lo más antiguo.',
  alternates: { canonical: '/es/archivo/' },
};

export default async function ArchivoEs() {
  const articulos = await getArticulos();

  return (
    <div className="mx-auto w-full max-w-4xl px-5 py-12">
      <header className="border-b-2 border-rule-strong pb-6">
        <p className="eyebrow">Edición en español</p>
        <h1 className="t-h2 mt-2">Archivo</h1>
        <p className="meta mt-4">{articulos.length === 1 ? '1 artículo' : `${articulos.length} artículos`}</p>
      </header>
      <div className="divide-y divide-rule">
        {articulos.map((a) => (
          <div key={a.slug} className="py-7">
            <Listado articulo={a} />
          </div>
        ))}
      </div>
    </div>
  );
}
