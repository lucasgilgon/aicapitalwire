# La oficina editorial

Un equipo de departamentos automáticos que vigila fuentes primarias, propone historias, las investiga, las escribe, las verifica y te las deja como **pull request**. **Publicar = fusionar ese PR.** Cerrarlo = descartarlo. La oficina no publica nada sola (con una excepción que nace apagada: las notas de datos, abajo).

Todo lo de pago nace a cero: con `gasto.tope_mensual_usd: 0` la oficina mira las fuentes pero no gasta ni un céntimo.

## Puesta en marcha (una vez)

1. **Clave de Claude**, en el secreto de Actions `ANTHROPIC_API_KEY` del repo `aicapitalwire`. GitHub y Cloudflare no dejan leer el valor de un secreto a nadie, así que no se puede copiar de otro repo: hay que volver a ponerlo. Dos formas:
   - **La misma clave que usas en roiblaze-leads.** Está en el `.env` de ese repo en tu ordenador. Desde esa carpeta, con `gh` iniciado, este comando la copia sin enseñarla:
     `grep '^ANTHROPIC_API_KEY=' .env | cut -d= -f2- | gh secret set ANTHROPIC_API_KEY --repo lucasgilgon/aicapitalwire`
   - **Una clave nueva** (mejor para ver el gasto de cada proyecto por separado): [platform.claude.com](https://platform.claude.com) → Settings → API Keys → Create Key (por ejemplo `aicapitalwire-oficina`). Luego, **desde el navegador**: repo `aicapitalwire` → Settings → Secrets and variables → Actions → New repository secret → nombre `ANTHROPIC_API_KEY`.

   No la pegues nunca en un chat ni en un archivo del repo. En la consola de Anthropic (Limits) puedes poner además un límite de gasto mensual: es el freno que no depende de este código.
2. **Dejar que Actions abra PR.** Settings → Actions → General → Workflow permissions → marca «Allow GitHub Actions to create and approve pull requests». Sin esto la oficina sube la rama y te abre un issue con el enlace para abrir el PR a mano.
3. **Fusiona la rama de la oficina** en `main`.
4. **El tope del mes.** En `oficina/config.json`, `gasto.tope_mensual_usd`: **20 $** desde el 18-dic-2026 (Lucas: «30 como muchísimo o 20»). Con 2 $ por artículo como mucho da para 10 artículos seguros, y hacia 20 si cuestan alrededor de 1 $; Mantenimiento y los textos para redes salen de la misma bolsa. Al llegar al tope, la oficina deja de escribir hasta el mes siguiente. Para cubrir todos los laborables, 30. Se edita desde el móvil con el lápiz de GitHub (0 = no gastar nada).
5. **Primera tirada en seco.** Actions → «Oficina · Redacción» → Run workflow, con «En seco» marcado. Escribe un artículo completo pero no abre PR: lo verás en el resumen de la ejecución y como artefacto `oficina-salida` (artículo, portada, expediente y el texto que llevaría el PR). **Esta tirada gasta dinero de verdad.**
6. Si te convence, a partir del día siguiente la tirada de las 06:17 UTC abre PR sola. Si no, ajusta fuentes y tickers en `oficina/config.json` o apaga `departamentos.redaccion`.

> **Sin probar contra la API real.** Los pasos que llaman a Claude (Planificación, Investigación, Redacción, Verificación, Mantenimiento y los textos de Distribución) no se han podido ejecutar al construir la oficina, porque la clave no se puede usar en ese entorno. Todo lo demás —Radar, comprobaciones, SEO, portada, build, tablero— está probado. La primera tirada en seco es la prueba de verdad; si algo falla, el error queda en el tablero y en la ejecución de Actions.

## Un día de trabajo

La tirada (`scripts/oficina/tirada.mjs`, laborables a las 06:17 UTC):

| Departamento | Qué hace | ¿Usa Claude? |
| --- | --- | --- |
| **Radar** | Lee fuentes primarias de los últimos días: SEC EDGAR (8-K, 10-Q, 10-K, 6-K, 20-F de los tickers de la config), Federal Register (BIS, USTR, OFAC y órdenes presidenciales que mueven mercados), Reserva Federal, EIA, USTR y los movimientos de nuestros trackers. Quita lo ya visto. | No |
| **Planificación** | Elige como mucho una historia, o ninguna («hoy no hay nada que merezca la pena» es una respuesta válida). No repite lo que ya cubre el archivo ni lo que está esperando tu revisión. | Sí (esfuerzo medio) |
| **Investigación** | Descarga el documento primario (gratis), investiga con **3 búsquedas y 2 páginas como mucho** y monta la **ficha**: cada hecho con su URL y la frase exacta que lo respalda. Un hecho cuya URL no se consultó de verdad se tira. Menos de 5 hechos comprobables = no se escribe. | Sí (medio; la ficha, bajo) |
| **Redacción** | Escribe desde la ficha, sin acceso a la web, con la voz y los bloques de la casa (Key Takeaways, bull/bear, tabla de impacto con «Net impact», FAQ, fuentes). | Sí (medio) |
| **Verificación** | Comprobaciones por código: cada cifra contra la ficha, cada enlace contra lo consultado o contra páginas nuestras que existan, bloques obligatorios, frases prohibidas (consejo personal, BUY/SELL, «risk-free»…), marcadores de gráficos, enlaces vivos. Y un verificador aparte que lee el borrador afirmación por afirmación. Un problema **grave** → una ronda de corrección; si sigue, el artículo va **bloqueado**. | Sí (alto: es el freno) |
| **SEO** | Slug único, etiquetas con la ortografía del archivo, índice con anclas que funcionan, portada tipográfica con la marca (no imágenes generadas), front matter con el aviso de IA. Compila la web con el artículo dentro. | No |
| **Publicación** | Rama `oficina/<slug>` y PR con resumen en español, tabla de verificación, avisos, lagunas y fuentes. Vercel hace la vista previa. Te pide revisión. | No |

Un artículo **bloqueado** también te llega, con `⛔` en el título y `draft: true` en el front matter: aunque lo fusiones por error, no se publica. Si lo arreglas tú, cambia `draft: true` por `draft: false` antes de fusionar.

Si hay 3 PR esperando (`redaccion.max_prs_abiertos`), la oficina no escribe otro.

### Pedir un tema concreto

Actions → «Oficina · Redacción» → Run workflow → «Tema concreto»: describe la historia y pega las URL de las fuentes. Desmarca «En seco» si quieres el PR directamente.

## Después de fusionar: Distribución

Al llegar un artículo a `main` («Oficina · Distribución»):

- Fija `pubDate` al momento de la fusión (si el PR esperó dos días, se publica hoy y lo dice).
- Cuando la página responde, avisa a **IndexNow** (Bing y compañía; Google lee el sitemap). La clave está en `public/3cec4450d5cebe086468d5013c260393.txt`.
- Abre un issue **«Para redes»** con el hilo de X y el post de LinkedIn listos para copiar, con enlaces UTM. No publica en ninguna red.

## Mantenimiento (domingos)

- **Datos desfasados:** artículos con un tracker incrustado cuyo dato se ha movido mucho desde que se escribieron (`mantenimiento.umbral_cambio`, 20 % por defecto; para tipos e inflación, el doble del umbral en puntos) y con más de 45 días sin revisar. Propone **una** actualización por semana como PR, al estilo del artículo del petróleo: nota fechada arriba, sección «Update, <fecha>» antes de las FAQ, el texto original intacto. Si los datos nuevos contradicen la tesis, te lo avisa para que decidas si va también al registro de correcciones.
- **Enlaces rotos:** comprueba todos los enlaces externos del archivo y lista en el tablero los que dan 404/410. Se arreglan a mano.

## Dirección y el tablero

El **tablero** es un issue fijado con la etiqueta `oficina-estado`. Lo reescribe cada ejecución: modo de cada departamento (🟢 trabaja solo, 🟠 te necesita/parado, ⚪ apagado, ⏸️ pausa), gasto del mes contra el tope, PR esperando, salud de cada fuente, mantenimiento y los últimos movimientos. Debajo, en un comentario HTML, va la memoria de la oficina (lo gastado y lo ya visto). **No lo edites**: si se rompe ese bloque, la oficina se para en vez de olvidar lo que lleva gastado.

Los lunes, «Oficina · Dirección» deja en el tablero el **informe semanal**: publicados, descartados, bloqueados, coste y la racha para la autopublicación. Con Search Console conectado añade clics e impresiones de los artículos de la oficina frente al resto (opcional: secreto `GSC_SERVICE_ACCOUNT_JSON` con la clave de una cuenta de servicio añadida como usuario en Search Console, y variable `GSC_SITE`, por ejemplo `sc-domain:aicapitalwire.com`).

## Autopublicación de notas de datos (nace apagada)

Una **nota de datos** es una pieza corta sobre un tracker que se ha movido; todas sus cifras salen del tracker (la lectura, la anterior, el cambio, el cambio en un año y la distancia al máximo y al mínimo de la serie), sin buscar nada en la web. Si la historia necesita algo más —por qué se ha movido, quién lo decidió, cómo reaccionó el mercado— Planificación la trata como noticia, con el tracker incrustado; una decisión de tipos de un banco central siempre es noticia (lo aprendido en la primera tirada en seco, 18-dic-2026: la subida de la Fed salió como nota de datos y quedó bloqueada por quedarse corta). Solo ellas pueden publicarse sin tu revisión, y solo si se cumplen las tres cosas:

1. `autopublicacion.notas_de_datos: true`;
2. una racha de `autopublicacion.racha_minima` (20) PR de la oficina que fusionaste **sin tocar** (sin commits tuyos en la rama); un PR que editas o cierras sin fusionar reinicia la racha;
3. la nota pasa todo sin un solo aviso.

Entonces firma **AI Capital Wire Data Desk** (no una persona), lleva `automated: true`, la página lo dice arriba y la política editorial muestra el párrafo del Data Desk. El PR queda con la etiqueta `oficina:autopublicado`; si algo sale mal, revierte el commit.

## Los interruptores (`oficina/config.json`)

| Campo | Qué hace |
| --- | --- |
| `pausa` | `true` para todo. |
| `modelo` | Modelo de Claude. Por defecto `claude-opus-5-5`. |
| `revisor` | Tu usuario de GitHub: se te asignan PR, tablero e issues. |
| `gasto.tope_mensual_usd` | Tope del mes. **0 = no gastar nada.** |
| `gasto.tope_por_articulo_usd` | Lo más que puede costar un artículo, de la planificación a los textos para redes (**2 $**). Se reparte entre los pasos (abajo, «Coste»). |
| `departamentos.*` | Encender o apagar cada departamento. Sin Verificación no se entrega ningún artículo. |
| `redaccion.dias` | Días de la semana (0 domingo … 6 sábado). |
| `redaccion.max_prs_abiertos` | Cuántos PR pueden esperar a la vez. |
| `redaccion.rondas_de_correccion` | Rondas de corrección tras Verificación (2). Cada ronda solo empieza si el tope del artículo aún paga la corrección y la verificación que va detrás. |
| `redaccion.comprobar_enlaces` | Comprobar que los enlaces externos responden. |
| `radar.*` | Días hacia atrás, fuentes (encender/apagar), tickers vigilados en la SEC, formularios. |
| `trackers.umbral*` | Cuánto tiene que moverse un tracker para proponer una nota de datos. |
| `mantenimiento.*` | Umbral de dato desfasado y días mínimos desde la última revisión. |
| `autopublicacion.*` | El interruptor y la racha mínima. |
| `distribucion.*` | Campaña UTM e IndexNow. |

La fuente **Defensa** (contratos del Pentágono) está apagada: war.gov bloquea a los bots y la oficina no se disfraza de navegador para saltárselo.

## Las órdenes (GitHub Actions)

| Workflow | Cuándo |
| --- | --- |
| Oficina · Redacción | Laborables 06:17 UTC, o a mano (en seco, tema, forzar). |
| Oficina · Distribución | Al llegar artículos a `main`. |
| Oficina · Mantenimiento | Domingos 07:41 UTC, o a mano. |
| Oficina · Dirección | Lunes 08:23 UTC, o a mano. |
| Oficina · Pruebas | Al cambiar el código de la oficina. Gratis. |

Comparten grupo de concurrencia `oficina`: nunca escriben el tablero a la vez.

## Coste

**Un artículo cuesta 2 $ como mucho** (`gasto.tope_por_articulo_usd`). El tope se reparte entre los pasos (`REPARTO` en `scripts/oficina/lib/gasto.mjs`), y ningún paso puede gastar más que su parte:

| Paso | Parte de 2 $ | Cómo se frena |
| --- | --- | --- |
| Planificación | 0,12 $ | Su `max_tokens` sale de lo que queda de su parte después de pagar la entrada. |
| Investigación | 0,56 $ | 3 búsquedas y 2 páginas como mucho, cada página recortada a 5.000 tokens, documentos primarios recortados. Si una búsqueda larga se come su parte, no se sigue. |
| Ficha | 0,19 $ | Como Planificación; no vuelve a recibir los documentos, y se queda en 18 hechos como mucho con citas cortas. |
| Redacción | 0,36 $ | Como Planificación. De modelo de estilo recibe solo el principio de un artículo del archivo, y la ficha sin sangrías: así casi toda su parte es para pensar y escribir. |
| Verificación (×2 si hay corrección) | 0,20 $ cada una | Como Planificación; apunta solo lo que falla, no cada frase que está bien. |
| Corrección | 0,30 $ | Esfuerzo bajo: arregla una lista, no reescribe. Solo si el tope aún paga la corrección **y** la segunda verificación; si no, el artículo llega bloqueado con la lista de problemas. |
| Textos para redes | 0,06 $ | Con el principio del artículo, no entero. |

Suman 1,99 $. Lo único que no se puede acotar al céntimo antes de llamar es la investigación, porque las páginas se releen en cada búsqueda: por eso va con esos límites y con el freno entre tandas. Tampoco empieza un artículo si al mes no le queda para uno entero.

Lo normal debería quedar bastante por debajo, hacia 1 $ por artículo. Datos reales de las pruebas en seco del 18-dic-2026: una nota de datos completa, 0,51 $; una noticia que se cortó en la ficha, 0,84 $ hasta ahí; otra que se cortó en Redacción, 1,03 $ hasta ahí (planificar 0,10 $, investigar y hacer la ficha 0,63 $). Después de esas dos se rehízo el reparto de arriba, y la cuarta prueba escribió la noticia entera de la subida de la Fed (comunicado, rueda de prensa, «dots» y reacción del mercado) por 1,30 $; quedó bloqueada por dos frases sin respaldo que una segunda ronda de corrección habría arreglado. Una tirada que decide no escribir cuesta céntimos. Un mes con artículo cada laborable costaría 45 $ como mucho; con el tope en 20 $, la oficina para al llegar y no escribe más hasta el mes siguiente. La cifra que vale es la de la consola de Anthropic; el tablero lleva la estimación de la oficina, que cobra cada respuesta al precio del modelo más caro entre el pedido y el que respondió.

Si aun así quieres gastar menos, cambiar `modelo` a `claude-sonnet-5-5` cuesta la mitad por token (2 $ y 10 $ por millón, frente a 4 $ y 20 $). Es decisión tuya: no lo he cambiado.

**Fallback del servidor activado:** si un clasificador de seguridad rechaza una petición, Anthropic la repite con el modelo de respaldo recomendado dentro de la misma llamada (`fallbacks: "default"`). Si toda la cadena se niega, la tirada se para y lo dice.

## Lo que no hace, a propósito

- No publica artículos (salvo notas de datos con el interruptor y la racha).
- No publica en redes: te deja los textos.
- No inventa autores: los artículos los firma quien los aprueba; las notas automáticas, el Data Desk.
- No genera imágenes: portadas tipográficas, con el crédito «Graphic: AI Capital Wire».
- No se salta bloqueos de bots ni usa fuentes que no sean primarias para originar una historia.
- No toca el texto publicado salvo para añadir actualizaciones fechadas que tú fusionas.

## Pruebas y comandos

```bash
npm test
```

```bash
npm run oficina:radar
```

`npm run oficina -- --seco` hace una tirada en seco en local (necesita `ANTHROPIC_API_KEY` en el entorno y tope mensual mayor que 0; sin `GITHUB_TOKEN` guarda la memoria en `oficina/.estado-local.json`).

## Mapa del código

- `scripts/oficina/tirada.mjs` — la tirada diaria.
- `scripts/oficina/{radar,planificacion,investigacion,redaccion,verificacion,seo,publicacion}.mjs` — los departamentos de la tirada.
- `scripts/oficina/{mantenimiento,distribucion,direccion}.mjs` — los semanales y el de después de publicar.
- `scripts/oficina/lib/` — config, memoria (`estado`), gasto, cliente de Claude (`llm`), GitHub, fuentes, cifras, verificación, formato de la casa.
- `oficina/config.json` — los interruptores. `oficina/expedientes/` — el expediente de cada artículo (plan, ficha, verificación), que llega con su PR.
- Web: `src/lib/articles.ts` (campos `aiAssisted`, `automated`, `imageCredit`), `src/app/[slug]/page.tsx` (aviso, firma Data Desk), `src/app/editorial-policy/page.tsx` (sección «Use of AI»).
