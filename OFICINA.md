# La oficina editorial

Un equipo de departamentos automáticos que vigila fuentes primarias, propone historias, las investiga, las escribe, las verifica y te las deja como **pull request**. **Publicar = fusionar ese PR.** Cerrarlo = descartarlo. La oficina no publica artículos sola (con una excepción que nace apagada: las notas de datos, abajo). Lo que sí hace sola, al fusionar tú un artículo, es publicarlo en redes (`distribucion.redes.envio`, abajo).

Todo lo de pago nace a cero: con `gasto.tope_mensual_usd: 0` la oficina mira las fuentes pero no gasta ni un céntimo.

Escribe en **dos ediciones**: la **inglesa**, que es la principal (aicapitalwire.com, IA, mercados y geopolítica para inversores), y la **española**, solo para noticias de España y de Europa (aicapitalwire.com/es/: inteligencia artificial, política, economía e internacional, al momento y contado desde la fuente). Y tiene un **Vigía** que mira las fuentes cada hora y, si pasa algo gordo, te manda una pieza de última hora al móvil (abajo).

## Puesta en marcha (una vez)

1. **Clave de Claude**, en el secreto de Actions `ANTHROPIC_API_KEY` del repo `aicapitalwire`. GitHub y Cloudflare no dejan leer el valor de un secreto a nadie, así que no se puede copiar de otro repo: hay que volver a ponerlo. Dos formas:
   - **La misma clave que usas en roiblaze-leads.** Está en el `.env` de ese repo en tu ordenador. Desde esa carpeta, con `gh` iniciado, este comando la copia sin enseñarla:
     `grep '^ANTHROPIC_API_KEY=' .env | cut -d= -f2- | gh secret set ANTHROPIC_API_KEY --repo lucasgilgon/aicapitalwire`
   - **Una clave nueva** (mejor para ver el gasto de cada proyecto por separado): [platform.claude.com](https://platform.claude.com) → Settings → API Keys → Create Key (por ejemplo `aicapitalwire-oficina`). Luego, **desde el navegador**: repo `aicapitalwire` → Settings → Secrets and variables → Actions → New repository secret → nombre `ANTHROPIC_API_KEY`.

   No la pegues nunca en un chat ni en un archivo del repo. En la consola de Anthropic (Limits) puedes poner además un límite de gasto mensual: es el freno que no depende de este código.
2. **Dejar que Actions abra PR.** Settings → Actions → General → Workflow permissions → marca «Allow GitHub Actions to create and approve pull requests». Sin esto la oficina sube la rama y te abre un issue («Artículo listo: …») con el enlace para abrir el PR a mano (un clic). Ese issue cuenta como pendiente en el tablero y en la sala Editorial («Abrir el PR de …») y para el máximo de artículos esperando; en cuanto abres el PR, la oficina cierra el issue sola.
3. **Fusiona la rama de la oficina** en `main`.
4. **El tope del mes.** En `oficina/config.json`, `gasto.tope_mensual_usd`: **20 $** desde el 18-dic-2026 (Lucas: «30 como muchísimo o 20»). Con 2 $ por artículo como mucho da para 10 artículos seguros, y hacia 20 si cuestan alrededor de 1 $; Mantenimiento y los textos para redes salen de la misma bolsa. Al llegar al tope, la oficina deja de escribir hasta el mes siguiente. Para cubrir todos los laborables, 30. Se edita desde el móvil con el lápiz de GitHub (0 = no gastar nada).
5. **Primera tirada en seco.** Actions → «Oficina · Redacción» → Run workflow, con «En seco» marcado. Escribe un artículo completo pero no abre PR: lo verás en el resumen de la ejecución y como artefacto `oficina-salida` (artículo, portada, expediente y el texto que llevaría el PR). **Esta tirada gasta dinero de verdad.**
6. Si te convence, a partir del día siguiente la tirada de las 06:17 UTC abre PR sola. Si no, ajusta fuentes y tickers en `oficina/config.json` o apaga `departamentos.redaccion`.
7. **Avisos al móvil** para la última hora: instala la app de GitHub, inicia sesión y en Settings → Notifications deja activadas las notificaciones push de «Review requested» y «Assigned». Los PR «🔴 Última hora» te los asigna la oficina y te pide revisión: eso es lo que hace sonar el móvil.
8. **X (opcional, de pago aparte).** Sin esto la oficina lee Bluesky (gratis) y no X. Para encenderlo: [developer.x.com](https://developer.x.com) → crea un proyecto y una app, compra saldo de pago por uso y **pon un límite de gasto de 10 $ al mes en la propia consola de X** (es el freno que no depende de este código). Copia el **Bearer Token** de la app y guárdalo, desde el navegador, como secreto de Actions `X_BEARER_TOKEN` del repo `aicapitalwire`. No lo pegues en ningún chat. La oficina lleva además su propia cuenta: nunca pasa de `radar.x.tope_mensual_usd` (10 $) y reparte lo que queda del mes entre los días que faltan.
9. **Publicar en X (opcional).** X no da ya claves OAuth 1.0a a las apps creadas desde el 1-dic-2026, así que se publica con OAuth 2.0 de usuario. En la consola de X ([console.x.com](https://console.x.com)), en la app: *Autenticación de usuario* → permisos **Read and write**, tipo **Aplicación Web, Aplicación Automatizada o Bot** (cliente confidencial), y como Callback URI `http://127.0.0.1:8976/callback`. Genera el **Client ID** y el **Client Secret**. Después, **una vez, en tu ordenador**: `curl -O https://raw.githubusercontent.com/lucasgilgon/aicapitalwire/main/scripts/oficina/x-autorizar.mjs` y `node x-autorizar.mjs` (pide el Client ID y el Secret, abre X, aceptas con la cuenta que va a publicar y guarda el permiso en `~/.aicapitalwire/x-tokens.json`). El permiso incluye `media` (subir las fotos de los hilos de ROIBlaze): si autorizaste antes del 21-dic-2026, repite este paso. Luego crea cuatro secretos de Actions desde el navegador: `X_CLIENT_ID`, `X_CLIENT_SECRET`, `X_REFRESH_TOKEN` (`node x-autorizar.mjs --copiar-token` lo copia al portapapeles sin mostrarlo) y `X_CLAVE_ESTADO` (`node x-autorizar.mjs --copiar-clave` copia una clave aleatoria nueva; no la cambies después). Sin los cuatro, X queda apagado. **Cómo se guarda el permiso:** X cambia el refresh token cada vez que se usa, y el repositorio es público. La oficina guarda el vivo **cifrado (AES-256-GCM, con `X_CLAVE_ESTADO`)** en la memoria del tablero; `X_REFRESH_TOKEN` solo es la semilla de esa cadena. Si el permiso se pierde (X lo anula, cambias la clave o pasan unos seis meses sin usarlo), vuelve a ejecutar `node x-autorizar.mjs --copiar-token` y pega el nuevo valor en `X_REFRESH_TOKEN`: una semilla nueva reinicia la cadena. Publicar cuesta saldo en X, y **un post con enlace cuesta 13 veces más que uno sin enlace** ([precios](https://docs.x.com/x-api/getting-started/pricing): 0,20 $ frente a 0,015 $), así que un hilo con el enlace en el primer post sale por unos 0,23 $. Ponle además un límite mensual en la consola de X. La oficina lleva su propia cuenta de lo que publica y se frena sola: como mucho `distribucion.redes.x.max_hilos_al_dia` (4) hilos al día y `max_usd_al_mes` (20 $) al mes, con un ritmo mensual para los posts con enlace (ver «X diario»); los precios están en la config (`usd_por_post`, `usd_por_post_con_enlace`) por si X los cambia. Un hilo por artículo: el ritmo real lo marcan los artículos que fusionas (unos 16–18 al mes), no el tope. El primer post de cada hilo es el gancho: el dato más llamativo del artículo, sin cebo ni nada que el artículo no sostenga. Conviene marcar la cuenta como automatizada en los ajustes de X.

> **Sin probar contra la API real.** Los pasos que llaman a Claude (Planificación, Investigación, Redacción, Verificación, Mantenimiento y los textos de Distribución) no se han podido ejecutar al construir la oficina, porque la clave no se puede usar en ese entorno. Todo lo demás —Radar, comprobaciones, SEO, portada, build, tablero— está probado. La primera tirada en seco es la prueba de verdad; si algo falla, el error queda en el tablero y en la ejecución de Actions.

## Un día de trabajo

La tirada (`scripts/oficina/tirada.mjs`, todos los días a las 06:17 UTC, sábado y domingo incluidos; `redaccion.dias` dice cuáles escribe). La lanza el reloj de Cloudflare (abajo, «El reloj»), con GitHub de respaldo. Hay dos horas de reserva (09:47 y 14:13 UTC): si la tirada del día ya se hizo no hacen nada; si falló o no llegó a lanzarse, la hacen. Nunca salen dos tiradas el mismo día:

| Departamento | Qué hace | ¿Usa Claude? |
| --- | --- | --- |
| **Radar** | Lee fuentes primarias de los últimos días. En inglés: SEC EDGAR (8-K, 10-Q, 10-K, 6-K, 20-F de los tickers de la config), Federal Register (BIS, USTR, OFAC y órdenes presidenciales que mueven mercados), Reserva Federal, EIA, USTR y nuestros trackers. En español: el **BOE** (leyes, reales decretos-ley y reales decretos de la sección I), **La Moncloa** (Consejo de Ministros), el **INE** (IPC, EPA, PIB, vivienda…), el **Banco de España** (y las decisiones del BCE) y la **Comisión Europea**. De IA, para la inglesa: los blogs de **OpenAI, Google DeepMind y Google** y los **papers más votados** del día en Hugging Face. Y el **radar social** (Bluesky y X, abajo). Quita lo ya visto y lo ordena con la **criba**. | No |
| **Criba** | Puntúa cada candidato por lo que es (una ley orgánica pesa más que un real decreto de subvenciones; una decisión de tipos, más que un discurso; un lanzamiento de modelo, más que un caso de cliente) y por **cuántos medios cuentan lo mismo a la vez**. Planificación ve primero lo mejor puntuado; los posts flojos ni le llegan. | No |
| **Planificación** | Puntúa la mejor candidata en cinco criterios (encaje, novedad, valor, evidencia, seguimiento; de 1 a 5 cada uno) y por debajo de `planificacion.umbral` (13 de 25) responde **«sin historia»**. Decide si es nueva, una **actualización** de una pieza nuestra o un **seguimiento futuro** (se apunta el próximo dato y su fecha, y no se escribe hoy). Tus encargos van marcados como tuyos y pasan por la misma Mesa y la misma Verificación. Elige como mucho una historia **y su edición** (inglesa o española), o ninguna («hoy no hay nada que merezca la pena» es una respuesta válida). **El inglés va primero:** la edición española es solo para noticias de España y de la Unión Europea, y como mucho `ediciones.parte_es` de los artículos del mes (uno de cada cuatro); ante dos historias parecidas, gana la inglesa. La IA, los mercados, Estados Unidos, China y la geopolítica van a la inglesa. No repite lo que ya cubre el archivo ni lo que está esperando tu revisión. **Ritmo:** si el mes va por delante de su parte del tope (lo gastado frente a 20 $ × día/días del mes, más un artículo de margen), ese día no escribe, para que el tope llegue a fin de mes. | Sí (esfuerzo medio) |
| **Mesa de evidencias** | Antes de encargar nada, **abre el documento del emisor** (BOE, SEC, Fed, comunicado del laboratorio…) y busca en él la afirmación central del titular: guarda URL, emisor, fecha, sección y párrafo, el pasaje y la afirmación. Un tracker o un post son **pistas**: la Mesa los confirma con el documento primario (el comunicado de la Fed para un tipo de FRED) o la historia queda **pendiente de evidencia**, con lo que falta, sin gastar en investigar. Tras dos intentos sin documento se deja. | No |
| **Seguimiento** | Antes de planificar, cruza los candidatos con el archivo, los expedientes y las fichas de empresa (`content/infra/entidades.json`): Planificación ve lo que ya contamos y lo que dijimos que vendría; la tarjeta de la historia nombra solo lo nuestro que toca a esa historia (o «historia nueva»). Una actualización añade una nota fechada a la pieza vieja, que conserva su texto y sus fuentes. | No |
| **Investigación** | Descarga el documento primario (gratis), investiga con **3 búsquedas y 2 páginas como mucho** y monta la **ficha**: cada hecho con su URL y la frase exacta que lo respalda. Un hecho cuya URL no se consultó de verdad se tira. Menos de 5 hechos comprobables = no se escribe. | Sí (medio; la ficha, bajo) |
| **Análisis** | Cinco mesas en una llamada barata (Sonnet), con la ficha y nada más: **impacto** (qué empresas cotizadas toca y por qué mecanismo, separando lo documentado de la hipótesis y del dato pendiente), **contabilidad y capex** (cada importe con moneda, periodo, alcance y tipo: ejecutado, compromiso, financiación o anuncio; el código comprueba que la cifra es la del hecho, las monedas, los periodos y el doble conteo, y marca qué es comparable), **cadena de suministro** (operador, fabricante, cliente, energía y financiador, con tipo, fecha, estado y fuente; un «contrato firmado» que los hechos no llaman firmado baja a acuerdo preliminar, y una relación sin hecho no se dibuja), **contraste** (la evidencia en contra, la explicación alternativa, el dato que lo decidirá y cambios concretos al titular, la conclusión y la certeza) y **periodismo visual** (una tabla, barras, mapa de relaciones o cronología con filas que salen de hechos, cada una con su fuente). Si el Radar conoce la versión anterior del documento (en la SEC, el anterior del mismo formulario), **Investigación documental** da el antes y el después de lo que cambió, con fecha, pasaje y referencia de los dos. También propone cambios al **tracker de infraestructura**, que el código comprueba y reabre en su documento. | Sí (Sonnet, medio) |
| **Redacción** | Escribe desde la ficha, sin acceso a la web, con la voz y los bloques de la casa. En inglés: Key Takeaways, bull/bear, tabla de impacto con «Net impact», FAQ, fuentes. En español, con reglas escritas en español: Puntos clave, «Los argumentos de cada lado», tabla de efectos, preguntas frecuentes, fuentes; cifras a la española (1.234, 2,5 %, mil millones), titulares con mayúscula solo al principio y **política sin bando** (cada postura con nombre, cargo y partido; la otra parte con el mismo espacio; sin adjetivos de trinchera fuera de una cita; nunca pedir el voto). | Sí (medio) |
| **Verificación** | Comprobaciones por código: cada cifra contra la ficha (también cifras españolas: «1.200 millones de euros» se comprueba contra «€1.2 billion»), cada enlace contra lo consultado o contra páginas nuestras que existan, bloques obligatorios, frases prohibidas (consejo personal, BUY/SELL, «risk-free», «vota al…», adjetivos de trinchera fuera de cita…), marcadores de gráficos, enlaces vivos. Y un verificador aparte (en español para la edición española) que lee el borrador afirmación por afirmación; un hecho que solo sostiene un post de redes no tiene respaldo. Además **reabre los originales** de lo que sostiene el titular, la entradilla y las conclusiones, y su informe enlaza cada pasaje con cálculos, unidades, fechas, alcance y certeza: un titular cuyo pasaje no está en el original es grave aunque todo compile. Un problema **grave** → una ronda de corrección; si sigue, el artículo va **bloqueado**. | Sí (Sonnet; es el freno) |
| **SEO** | **Dirección corta** (`/pensiones-2027-subida/`, no el titular entero): de 3 a 6 palabras clave que propone Redacción, sin artículos, preposiciones ni cifras sueltas, y si no sirven, las mismas reglas sobre el titular; única entre las dos ediciones y nunca una que ya se usó. Si cambias la dirección de un artículo publicado, apúntalo en `content/redirecciones.json`: la web redirige la vieja para siempre (308), la oficina no la reutiliza y el tablero, la sala Editorial y los issues «Para redes» siguen a la pieza. Etiquetas con la ortografía del archivo, índice con anclas que funcionan, portada tipográfica con la marca (no imágenes generadas), front matter con el aviso de IA. Compila la web con el artículo dentro. | No |
| **Publicación** | **Control de publicación:** solo abre como listo la versión exacta que Verificación aprobó (su huella) y que compila; si SEO u otra cosa cambia el texto después, se vuelve a verificar, y el bloqueo editorial manda sobre el build y sobre todo lo demás. Rama `oficina/<slug>` y PR que empieza por **«En breve»**: por qué publicarlo, qué encontró ACW, interpretaciones e hipótesis, las fuentes del titular con su pasaje, y qué modifica al fusionar (con el diff de la pieza vieja si es actualización). Debajo, la tabla de verificación, lo que sostiene el titular, importes y relaciones, avisos, lagunas y fuentes. Reintentar no duplica: si ya hay PR para esa rama, lo reutiliza. Los de la edición española van a `content/es/` (se publican en `/es/<slug>/`) y llevan la etiqueta `oficina:es`. Vercel hace la vista previa. Te pide revisión y te lo asigna. | No |

Un artículo **bloqueado** también te llega, con `⛔` en el título y `draft: true` en el front matter: aunque lo fusiones por error, no se publica. Si lo arreglas tú, cambia `draft: true` por `draft: false` antes de fusionar.

Si hay 3 PR esperando (`redaccion.max_prs_abiertos`), la oficina no escribe otro.

**Fines de semana.** La tirada sale también sábado y domingo (`redaccion.dias` = 0…6). Con los mercados cerrados, Planificación prefiere IA, geopolítica o una pieza de fondo en inglés antes que un movimiento de mercado; una historia española o europea, solo si es claramente la mejor del día. No sube el gasto: el ritmo del tope de 20 $ reparte los artículos por todo el mes, sea el día que sea. Para volver a solo laborables, `"dias": [1, 2, 3, 4, 5]`.

### Seguir una historia de la evidencia al PR

Cada historia tiene en el tablero (y en la sala Editorial de ROIBlaze) un **estado principal** —pendiente de evidencia, en curso, bloqueada, lista, en seco, seguimiento, descartada o error—, la **siguiente acción** y lo que hizo cada fase (radar, planificación, mesa, seguimiento, investigación, documental, impacto, capex, cadena, redacción, contraste, verificación, visual, SEO, publicación). El expediente del artículo (`oficina/expedientes/<slug>.json`, versión 2) guarda todo eso con la evidencia de la Mesa, la aprobación y su huella, el control de publicación y el análisis.

**Editor de guardia:** arriba del tablero, «Lo que necesita tu decisión»: PR listos y cuántos días llevan, bloqueados con el motivo exacto, textos para redes esperando tu etiqueta, fuentes cambiadas, seguimientos que vencen, fallos recuperables, fuentes que fallan y gasto. **Recuperación:** si una tirada se corta (presupuesto, error, respuesta cortada), guarda un punto en un comentario oculto del tablero y la siguiente **retoma la fase que faltaba** (redacción o SEO) con lo ya pagado, sin repetir lo anterior; como mucho dos intentos en 36 horas. Una respuesta cortada de Planificación se reintenta una vez con la mitad de candidatos y salida estructurada, dentro de lo que queda de su parte.

**Radar:** cada fuente sale con uno de cuatro estados (consultada con novedades, sin novedades, falla, desactivada) y la hora de la última lectura válida, y los candidatos se deduplican por documento, por suceso y por historia previa antes de que los vea ningún modelo.

**Insignia semanal** (`planificacion.insignia_semanal`): una vez por semana, si la evidencia es fuerte (4 o 5) y el mes no ha gastado más del 70 % del tope, Planificación puede marcar la pieza del día como insignia: una investigación reutilizable, mejor sobre quién financia y construye la infraestructura de IA. Lo demás, piezas cortas diarias. Cuesta lo mismo: el tope de 2 $ no cambia.

### El tracker de infraestructura de IA

Una investigación viva sobre quién financia y construye los centros de datos de la IA, en `/ai-infrastructure/` y `/es/infraestructura-ia/`. Cada proyecto dice operador, ubicación, potencia, inversión (con moneda y tipo: anuncio, compromiso, financiación o gasto ejecutado), financiación, estado, fecha de anuncio, entrada en servicio prevista y empresas relacionadas (papel, estado de la relación —contrato firmado, acuerdo preliminar o inferencia nuestra—, fecha y fuente). Tiene filtros por estado, país y empresa, enlace directo al documento de cada dato con su pasaje, e historial de antes y después. Lo que ningún documento dice pone «Desconocido».

**Un solo fichero:** `content/infra/proyectos.json`. Lo leen la página, la ficha `[infra:id]` dentro de los artículos, `/terminal/data/infra.json` y el panel AI INFRASTRUCTURE de ACW Terminal, así que nunca dicen cosas distintas. Las empresas salen del registro `content/infra/entidades.json` (34 para empezar, con ticker y CIK de la SEC; `node scripts/oficina/infra-entidades.mjs` lo regenera sin cambiar ids).

**Cómo entra un dato:** Análisis propone cambios al tracker a partir de hechos de la ficha; el código los descarta si la fuente no es el documento del emisor (un post o un tracker nunca), si la cifra no es la del hecho o si falta el pasaje; luego **reabre cada documento** y solo entra lo que sigue ahí. El cambio viaja en el mismo PR que el artículo, con el antes y el después de cada campo y sus dos fuentes, y el artículo lleva la ficha del proyecto. Un cambio de valor (una fecha que se retrasa) guarda el anterior en el historial con su fuente y el día en que dejó de valer. Si la pieza se bloquea, el tracker no se toca. En la página nunca sale un valor sin fuente ni un proyecto sintético.

**Datos sintéticos, solo en desarrollo:** `ACW_INFRA_SINTETICO=1 npx next dev` lee `content/infra/fixtures/proyectos.sinteticos.json` y lo dice en cada ficha, en un aviso arriba y en Terminal (SYNTHETIC). Un build de producción no los lee nunca. Prueba en móvil: `node test/e2e/infra-movil.mjs http://localhost:3100` con ese servidor en marcha.

**Los primeros 7 proyectos (19-dic-2026):** Stargate I en Abilene, Meta Hyperion (Luisiana), Microsoft Fairwater (Wisconsin), xAI Colossus (Tennessee), xAI MACROHARDRR (Misisipi), AWS Project Rainier en Indiana y Meta El Paso. Entraron con `node scripts/oficina/infra-semilla.mjs scripts/oficina/semillas/infra-2026-12.json`: la lista da cada dato con el documento del emisor y su pasaje, y el script **abre cada documento** (los PDF con `pdftotext`) y solo deja entrar el dato si el pasaje está, si la potencia o el importe son la cifra que da el pasaje, si «más de» coincide y si el año de una fecha está en el pasaje o es la fecha del documento. 73 de 73 pasaron, de 25 documentos. Con `--seco` enseña el resultado sin escribir. Sirve para cualquier lista nueva: los datos de un mismo campo entran por fecha, el más nuevo es el valor y los anteriores su historial.

Cada dato puede llevar lo que lo califica, y viaja con él al historial: `minimo` («más de 50.000 M$»), `nota`/`nota_en` (el alcance, en cada edición: «la primera nave», «total en Wisconsin, con un segundo centro») y `valor_en` (un texto en inglés). Una nota en español nunca sale en la página inglesa. Cuando el valor cambia, la nota vieja no se queda pegada al nuevo. Importes de alcance distinto no se mezclan: los 27.000 M$ de costes de desarrollo de la joint venture de Hyperion van en Financiación, no en el historial de la inversión de Meta (10.000 M$ → más de 50.000 M$).

La página se indexa, sale en el pie, en `/trackers/` y en el sitemap desde que tiene un proyecto comprobado; con el fichero vacío no sale en ninguno de esos sitios.

### Gráficos con datos oficiales

Cuando una historia va de un dato que publica una institución (IPC, paro, PIB, deuda, vivienda, tipos del BCE, Euríbor; de España o de la zona euro), Planificación elige la serie del catálogo (`scripts/oficina/lib/series.mjs`). La oficina la **descarga de la fuente oficial** (INE, Eurostat, BCE), no la escribe el modelo: sus lecturas entran en la ficha como hechos, y Redacción decide si pone el gráfico con el marcador `[grafico]`. En la web sale con el mismo diseño que los trackers: título, línea, último dato, enlace a la fuente, fecha de consulta y una tabla desplegable con los datos. El fichero viaja con el artículo en `content/graficos/<slug>.json` (lo que se descargó ese día, para que texto y gráfico digan lo mismo).

Una serie cuyo último dato es demasiado viejo para presentarlo como actual se rechaza, y si la descarga falla la pieza sale sin gráfico. Para añadir una serie: una entrada más en `SERIES`, con su fuente.

### Pedir un tema concreto

Actions → «Oficina · Redacción» → Run workflow → «Tema concreto»: describe la historia y pega las URL de las fuentes. Si la quieres en español, empieza por «Para la edición en español:». Desmarca «En seco» si quieres el PR directamente.

## Última hora: el Vigía

«Oficina · Vigía» (`scripts/oficina/vigia.mjs`) se despierta cada hora entre `ultima_hora.desde` y `ultima_hora.hasta` (7 a 23, hora de Madrid). Pasa el Radar por el último día y medio, se queda con lo que acaba de salir (las últimas cuatro horas, o de hoy si la fuente solo da el día) y lo pasa por la criba. Mirar es **gratis**.

Si una historia llega a `ultima_hora.umbral` (8 puntos), se la da a Planificación como posible última hora. Ejemplos de lo que llega: una decisión de tipos de la Fed o del BCE; una ley orgánica en el BOE; un real decreto-ley o un Consejo de Ministros que además cuentan EFE o Europa Press; un lanzamiento de modelo de un laboratorio que además está publicando la prensa; varias agencias marcando lo mismo como última hora a la vez. Planificación todavía puede decir que no (es viejo, es un suceso, ya lo tenemos). Si dice que sí, la redacción escribe una **pieza corta** (350–800 palabras en español, 450–900 en inglés, sin preguntas frecuentes, con «los argumentos de cada lado» solo si ya hay posturas enfrentadas) con su investigación, su verificación y su build, y abre un PR **«🔴 Última hora: …»** con la etiqueta `oficina:urgente`, asignado a ti: la app de GitHub te avisa al móvil. **Fusionar = publicar**; si llega tarde o no te convence, ciérralo. En la web sale marcada como última hora (`breaking: true`) y su portada lo dice.

- Como mucho `ultima_hora.max_al_dia` (2) piezas al día, y unas pocas consultas más a Planificación que eso.
- No espera a la cola de `max_prs_abiertos`: la última hora no espera.
- Cuenta dentro del mismo tope del mes, con un poco más de margen de ritmo que la tirada diaria (dos artículos en vez de uno).
- No vuelve a avisar de una historia que ya miró (se acuerda tres días).
- En el tablero verás cuándo miró por última vez y qué era lo más alto.

## El radar social: Bluesky y X

Un **post es una alarma, nunca una fuente**. Dice que algo puede estar pasando; la historia se cuenta desde el documento (el BOE, el comunicado, la página del laboratorio) y desde medios establecidos. La única excepción es lo que dijo alguien: su propio post es el registro de sus palabras, y se cita como suyo, entrecomillado y atribuido.

- **Bluesky** (gratis, sin clave): las cuentas de `radar.bluesky.cuentas`. Para la política española, agencias y fuentes neutras (EFE, Europa Press, La Moncloa, Newtral, Maldita), no medios de una línea editorial marcada; para internacional y economía, Reuters, AP y Bloomberg; para IA, The Verge, TechCrunch y Andrej Karpathy. De cada cuenta, los tres posts más compartidos de la ventana.
- **X** (de pago, aparte de Claude, con su clave `X_BEARER_TOKEN`): las cuentas de `radar.x.cuentas`, de la más importante a la menos: La Moncloa, los líderes de PSOE, PP, Vox y Sumar, y OpenAI, Anthropic y Google DeepMind. Lee solo los posts nuevos desde la última vez (sin reposts ni respuestas), cobra a `usd_por_post` cada uno y se para al llegar a lo que le toca ese día. Si una cuenta no existe, lo apunta y no la vuelve a pedir. Las cuentas se cambian en la config; antes de añadir la de un partido, añade también las de los demás.

## Lo que se lee: Search Console (opcional)

Con Search Console conectado, la oficina mira **una vez al día**, antes de planificar, qué artículos traen clics de Google y en qué búsquedas aparecemos (últimos 28 días). Planificación recibe un resumen corto: lo más leído de las dos ediciones y las búsquedas en las que salimos entre el puesto 5 y el 20, donde una pieza mejor o más reciente puede ganar. Es una señal de demanda, no una orden: una historia más floja no gana por una palabra clave. La última hora no lo mira. El tablero enseña la línea «Lectores (Google)». No gasta nada de Claude.

Para conectarlo (una vez, unos 10 minutos):

1. En [console.cloud.google.com](https://console.cloud.google.com), crea un proyecto (o usa uno tuyo) y activa la **Google Search Console API** (APIs y servicios → Biblioteca).
2. IAM y administración → **Cuentas de servicio** → Crear. No necesita roles. Dentro de la cuenta: Claves → Añadir clave → **JSON**. Se descarga un fichero.
3. En [Search Console](https://search.google.com/search-console) → Configuración → **Usuarios y permisos** → Añadir usuario: el correo de la cuenta de servicio (acaba en `iam.gserviceaccount.com`), permiso **Restringido** (solo lectura).
4. En GitHub → Settings → Secrets and variables → Actions:
   - pestaña **Secrets** → New secret `GSC_SERVICE_ACCOUNT_JSON`, con el contenido entero del fichero JSON;
   - pestaña **Variables** → New variable `GSC_SITE` = `sc-domain:aicapitalwire.com` (la propiedad de dominio, que ya existe en tu Search Console).
5. Ya está: la siguiente tirada lo lee. El informe de los lunes también lo usa.

De paso, en Search Console → Sitemaps, añade `news-sitemap.xml` (los artículos de las últimas 48 horas, para Google News) además de `sitemap.xml`.

## Después de fusionar: Distribución

Al llegar un artículo a `main` («Oficina · Distribución»):

- Fija `pubDate` al momento de la fusión (si el PR esperó dos días, se publica hoy y lo dice).
- Cuando la página responde, avisa a **IndexNow** (Bing y compañía; Google lee el sitemap). La clave está en `public/3cec4450d5cebe086468d5013c260393.txt`.
- Abre un issue **«Para redes»** con todo listo: el post de LinkedIn para copiar, y el hilo de X, el post de Bluesky y el mensaje de Telegram que puede enviar la oficina, con enlaces UTM. (Sin X configurado, el hilo de X también es para copiar a mano.)
- **Sale solo, al fusionar** (`distribucion.redes.envio: "automatico"`, desde el 20-dic-2026): cuando el artículo llega a `main` y la página responde, la oficina publica en cada red que tenga cuenta y secretos (hoy, X) lo que ella misma redactó, una vez por red. El issue «Para redes» queda como registro y para el LinkedIn. **Los textos de redes no pasan por tu revisión uno a uno:** fusionar es tu visto bueno al artículo, no a cada post. Para volver a revisarlos antes, pon `"manual"`: entonces no sale nada hasta que pones la etiqueta **`oficina:enviar`** en el issue, y antes puedes editar los textos dentro de los bloques (se envía lo que diga en ese momento, una vez por red, y la oficina te contesta en el issue con los enlaces; si la etiqueta la pone otra persona, no envía).

## X diario: post viral, hilo de datos y ROIBlaze

Además del hilo de cada artículo, la cuenta de X publica tres cosas más (`scripts/oficina/xdiario.mjs`, workflow «Oficina · X diario», el reloj las lanza a estas horas UTC). Un tipo por ejecución; cada tipo tiene su cupo diario (`distribucion.redes.x.diario.<tipo>.al_dia`) y entre dos posts del mismo tipo pasan al menos `separacion_horas`, así que si llegan a la vez el reloj y el respaldo de GitHub no sale nada duplicado.

| Tipo | Hora UTC | Qué es | Coste |
| --- | --- | --- | --- |
| `viral` | 15:23 | Un post suelto, **sin enlace**, sobre **una sola idea** del último artículo en inglés de los últimos `dias` días que aún no se haya usado: abre con la tensión (una ironía, una contradicción, una consecuencia), no con estadísticas, y cierra con el «y a mí qué». Cada día toca una forma distinta (contraste, ironía, en cristiano, consecuencia, pregunta, una sola cifra). | 0,015 $ |
| `tema` | 13:41 | Un hilo de 3 a 6 posts **que no es de un artículo**: sale de un tracker (FRED, EIA… leídos de la fuente primaria) que se ha movido y no ha tenido hilo en `dias_sin_repetir` días. El primer post, el gancho, va sin enlace; el último lleva el enlace al gráfico del tracker en la web. | unos 0,25 $ (el enlace son 0,20 $) |
| `roiblaze` | 07:17 y 17:41 | Un post de ROIBlaze, tu estudio de diseño web, escrito por Claude **solo con `oficina/roiblaze.md`**. Cada vez toca un ángulo distinto (precio, plazo, garantía, mes 13…) y se le pasan los posts recientes para no repetirlos. Habla ROIBlaze, sin decir el nombre de quien lo lleva ni la ciudad. Lleva el enlace a roiblaze.com en todos (`enlace_cada: 1`); con `2` sería uno de cada dos y con `0`, ninguno. | 0,20 $ con enlace (unos 12 $ al mes con dos al día), 0,015 $ sin él |

**Qué se comprueba antes de publicar** (si no pasa tres intentos, ese día no sale nada y queda un aviso en el tablero: callar es mejor que publicar algo sin comprobar):

- **Pocas cifras**: el post viral admite como mucho 3 y el gancho de un hilo de datos otras 3 (4 en el resto de sus posts). El primer post real salió con seis cifras seguidas y no decía nada; ahora un volcado así se rechaza y Claude tiene que quedarse con la cifra que sostiene la idea.
- Cada cifra del post tiene que estar en la fuente que se le dio a Claude (el artículo, los datos del tracker con sus variaciones ya calculadas, o la hoja de ROIBlaze). Claude no calcula nada.
- Las mismas frases prohibidas del verificador (consejos de compra o venta, promesas…), sin `@`, y como mucho dos etiquetas.
- `viral` y `roiblaze` sin enlace ni dominio suelto (X convierte «roiblaze.com» en enlace y lo cobra como tal).
- `roiblaze` además: tiene que nombrar ROIBlaze, y nunca «gratis», superlativos, posiciones en Google, «más clientes», reseñas o valoraciones, ni un teléfono.

**`oficina/roiblaze.md` es lo único que Claude sabe de ROIBlaze.** Está sacada de roiblaze.com el 20-dic-2026; si cambias un precio o una condición en la web, cámbialo aquí también. Lo que no esté aquí, no se puede decir.

**La oferta de ROIBlaze** (`distribucion.redes.x.diario.roiblaze.oferta` en la config): una oferta de tiempo limitado que anuncian los posts de ROIBlaze. Ahora mismo, la Landing a **400 € de pago único hasta el 10 de enero de 2027** (precio normal, 500 €), sin hablar de cuotas mensuales. Caduca sola al acabar ese día en Madrid; también se apaga con `"activa": false`, y se cambia el precio, la fecha o las condiciones (`texto`) sin tocar código. Mientras dura:

- La oferta se añade al final de la hoja de datos y manda sobre su tabla de precios. Un post que hable de cuotas, mensualidades o de los 79 € de la cuota de la Landing se rechaza, y no salen los ángulos de cuota, mes 13 ni permanencia.
- Cada `hilo_cada_dias` días (7; 0 = una sola vez) el siguiente hueco de ROIBlaze es un **hilo de 4 a 6 posts** con la oferta en el primero (precio y fecha límite, comprobados), las **tres fotos** de proyectos (`oficina/fotos/roiblaze/`: Panda Cars, Shizukesa y Reformas Quiñones, las capturas que ya publica roiblaze.com) en el post donde se nombran, y **el enlace a roiblaze.com** debajo del último (`"enlace": true`; X cobra 0,20 $ por ese post). Sale por unos **0,28 $**: 4 posts de 0,015 $, el del enlace a 0,20 $ y 0,005 $ por foto, que es una estimación porque la lista de precios de X no trae una línea para subir imágenes (`usd_por_imagen`; mira la cifra real en la consola de X).
- **Subir fotos exige el permiso `media`** de X, y un token autorizado antes de añadirlo no lo tiene. Con el token viejo no se rompe nada: ese día sale un post normal con la oferta (sin hilo) y el tablero deja **un aviso al día** diciendo qué hacer. Para activarlo, vuelve a ejecutar `node x-autorizar.mjs` en tu ordenador (el script ya pide `media`), aprueba en X y pon el valor de `node x-autorizar.mjs --copiar-token` en el secreto `X_REFRESH_TOKEN`. `X_CLAVE_ESTADO` no se toca. Si una foto no sube, no sale ni un post del hilo, no se descuenta el cupo de hoy y solo se cobra lo que X ya aceptó.
- La web roiblaze.com sigue diciendo 500 €: mientras dure la oferta, cámbiala también allí, o quien pulse el enlace verá otro precio.

**Solo publican con el envío en «automatico»**, la pausa apagada, `redes.x.activo` y los cuatro secretos de X. Para apagar un tipo, `"activo": false` en su bloque. Comparten con los hilos de los artículos el tope `max_usd_al_mes`: el gasto de X es uno solo. Un hilo de artículo no cuenta contra el cupo de estos, ni al revés.

**Cuánto es en un mes** (precios de X: 0,015 $ un post, 0,20 $ si lleva enlace). Lo normal: la oficina publica unos 17 artículos al mes entre las dos ediciones, y cada uno es un hilo de ≈ 0,25 $ (≈ 4 $); el hilo de datos de cada día, ≈ 7,5 $; el post viral, ≈ 0,5 $; ROIBlaze, 2 al día sin enlace, ≈ 1 $ (con un enlace al día, ≈ 5,5 $ más). Son **unos 13 $ al mes**, dentro de los 20 $ de `max_usd_al_mes`.

**Dos presupuestos, cada uno con su tope de 20 $ al mes:** el de **Claude** (`gasto.tope_mensual_usd`: los artículos y también el texto de estos posts, ≈ 1 $ al mes) y el de **X** (`max_usd_al_mes`: lo que cobra X por publicar; pon el mismo límite en la consola de X). Si los artículos agotan el de Claude antes de fin de mes, esos días no hay post diario y la oficina lo avisa en el tablero, sin fallar. Los 4 hilos al día de `max_hilos_al_dia` son un techo, no lo que se publica: con 4 artículos nuevos cada día serían unos 29 $ solo de hilos y no cabría. El texto de cada post lo escribe Claude con Sonnet y esfuerzo bajo: unos 0,01 $ cada uno, dentro del tope de gasto normal. Ojo: el radar que lee X (`radar.x`, solo con el secreto `X_BEARER_TOKEN`) tiene su propio tope de 10 $ al mes, y X lo cobra en la misma factura: con el radar encendido, X puede llegar a 30 $ en total. Para que no pase de 20 $, baja uno de los dos topes.

**El ritmo del mes** (`redes.x.ritmo`): para que una racha no gaste el mes de golpe, los posts **con enlace** (los caros) solo salen si el gasto del mes cabe en lo que toca hasta hoy: `(max_usd_al_mes − reserva_usd) × día/días del mes + colchon_usd`. Con 20 $, reserva de 1,5 $ y colchón de 0,5 $ son 1,10 $ el día 1, 12,44 $ el 20 de diciembre y 18,50 $ el último día; lo que un día no se gasta sigue disponible. La reserva es para los posts baratos, que **nunca** frena el ritmo (solo el tope del mes). Un hilo de artículo que espera por el ritmo queda registrado en el tablero y no se pierde: pones la etiqueta `oficina:enviar` en su issue «Para redes» y sale, sin ritmo, porque lo mandas tú (el tope del mes sigue valiendo). El hilo de datos, si no cabe, ni se escribe: no se paga a Claude por un texto que no va a salir.

## Mantenimiento (domingos)

- **Datos desfasados:** artículos con un tracker incrustado cuyo dato se ha movido mucho desde que se escribieron (`mantenimiento.umbral_cambio`, 20 % por defecto; para tipos e inflación, el doble del umbral en puntos) y con más de 45 días sin revisar. Propone **una** actualización por semana como PR, al estilo del artículo del petróleo: nota fechada arriba, sección «Update, <fecha>» antes de las FAQ, el texto original intacto. Si los datos nuevos contradicen la tesis, te lo avisa para que decidas si va también al registro de correcciones.
- **Enlaces rotos:** comprueba todos los enlaces externos del archivo y lista en el tablero los que dan 404/410. Se arreglan a mano.
- **Fuentes cambiadas:** reabre los documentos en los que se apoyan las piezas de los últimos 120 días (los pasajes que guardó la Mesa). Si un documento ahora da otras cifras o ya no dice lo mismo, abre un issue **«Revisar …: la fuente ya no dice lo mismo»** (etiqueta `oficina:fuente-cambiada`) con el antes y el después, cada uno con fecha, pasaje y referencia, y te propone corrección o actualización con el tema listo para encargarla. No toca la web. Dos por semana como mucho; los seguimientos que vencen salen en el tablero.

## Dirección y el tablero

El **tablero** es un issue fijado con la etiqueta `oficina-estado`. Lo reescribe cada ejecución: modo de cada departamento (🟢 trabaja solo, 🟠 te necesita/parado, ⚪ apagado, ⏸️ pausa), gasto del mes contra el tope, PR esperando, salud de cada fuente, mantenimiento y los últimos movimientos. Debajo, en un comentario HTML, va la memoria de la oficina (lo gastado y lo ya visto). **No lo edites**: si se rompe ese bloque, la oficina se para en vez de olvidar lo que lleva gastado.

**💳 Sin saldo.** Si la cuenta de Anthropic se queda sin saldo, lo dicen el estado del tablero y la primera línea de «Lo que necesita tu decisión». Se arregla recargando en [platform.claude.com](https://platform.claude.com/settings/billing) (Settings → Billing); el aviso se quita solo con la primera respuesta de Claude.

Los lunes, «Oficina · Dirección» deja en el tablero el **informe semanal**: publicados, descartados, bloqueados, coste y la racha para la autopublicación. Con Search Console conectado (arriba, «Lo que se lee») añade clics e impresiones de los artículos de la oficina, de las dos ediciones, frente al resto.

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
| `radar.*` | Días hacia atrás, fuentes (encender/apagar), tickers vigilados en la SEC, formularios, votos mínimos de un paper (`ia_papers_votos_minimos`). |
| `radar.bluesky.cuentas` | Cuentas de Bluesky, cada una con su edición (`es`, `en` o `ambas`) y su sección. |
| `radar.x.*` | Tope de X al mes (**10 $**), precio por post y por usuario (lo que cobra X; si lo cambia, cámbialo aquí), posts por cuenta y lectura, y las cuentas. |
| `ediciones.es` | Encender o apagar la edición española. |
| `ediciones.parte_es` | El máximo aproximado de artículos en español del mes (0,25 = uno de cada cuatro). La española es solo para noticias de España y de Europa; lo demás va a la inglesa. |
| `ultima_hora.*` | El Vigía: encendido, umbral de puntos, máximo de piezas al día y horario (hora de Madrid). `departamentos.vigia` también lo apaga. |
| `trackers.umbral*` | Cuánto tiene que moverse un tracker para proponer una nota de datos. |
| `mantenimiento.*` | Umbral de dato desfasado y días mínimos desde la última revisión. |
| `autopublicacion.*` | El interruptor y la racha mínima. |
| `distribucion.*` | Campaña UTM, IndexNow y redes. `distribucion.redes.envio`: `"manual"` (envías tú con la etiqueta `oficina:enviar`) o `"automatico"`. |
| `planificacion.umbral` | Puntos mínimos (de 25) para escribir; por debajo, «sin historia». Tus encargos no lo necesitan. |
| `planificacion.insignia_semanal` | Permitir una pieza insignia a la semana. |
| `mesa.agencias_en_ultima_hora` | `false` (lo normal): la última hora también necesita el documento del emisor. `true`: en última hora vale una agencia (Reuters, AP, EFE, Europa Press, AFP) como evidencia. |

La fuente **Defensa** (contratos del Pentágono) está apagada: war.gov bloquea a los bots y la oficina no se disfraza de navegador para saltárselo.

## Las órdenes (GitHub Actions)

| Workflow | Cuándo |
| --- | --- |
| Workflow | Cuándo (UTC) |
| --- | --- |
| Oficina · Redacción | Todos los días 06:17 (los de `redaccion.dias`), con reserva a las 09:47 y 14:13 si esa no llegó a hacerse; o a mano (en seco, tema, forzar). |
| Oficina · Vigía | Cada hora, al minuto 41, de 05 a 22 (el horario fino lo pone la config), o a mano (en seco). |
| Oficina · Distribución | Al llegar artículos a `main` (y, con `envio: "manual"`, al poner tú la etiqueta `oficina:enviar` en un issue «Para redes»). |
| Oficina · X diario | 07:17, 13:41, 15:23 y 17:41 (ROIBlaze, hilo de datos, post viral, ROIBlaze), o a mano eligiendo el tipo. |
| Oficina · Mantenimiento | Domingos 07:23 (respaldo de GitHub a las 07:41), o a mano. |
| Oficina · Dirección | Lunes 08:23, o a mano. |
| Update trackers | De lunes a viernes, 23:30. |
| Oficina · Pruebas | Al cambiar el código de la oficina. Gratis. |

Comparten grupo de concurrencia `oficina`: nunca escriben el tablero a la vez.

### El reloj

GitHub se salta muchas tareas programadas, o las lanza con horas de retraso, cuando va cargado: un sábado de prueba lanzó 2 de las 18 horas del Vigía y ninguna tirada. Por eso las horas de arriba las da un **Worker de Cloudflare**, `acw-reloj` (`reloj/worker.mjs`, la agenda en `AGENDA`), cuyos cron sí son puntuales: a cada hora le pide a GitHub que lance la orden, como si la lanzaras tú a mano pero sin el modo en seco. Las horas de GitHub siguen en los workflows como **respaldo** (la del Vigía, solo cada tres horas). Una orden lanzada por cualquiera de los dos relojes (`programada`) mira antes si ya está hecha: la tirada, si hoy ya salió; el Vigía, si miró hace menos de 40 minutos; Mantenimiento y Dirección, si trabajaron en las últimas 20 horas. Si lo está, no hace nada y no toca el tablero, así que dos relojes nunca gastan dos veces.

El Worker necesita **una clave de GitHub** (una vez al año):

1. GitHub → foto de perfil → **Settings** → **Developer settings** → **Personal access tokens** → **Fine-grained tokens** → **Generate new token**.
2. Nombre `acw-reloj`; caducidad, la más larga que deje. **Repository access** → *Only select repositories* → `aicapitalwire`. **Permissions** → **Actions: Read and write** (nada más). Genera y copia la clave.
3. Cloudflare → **Workers y Pages** → `acw-reloj` → **Ajustes** → **Variables y secretos** → **Añadir** → tipo **Secreto**, nombre `GH_TOKEN`, pega la clave → **Desplegar**. No la pegues en ningún otro sitio.
4. Abre `https://acw-reloj.lucasgilgon.workers.dev/comprobar`: debe decir «La clave funciona», «Puede lanzar órdenes» (lo prueba pidiendo una orden en una rama que no existe, así que no lanza nada) y si caduca. La página principal (`/`) dice si la clave está puesta y las próximas órdenes; nunca enseña la clave.

Las órdenes que lanza el reloj aparecen en Actions como lanzadas a mano por ti («workflow_dispatch»). Si una no sale, el registro del Worker (Cloudflare → `acw-reloj` → Registros) dice por qué: «falta GH_TOKEN», «GitHub 401» (clave caducada: haz otra) o «GitHub 422» (un workflow cambió sus opciones; lo vigila `test/oficina/reloj.test.mjs`). Para cambiar la agenda, edita `AGENDA` y despliega desde `reloj/` con `npx wrangler deploy` (si cambian los minutos, también `wrangler.jsonc`).

**Minutos de Actions:** el repo es privado, así que los minutos cuentan. El Vigía son 18 ejecuciones al día de un minuto o dos (instalar y mirar), unos **800–1.000 minutos al mes**; sus respaldos de GitHub, que casi siempre no hacen nada, un minuto cada uno; la tirada diaria (unos 10 minutos), sus reservas y los demás, unos 400 más. El plan gratuito de GitHub trae 2.000 al mes para repos privados. Si se queda corto, quita horas al Vigía en `AGENDA` (por ejemplo, de dos en dos) o reduce `ultima_hora.desde`/`hasta`.

## Coste

**Un artículo cuesta 2 $ como mucho** (`gasto.tope_por_articulo_usd`). El tope se reparte entre los pasos (`REPARTO` en `scripts/oficina/lib/gasto.mjs`), y ningún paso puede gastar más que su parte:

| Paso | Parte de 2 $ | Cómo se frena |
| --- | --- | --- |
| Planificación | 0,16 $ | Su `max_tokens` sale de lo que queda de su parte después de pagar la entrada. Lee como mucho 40 candidatos, cada uno recortado, y los 100 artículos más recientes del archivo. |
| Investigación | 0,52 $ | 3 búsquedas y 2 páginas como mucho, cada página recortada a 5.000 tokens, documentos primarios recortados. Si una búsqueda larga se come su parte, no se sigue. |
| Ficha | 0,19 $ | Como Planificación; no vuelve a recibir los documentos, y se queda en 18 hechos como mucho con citas cortas. |
| Redacción | 0,36 $ | Como Planificación. De modelo de estilo recibe solo el principio de un artículo del archivo, y la ficha sin sangrías: así casi toda su parte es para pensar y escribir. |
| Verificación (×2 si hay corrección) | 0,20 $ cada una | Como Planificación; apunta solo lo que falla, no cada frase que está bien. |
| Análisis | 0,12 $ | Sonnet, esfuerzo medio, solo con la ficha. Si no cabe o falla, el artículo sigue sin análisis. |
| Corrección | 0,18 $ | Esfuerzo bajo: arregla una lista, no reescribe. Solo si el tope aún paga la corrección **y** la segunda verificación; si no, el artículo llega bloqueado con la lista de problemas. |
| Textos para redes | 0,06 $ | Con el principio del artículo, no entero. |

Suman 1,99 $ (con las dos verificaciones). Los reintentos y las verificaciones repetidas cuentan dentro del mismo tope: un reintento solo gasta lo que le queda a su paso. Lo único que no se puede acotar al céntimo antes de llamar es la investigación, porque las páginas se releen en cada búsqueda: por eso va con esos límites y con el freno entre tandas. Tampoco empieza un artículo si al mes no le queda para uno entero.

Una llamada que se corta a medias se apunta como estimación (su parte entera), porque puede que Anthropic la cobre. Una que la API **rechaza** sin empezar (error 4xx: sin saldo, demasiadas peticiones, clave caducada) no se apunta: no ha costado nada.

Lo normal debería quedar bastante por debajo, hacia 1 $ por artículo. Datos reales de las pruebas en seco del 18-dic-2026: una nota de datos completa, 0,51 $; una noticia que se cortó en la ficha, 0,84 $ hasta ahí; otra que se cortó en Redacción, 1,03 $ hasta ahí (planificar 0,10 $, investigar y hacer la ficha 0,63 $). Después de esas dos se rehízo el reparto de arriba, y la cuarta prueba escribió la noticia entera de la subida de la Fed (comunicado, rueda de prensa, «dots» y reacción del mercado) por 1,30 $; quedó bloqueada por dos frases sin respaldo que una segunda ronda de corrección habría arreglado. Una tirada que decide no escribir cuesta céntimos. Un mes con artículo cada laborable costaría 45 $ como mucho; con el tope en 20 $, la oficina para al llegar y no escribe más hasta el mes siguiente. La cifra que vale es la de la consola de Anthropic; el tablero lleva la estimación de la oficina, que cobra cada respuesta al precio del modelo más caro entre el pedido y el que respondió.

Con 20 $ al mes salen **unos 16–18 artículos al mes entre las dos ediciones**, piezas de última hora incluidas (que son más cortas y suelen costar menos). Medido el 19-dic-2026 con el modelo por paso (abajo): la noticia de la subida de las pensiones (RDL 46/2026), con 23 hechos, gráfico del IPC, una ronda de corrección y cero problemas graves al final, costó **1,07 $**; la prueba anterior con todo en Opus, 1,74 $. X va aparte y se paga en la cuenta de desarrollador de X, no en la consola de Claude: leer el radar (`radar.x.tope_mensual_usd`, 10 $) y publicar hilos (`distribucion.redes.x.max_usd_al_mes`, 10 $; unos 0,23 $ por hilo).

**Modelo por paso** (`modelos` en `oficina/config.json`, desde el 19-dic-2026, con tu visto bueno): Planificación, Verificación, Corrección, textos para redes y Mantenimiento van con `claude-sonnet-5-5`, que cuesta la mitad por token (2 $ y 10 $ por millón, frente a 4 $ y 20 $). Investigación, la ficha y Redacción siguen con `modelo` (Opus), porque de ellas sale lo que se publica. Para volver a todo Opus, borra las líneas de `modelos`. El expediente de cada artículo apunta qué modelo usó cada paso.

**Fallback del servidor activado:** si un clasificador de seguridad rechaza una petición, Anthropic la repite con el modelo de respaldo recomendado dentro de la misma llamada (`fallbacks: "default"`). Si toda la cadena se niega, la tirada se para y lo dice.

## Repositorio público: qué la protege

El código se puede leer, pero solo tú y el bot podéis cambiar nada. Lo que lo garantiza, y lo que vigila `test/oficina/seguridad.test.mjs`:

- Ningún workflow se dispara con código ajeno y las claves a la vez: nada de `pull_request_target`, `workflow_run` ni comentarios. Las pruebas de un PR corren sin secretos y con permiso de solo lectura.
- Todos los workflows declaran sus permisos, y los que no suben nada no dejan el token guardado en la copia (`persist-credentials: false`).
- Ningún texto que pueda escribir un desconocido (títulos, cuerpos de issues o PR, nombres de rama) entra en un comando.
- La oficina solo hace caso a lo que lleva sus etiquetas (que solo tú y el bot podéis poner) y a sus propios comentarios: un comentario de otro con la marca del punto de recuperación no cuenta.
- El envío a redes solo sale de lo que tú fusionas o etiquetas, nunca de un issue o comentario ajeno: con `envio: "automatico"` sale al llegar el artículo a `main`; con `"manual"` exige además la etiqueta `oficina:enviar` puesta por ti.
- La página del reloj es pública, así que pregunta a GitHub como mucho una vez cada diez minutos: muchas visitas no gastan la clave.
- Los fallos de seguridad se avisan en privado (`.github/SECURITY.md`), y el texto y las imágenes tienen todos los derechos reservados (`LICENSE`).

## Lo que no hace, a propósito

- No publica artículos (salvo notas de datos con el interruptor y la racha).
- No publica en redes sin que hayas fusionado el artículo. Con `envio: "automatico"` (lo actual) sale al fusionar, con los textos que la oficina redactó; con `"manual"` solo cuando pones la etiqueta `oficina:enviar`, después de que puedas retocarlos.
- No inventa autores: los artículos los firma quien los aprueba; las notas automáticas, el Data Desk.
- No genera imágenes: portadas tipográficas, con el crédito «Graphic: AI Capital Wire».
- No se salta bloqueos de bots ni usa fuentes que no sean primarias para originar una historia. RTVE y la web de Europa Press bloquean a los bots: no se las salta (Europa Press y EFE entran por sus cuentas oficiales de Bluesky).
- No lee X sin la API oficial y tu clave: nada de scraping.
- No toma partido: no pide el voto ni usa adjetivos de trinchera, y da a cada parte su sitio.
- No toca el texto publicado salvo para añadir actualizaciones fechadas que tú fusionas. Una fuente que cambia se te propone como issue, no se corrige sola.
- No da por hecho lo que no está documentado: lo que el análisis no puede respaldar va como hipótesis o como dato pendiente, y en la web lo que no se sabe pone «desconocido».

## Pruebas y comandos

```bash
npm test
```

```bash
npm run oficina:radar
```

`npm run oficina -- --seco` hace una tirada en seco en local (necesita `ANTHROPIC_API_KEY` en el entorno y tope mensual mayor que 0; sin `GITHUB_TOKEN` guarda la memoria en `oficina/.estado-local.json`).

## Mapa del código

- `scripts/oficina/tirada.mjs` — la tirada diaria (y la de última hora, que la llama el Vigía).
- `scripts/oficina/vigia.mjs` — el Vigía de última hora.
- `reloj/worker.mjs` — el reloj (Worker de Cloudflare `acw-reloj`) y su agenda; `scripts/oficina/lib/reloj.mjs`, lo que mira cada orden programada para no repetir trabajo.
- `scripts/oficina/{radar,planificacion,investigacion,redaccion,verificacion,seo,publicacion}.mjs` — los departamentos de la tirada.
- `scripts/oficina/{mantenimiento,distribucion,direccion}.mjs` — los semanales y el de después de publicar.
- `scripts/oficina/xdiario.mjs` y `lib/xcupo.mjs` — los posts diarios de X (viral, hilo de datos, ROIBlaze) y su cupo por día y por mes; `oficina/roiblaze.md`, la hoja de datos de ROIBlaze.
- `scripts/oficina/lib/` — config, memoria (`estado`), gasto, cliente de Claude (`llm`), GitHub, fuentes, radar social (`social`), criba, cifras (en inglés y en español), verificación, formato de la casa (con sus reglas en español).
- `scripts/oficina/lib/lectores.mjs` — Search Console: el resumen de lo que se lee para Planificación y el tablero.
- `scripts/oficina/mesa.mjs` y `lib/evidencia.mjs` — la Mesa de evidencias, el pasaje en el documento, la huella de la versión aprobada y el control de publicación.
- `scripts/oficina/analisis.mjs`, `lib/importes.mjs`, `lib/documental.mjs` — impacto, capex, cadena, contraste y visual; importes por código; antes y después de un documento.
- `lib/historias.mjs` (historias, fases y Editor de guardia), `lib/punto.mjs` (punto de recuperación), `lib/seguimiento.mjs` (antecedentes, seguimientos, fuentes cambiadas), `lib/dedupe.mjs` (deduplicado y estados de fuente), `lib/entidades.mjs` (registro de empresas), `lib/diff.mjs`.
- `src/lib/visuales.ts` y `embedVisuales` en `src/lib/embeds.ts` — el visual del análisis en la web (`[visual:slug]`, `content/visuales/<slug>.json`).
- `scripts/oficina/lib/infra.mjs` — el tracker de infraestructura: contrato del fichero, reglas, propuestas, reapertura del documento, historial y la ficha en el artículo. En la web: `src/lib/infra.ts`, `src/components/infra/`, `src/lib/embed-infra.ts`, y `infra.json` en `src/app/terminal/data/[file]/route.ts` y `public/terminal/js/app.js`.
- `scripts/oficina/infra-semilla.mjs` — mete proyectos en el tracker desde una lista de documentos (`scripts/oficina/semillas/`), abriendo cada uno y comprobando pasaje, cifra, «más de» y fecha.
- `scripts/oficina/lib/series.mjs` — el catálogo de series oficiales y su descarga; `src/lib/graficos.ts` y `embedGraficos` en `src/lib/embeds.ts` las dibujan.
- `oficina/config.json` — los interruptores. `oficina/expedientes/` — el expediente de cada artículo (plan, ficha, verificación), que llega con su PR.
- Web: `src/lib/articles.ts` (campos `aiAssisted`, `automated`, `imageCredit`, `breaking`; artículos en inglés en `content/articles/`, en español en `content/es/`), `src/app/(en)/[slug]/page.tsx` (aviso, firma Data Desk), `src/app/(en)/editorial-policy/page.tsx` (sección «Use of AI»), `src/app/(es)/` (la edición española: portada, secciones, artículo, archivo, RSS y política editorial), `src/lib/es.ts` (secciones y textos de la edición). La edición española no se indexa en buscadores hasta que tiene 3 artículos.
