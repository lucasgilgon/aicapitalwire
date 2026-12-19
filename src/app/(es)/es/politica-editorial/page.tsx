import type { Metadata } from 'next';
import Link from 'next/link';
import StaticPage from '@/components/StaticPage';
import { author, site } from '@/lib/site';

export const metadata: Metadata = {
  title: 'Política editorial',
  description: `Cómo elige, comprueba, corrige y financia ${site.name} lo que publica en español.`,
  alternates: { canonical: '/es/politica-editorial/' },
};

/** The English editorial policy, as it applies to the Spanish edition, plus what politics adds. */
export default function PoliticaEditorial() {
  return (
    <StaticPage title="Política editorial" intro="Las reglas que cumple cada artículo de la edición en español.">
      <p className="meta">Actualizada el 18 de diciembre de 2026</p>

      <h2>Quién decide</h2>
      <p>
        {site.name} es una publicación independiente. {author.name} toma todas las decisiones
        editoriales. Ningún anunciante, partido, empresa ni inversor decide qué contamos ni qué
        concluimos.
      </p>

      <h2>De dónde sale cada noticia</h2>
      <p>
        Del documento original siempre que existe: el Boletín Oficial del Estado, las referencias
        del Consejo de Ministros, el Congreso y el Senado, el INE, el Banco de España, la Comisión
        Europea, los registros de la SEC, y los anuncios y artículos técnicos de los propios
        laboratorios de inteligencia artificial. Cuando usamos una estimación de terceros, decimos
        de quién es y de qué fecha.
      </p>
      <p>
        Una publicación en redes sociales nunca es la fuente de una noticia: es un aviso. Si un
        responsable público anuncia algo en X o en Bluesky, lo que publicamos es lo que dijo, citado
        como suyo, y lo contrastamos con el documento oficial antes de darlo por hecho.
      </p>

      <h2>Política sin bando</h2>
      <p>
        En la sección de política contamos lo que se aprueba, se vota o se anuncia, con la versión de
        cada parte afectada cuando la ha dado en público. No pedimos el voto para nadie, no usamos
        adjetivos de trinchera y separamos siempre el hecho del análisis: lo que es interpretación
        nuestra va marcado como tal («Nuestra lectura:»).
      </p>

      <h2>Hechos y análisis</h2>
      <p>
        No publicamos afirmaciones que no podamos atribuir. Si un dato está discutido, decimos quién
        lo discute. Cada tesis de inversión se publica con el argumento en contra, con la misma
        fuerza. Nada de lo que publicamos es una recomendación de comprar o vender.
      </p>

      <h2 id="ia">Cómo usamos la IA</h2>
      <p>
        Desde diciembre de 2026, parte de nuestros artículos se redactan con IA. Una redacción
        automática construida sobre Claude, de Anthropic, vigila las fuentes primarias y propone una
        noticia cuando una de ellas publica algo que importa. El borrador se escribe a partir de una
        ficha en la que cada dato está ligado al documento del que sale, y de nada más.
      </p>
      <p>
        Antes de que lo vea nadie, un programa comprueba cada cifra del borrador contra esa ficha y
        cada enlace contra las fuentes consultadas, y una revisión independiente lo lee afirmación
        por afirmación buscando lo que no está respaldado, lo exagerado o lo parcial. Un borrador que
        no pasa llega bloqueado y no puede publicarse tal cual. Uno que pasa llega igualmente a{' '}
        {author.name}, que lo lee, lo corrige si hace falta y decide si sale. Nada redactado así
        llega a la web sin esa decisión. Estos artículos lo dicen arriba y enumeran sus fuentes al
        final.
      </p>

      <h2>Correcciones</h2>
      <p>
        Corregimos en público. Un error de fondo —una cifra, una cita mal atribuida— se corrige en el
        artículo y se anota al pie con la fecha y lo que cambió, y queda en nuestro{' '}
        <Link href="/corrections">registro de correcciones</Link> (en inglés). Escríbenos a{' '}
        <a href={`mailto:${site.email}`}>{site.email}</a> con el enlace y la frase concreta.
      </p>

      <h2>Publicidad</h2>
      <p>
        La web se financia con publicidad. Los anuncios se colocan de forma automática y ningún
        anunciante ve un artículo antes de que salga. El resto de la política, en inglés, está en
        nuestra <Link href="/editorial-policy">Editorial Policy</Link> y en el{' '}
        <Link href="/disclaimer">aviso legal</Link>.
      </p>
    </StaticPage>
  );
}
