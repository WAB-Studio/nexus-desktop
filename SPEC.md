# Nexus Desktop — requisitos

Dec 9, 2026 · @ActuallyPanda56

## Qué es y decisiones clave

Nexus Desktop es una sola app de escritorio que reúne HomeFund, Nodex, TimeLog, WordBook, Meeting Transcriber y studyAid, y reemplaza a ActivityWatch, al uploader de TimeLog y a Meeting Transcriber. Se planea completa desde el inicio, sin versiones parciales, y Claude escribe todo el código; Wilson solo la usa y la prueba al final.

| Tema | Decisión |
| --- | --- |
| Stack | Tauri 2: núcleo en Rust, interfaz en React + TypeScript |
| Sistemas | Solo Windows ahora; lo nativo detrás de interfaces por sistema para sumar Mac y Linux después |
| Repo | `WAB-Studio/nexus-desktop`, público, aparte de Shelf |
| Entrada | Lenguaje natural en la barra, o voz manteniendo Ctrl+Espacio |
| Confirmación | Tarjeta con lo que se va a guardar; Enter guarda, Esc cancela; se corrige escribiendo o con Tab |
| IA | Claude Agent SDK con la sesión de Claude Code del PC (suscripción), como studyAid; modelo elegido por eval |
| Conexión con las apps | Sus servidores MCP, un módulo de código por app |
| Módulos | HomeFund, Nodex, TimeLog, WordBook, Reuniones, studyAid; todos incluidos. HomeFund, Nodex, TimeLog y WordBook arrancan encendidos; Reuniones y studyAid, apagados hasta activarlos en Configuración |
| Ventana | Barra rápida (clic en el ícono o Ctrl+Alt+Espacio) + ventana completa con barra lateral por módulo |
| Pantallas de cada app | Sus webs embebidas con la sesión iniciada; lo nativo es la barra, tarjetas, avisos, Bandeja, Historial, Cola y Configuración |
| Sesión | Un solo inicio de sesión (proyecto Supabase compartido) |
| Estilo | Windows 11 (Fluent, Mica) con todos los colores, radios y sombras en tokens editables; acento de Windows o propio |
| Idiomas | Español e inglés; tema claro u oscuro según Windows |
| Voz a texto | whisper.cpp integrado, modelo configurable; Deepgram solo en reuniones |
| Iridian | Fuera: no hay Workflow Tracker ni propuestas de horas |
| Migración | Reemplazo directo: al instalar se apagan ActivityWatch, el uploader y Meeting Transcriber; las reuniones viejas no se importan |

## Requisitos funcionales

Cada requisito lleva un código (RF-xx) para que el código, las pruebas y los informes de Claude Desktop lo citen.

### Barra rápida y ventana

- **RF-01** Ctrl+Alt+Espacio (configurable) o un clic en el ícono de la bandeja abre la barra flotante sobre cualquier ventana; Esc la cierra.
- **RF-02** Lo que se escribe en lenguaje natural lo interpreta Claude, que elige el módulo y la acción, y muestra una tarjeta con los campos.
- **RF-03** Enter guarda la tarjeta y Esc la cancela. Para corregir, se escribe («no, con la AMEX») y la tarjeta se actualiza, o se salta entre campos con Tab y se elige de una lista.
- **RF-04** Si Claude no sabe qué módulo es, la tarjeta ofrece las 2 o 3 opciones más probables.
- **RF-05** Las preguntas («¿cuánto llevo en Rappi?», «¿qué anoté de los paneles?») se responden en la barra, solo leyendo.
- **RF-06** Dictado: con la barra abierta, mantener Ctrl+Espacio graba; al soltar, Whisper lo pasa a texto y sigue el flujo de RF-02.
- **RF-07** La ventana completa tiene una barra lateral con un ícono por módulo encendido. Abajo van Bandeja, Historial, Cola y Configuración.
- **RF-08** La vista de cada módulo muestra su web embebida (HomeFund, Nodex, TimeLog, WordBook) o la app local (studyAid), con la sesión ya iniciada.
- **RF-09** Historial: todo lo que se guardó desde Nexus, con su estado, para siempre.

### HomeFund

- **RF-10** Registrar gastos e ingresos, con productos (splits), «para quién» y etiquetas.
- **RF-11** Transferencias entre cuentas y pagos de tarjetas y créditos, siguiendo el modelo del dinero de HomeFund: nunca como gasto ni como ingreso.
- **RF-12** Bandeja completa: aceptar, editar o rechazar entregas, y guardar destinatarios nuevos.
- **RF-13** Marcar como hecho un pago programado, crear recordatorios y ver cómo va cada presupuesto.
- **RF-14** Lector de Gmail: el mismo que hoy está en el uploader (búsquedas de comprobantes, incluido Bold), y manda lo que encuentra a la Bandeja.
- **RF-15** Las entregas nuevas de la Bandeja llegan en tiempo real por Supabase Realtime.

### Nodex

- **RF-16** Crear una nota nueva en la carpeta que proponga Claude.
- **RF-17** Agregar una línea al diario de hoy.
- **RF-18** Agregar o cambiar algo en una nota que ya existe.
- **RF-19** Buscar y responder con las notas.

### TimeLog

- **RF-20** Rastreador propio en Rust: registra la app y la ventana al frente y el tiempo ausente (AFK), cada pocos segundos.
- **RF-21** La página web se saca leyendo la barra de direcciones con UI Automation (Chrome, Edge, Firefox) y, si no se puede leer, del historial del navegador, como hace hoy `timelog-sync`. Sin extensión.
- **RF-22** Las mismas reglas de privacidad de hoy: las ventanas de incógnito no cuentan, hay una lista de exclusión (bancos y gestores de contraseñas) y nunca se envían un evento suelto, el query de una URL ni un mensaje de Claude Code.
- **RF-23** Sube el resumen diario (app-día, sitio-día, página-día, ventana-día) a TimeLog con el mismo contrato que el uploader actual.
- **RF-24** Responde preguntas sobre tu tiempo y muestra en la bandeja el estado del registro y la hora de la última subida.

### WordBook

- **RF-25** Buscar una palabra y guardarla con definición, traducción y ejemplo.
- **RF-26** Guardar la palabra seleccionada en cualquier app con un atajo, junto con la frase donde apareció.

### Reuniones

- **RF-27** Detecta Meet, Teams, Zoom, Slack y Discord y pregunta «¿Grabo esta reunión?». Nunca graba sin un clic.
- **RF-28** Graba dos canales (el audio de la app de la reunión y el micrófono) a disco por bloques. Si el PC se apaga, al reabrir ofrece conservar o descartar.
- **RF-29** Varias reuniones a la vez: el audio de cada app por separado (captura por proceso) y el micrófono en todas. Al terminar, Claude decide en cuál hablaste de verdad y marca las dudosas para revisar, sobre todo en las decisiones.
- **RF-30** Transcripción en vivo con Deepgram streaming, solo para ver. La transcripción definitiva es la del archivo completo.
- **RF-31** Discord: el servidor se adivina por el título de la ventana, queda marcado como suposición y se corrige al terminar.
- **RF-32** Al terminar, crea una nota en Nodex con un resumen corto, las decisiones (con quién las dijo), las tareas (quién, qué, cuándo) y cómo abrir la transcripción. La transcripción completa queda solo en el PC.
- **RF-33** Etiquetas anidadas (#tags), como hoy, y un MCP de solo lectura de las reuniones.

### studyAid

- **RF-34** studyAid va embebido en la ventana. Nexus lo arranca cuando se abre su vista, y no tiene acciones en la barra.
- **RF-35** Nexus ofrece voz a texto local a la página embebida. studyAid detecta que corre dentro de Nexus y lo usa en vez del de Google; en el navegador sigue igual (cambio pequeño en el repo de studyAid).

### Avisos, cola y fallas

- **RF-36** Avisos de escritorio para la Bandeja (con Aceptar, Editar y Rechazar), presupuestos que pasan su umbral, pagos programados que vencen y reuniones detectadas.
- **RF-37** Mientras se graba una reunión, los avisos se guardan y salen juntos al terminar.
- **RF-38** Sin internet o sin sesión de Claude, lo escrito o dictado se guarda tal cual en la cola. Al volver, Claude lo interpreta y muestra la tarjeta; nada se guarda sin Enter.
- **RF-39** Si un módulo no responde, aparece un aviso ligero de una línea y lo pendiente va a la cola, que se reintenta sola.

### Configuración

- **RF-40** Activar y desactivar módulos, cambiar el atajo, el idioma, el acento, el modelo de Claude y el modelo de Whisper, y arrancar con Windows (encendido por defecto, en la bandeja).
- **RF-41** Reglas por módulo en archivos de texto editables, que Nexus le pasa a Claude. Vienen con las de hoy: qué no se anota en Nodex, transferencias nunca como gasto y descripción sin medio de pago.
- **RF-42** Ver cuánto ocupa la base, exportar y borrar a mano por rango de fechas.
- **RF-43** Abrir el archivo de logs y encender el MCP de prueba (ver Plan de pruebas).

## Requisitos no funcionales

Las metas de rendimiento se miden en las pruebas automáticas; si una no se cumple, la versión no sale.

| Código | Tema | Requisito |
| --- | --- | --- |
| RNF-01 | Rendimiento | La barra aparece en menos de 100 ms desde el atajo, con Nexus ya corriendo |
| RNF-02 | Rendimiento | Menos de 100 MB de RAM en reposo, con todos los módulos encendidos y la ventana cerrada. Whisper y studyAid se cargan solo al usarlos y se liberan después |
| RNF-03 | Rendimiento | Arranca con Windows en menos de 2 s hasta el ícono en la bandeja |
| RNF-04 | Rendimiento | Interpretar una frase con Claude tarda unos 2–5 s (Agent SDK); mientras tanto la tarjeta muestra que está pensando |
| RNF-05 | Seguridad | Llaves y tokens en el almacén de credenciales de Windows (crate `keyring`, que en Mac y Linux usa Keychain y Secret Service). Nunca en archivos de texto |
| RNF-06 | Seguridad | Base local SQLite cifrada (SQLCipher), con la llave en el almacén de credenciales |
| RNF-07 | Seguridad | El MCP de prueba viene en la app real pero apagado: solo escucha en 127.0.0.1, pide una llave nueva cada vez que se enciende, se apaga solo a los 60 minutos y muestra un indicador visible mientras está encendido |
| RNF-08 | Seguridad | Capacidades de Tauri 2 mínimas: cada vista web embebida solo ve los comandos que necesita, y las webs de terceros ninguno |
| RNF-09 | Privacidad | Las reglas de TimeLog (RF-22) y las reglas de Nodex (RF-41) se cumplen antes de que algo salga del PC |
| RNF-10 | Datos | Historial, cola y transcripciones se guardan para siempre; el borrado y la exportación son manuales (RF-42) |
| RNF-11 | Logs | Archivo local rotativo, sin montos, notas, transcripciones ni llaves |
| RNF-12 | Idiomas | Toda la interfaz en español e inglés desde el inicio (archivos de traducción); ningún texto escrito directo en un componente |
| RNF-13 | Tema | Claro u oscuro según Windows. Todos los colores, radios, sombras, espaciados y tipografía son tokens en `theme/tokens.css`; los componentes no llevan valores escritos a mano |
| RNF-14 | Actualizaciones | Automáticas desde GitHub Releases, firmadas con la llave del actualizador de Tauri; Nexus avisa y se actualiza con un clic |
| RNF-15 | Plataformas | Solo Windows 10/11 x64 en esta versión. Todo lo nativo (ventana activa, barra de direcciones, audio por proceso, Mica, credenciales) va detrás de una interfaz por sistema |
| RNF-16 | Accesibilidad | Todo se puede hacer con teclado; foco visible; contraste AA en los dos temas |
| RNF-17 | Calidad de código | Archivos de menos de ~400 líneas, una responsabilidad por módulo, sin dependencias que no se usen; el código muerto se borra |
| RNF-18 | Costo | Sin servidores propios. Claude va con la suscripción; Deepgram cuesta ~$0,52 por hora de reunión grabada y ~$0,82 en vivo con diarización |

**Límites de Supabase Realtime (plan gratis):** 200 conexiones al mismo tiempo, 2 millones de mensajes al mes y 100 mensajes por segundo. Si se pasa, el plan gratis avisa y da un periodo de gracia; no cobra. Nexus usa 1 conexión y unos pocos mensajes por cada entrega de la Bandeja, así que queda muy por debajo. Fuentes: [Realtime limits](https://supabase.com/docs/guides/realtime/limits), [Pricing](https://supabase.com/pricing.md), [Realtime messages](https://supabase.com/docs/guides/platform/manage-your-usage/realtime-messages).

## Arquitectura y patrones

Mezcla pragmática de hexagonal, DDD y clean, no hexagonal purista: el dominio y los casos de uso en Rust no dependen de Windows, de las apps ni de Claude. Hay interfaces (*traits*) solo donde hace falta cambiar la implementación (sistema operativo, apps, Claude, voz, almacenamiento); el resto se escribe directo, sin una capa por cada cosa. Si una librería madura resuelve algo, se usa en vez de escribirlo. Así se suma Mac o Linux, o una app nueva, sin reescribir el núcleo.

> [Diagrama embebido en el documento original: capas de Nexus Desktop · interfaz, núcleo y 4 grupos de adaptadores]

Para sumar Mac o Linux se cambia solo la caja Windows; para una app nueva, se agrega un módulo y su adaptador MCP.

### Capas

1. **Interfaz (React + TypeScript):** la barra, las tarjetas, la ventana, la Bandeja, el Historial, la Cola y la Configuración. Solo muestra y envía comandos; no tiene lógica de negocio.
2. **Núcleo (Rust):** el bus de comandos, el registro de módulos, la cola, el historial, los avisos y el planificador. Aquí vive cada caso de uso.
3. **Interfaces (traits de Rust), solo donde cambia la implementación:** `ModuleConnector` (cada app), `Interpreter` (Claude), `SpeechToText`, `Store`, `SecretStore`, `ForegroundWatcher`, `AddressBarReader`, `AudioCapture`, `Notifier`, `Clock`.
4. **Adaptadores:** MCP por app (`rmcp`), Supabase Realtime, Agent SDK (proceso de Node al lado), whisper.cpp (`whisper-rs`), Deepgram, SQLCipher, `keyring`, Win32 y UI Automation, WASAPI con captura por proceso, y los toasts de Windows.

### Patrones

| Patrón | Dónde | Para qué |
| --- | --- | --- |
| Traits donde cambia la implementación | Sistema, apps, Claude, voz, almacenamiento | Cambiar el sistema, una app o un proveedor sin tocar la lógica, sin capas de más |
| Comando + tarjeta | Barra | Claude devuelve un comando tipado (por ejemplo `homefund.expense`) que se valida con su esquema antes de mostrar la tarjeta. Nada llega a una app sin pasar por un esquema y por Enter |
| Registro de módulos | Núcleo | Cada módulo declara sus acciones, sus esquemas, sus reglas y su vista; encender o apagar uno es un interruptor |
| Bandeja de salida (outbox) | Cola | Cada comando confirmado se guarda primero en SQLite y luego se envía, con reintentos e idempotencia (un id por comando), para que nada se duplique |
| Bus de eventos | Núcleo → interfaz | Bandeja, reuniones y estado de módulos llegan a la interfaz como eventos de Tauri |
| Máquina de estados | Reuniones | detectada → preguntando → grabando → procesando → lista, sin estados imposibles |
| Tokens de diseño | Interfaz | Un solo archivo de variables CSS para el tema |

### Repo

```
nexus-desktop/
  src-tauri/            núcleo en Rust
    core/               casos de uso, cola, historial, avisos (sin dependencias de sistema)
    ports/              traits
    adapters/           windows/, mcp/, supabase/, claude/, whisper/, deepgram/, store/
    modules/            homefund/, nodex/, timelog/, wordbook/, meetings/, studyaid/
    testing/            MCP de prueba y servidores falsos
  sidecar/claude/       proceso de Node con el Agent SDK
  ui/                   React: bar/, window/, cards/, theme/tokens.css, i18n/
  rules/                reglas por módulo (texto que se le pasa a Claude)
  eval/                 frases de prueba y resultados por modelo
  docs/                 DESIGN.md, decisions.md
  SPEC.md               este documento
```

## Plan de pruebas

Hay dos tipos de prueba con fines distintos: pocos tests de código que cuidan los flujos fundamentales en cada cambio, y una prueba extensa con Claude manejando la app real a través del MCP de prueba antes de cada versión.

### 1. Tests de código (mínimos)

Corren en GitHub Actions en Windows con cada cambio. Solo cubren lo que, si se rompe, rompe la app entera:

1. Frase → comando tipado → validación de esquema → tarjeta (con un intérprete falso, sin Claude).
2. Enter → outbox → envío al módulo → historial; un reintento no duplica (idempotencia).
3. Sin conexión → cola → al volver se interpreta y espera Enter.
4. TimeLog: eventos → resumen diario, con incógnito y lista de exclusión fuera (se portan los casos de `timelog-sync`).
5. Reuniones: grabación por bloques → corte → recuperar.
6. Rendimiento: tiempo hasta mostrar la barra (< 100 ms) y RAM en reposo (< 100 MB).

Herramientas: `cargo test` para el núcleo y Vitest para la interfaz. No hay tests de cada componente ni de cada función.

### 2. Prueba con Claude y el MCP de prueba (extensa)

- El MCP de prueba viene dentro de la app y se enciende en Configuración, con las protecciones de RNF-07.
- Herramientas que expone: `screenshot`, `ui_tree` (el árbol de la interfaz con roles y textos), `click`, `type`, `press`, `hotkey`, `read_state` (cola, historial, módulos, avisos), `read_logs`, `set_scenario` y `reset`.
- **Servidores falsos:** en modo prueba, HomeFund, Nodex, TimeLog, WordBook y Deepgram apuntan a versiones falsas que responden igual que las reales. El intérprete es Claude real, porque lo que más se prueba es que entienda bien las frases; el intérprete falso queda solo para los tests de código y el escenario sin sesión de Claude. `set_scenario` las pone en un estado (Bandeja con 3 entregas, HomeFund caído, sin internet, sin sesión de Claude, dos reuniones a la vez). Nunca se tocan tus datos.
- Claude Desktop recorre todos los RF y RNF, prueba los dos temas y los dos idiomas, mide tiempos y entrega un informe con cada falla citando su código.

### 3. Eval del modelo de Claude

- Unas 150 frases en `eval/`, de todos los módulos: reales (sacadas de tus movimientos, notas y palabras, anonimizadas) e inventadas (ambiguas, con errores, mezcladas).
- Cada frase tiene su comando esperado. Se corre con Haiku, Sonnet y Opus.
- **Regla:** gana el modelo más rápido que acierte al menos el 95 %. El resultado queda en `eval/results.md` y se vuelve a correr cuando cambian las reglas o sale un modelo nuevo.

## Prompt para Claude Desktop

Antes de pegarlo: instala la versión nueva, enciende el MCP de prueba en Configuración, copia la llave que muestra y agrégala a Claude Desktop como servidor MCP `nexus-test` (`http://127.0.0.1:<puerto>/mcp`).

```markdown
Eres el probador de Nexus Desktop. Tienes el MCP `nexus-test` conectado a la app instalada en este PC.

Reglas:
- Antes de empezar llama `set_scenario("fake")` y confirma con `read_state` que todos los módulos apuntan a servidores falsos. Si alguno apunta a uno real, para y avísame.
- No toques nada fuera de Nexus.
- Usa `ui_tree` para encontrar elementos y `screenshot` para juzgar el diseño; no adivines coordenadas.

Qué probar, en este orden:
1. Cada requisito RF-01 a RF-43 del documento «Nexus Desktop — requisitos»: haz el flujo, revisa la tarjeta, guarda y verifica con `read_state` que llegó al servidor falso con los datos correctos.
2. Los escenarios de falla: `offline`, `homefund_down`, `no_claude_session`, `two_meetings`. Verifica la cola, los avisos ligeros y que nada se duplica al volver.
3. Rendimiento: mide 20 veces la barra (RNF-01) y lee la RAM en reposo (RNF-02).
4. Diseño: tema claro y oscuro, español e inglés, ventana a 100 % y 150 % de escala. Busca textos cortados, contraste bajo, foco invisible, colores fuera de los tokens y textos sin traducir.
5. Teclado: recorre todo sin mouse (RNF-16).

Entrega un informe en Markdown:
- Una tabla: código (RF/RNF), resultado (pasa / falla / no probado), qué pasó, cómo reproducirlo.
- Una sección de diseño con capturas de cada problema.
- Al final, las 5 fallas más graves en orden.
No arregles nada: solo prueba y reporta.
```

El informe se le pasa a Claude Code en el repo, que corrige cada falla y vuelve a pedir la prueba.

## Preguntas abiertas y riesgos

- [ ] **Agent SDK con la suscripción:** studyAid ya lo usa así en tu PC. Hay que confirmar que los términos de Anthropic lo permiten para una app propia de uso personal; si no, la salida es una llave de la API.
- [ ] **Velocidad de la IA:** 2–5 s por frase con el Agent SDK. Si se siente lento, se puede guardar sin IA lo que se escribe con un formato fijo («41000 almuerzo»).
- [ ] **Captura de audio por proceso:** necesita Windows 10 2004 o más nuevo. Una app de reunión en el navegador comparte proceso con las demás pestañas, así que en Meet se graba todo el audio de Chrome.
- [ ] **Micrófono en dos reuniones:** que Claude decida dónde hablaste es una suposición; las decisiones dudosas quedan marcadas para revisar.
- [ ] **Reemplazo directo:** al apagar ActivityWatch no queda con qué comparar si TimeLog cuenta distinto. El historial ya subido a TimeLog no se pierde.
- [ ] **Cambio en studyAid:** necesita un PR pequeño en `WAB-Studio/studyAid` para usar la voz de Nexus.
- [ ] **Una sola sesión para todo:** hay que confirmar que HomeFund, Nodex, TimeLog y WordBook comparten el mismo proyecto de Supabase y aceptan el mismo token en sus MCP.
- [ ] **Firma del instalador:** sin certificado de firma de código, Windows muestra SmartScreen al instalar. Se puede vivir con eso o comprar uno.
- [ ] **Tamaño del modelo de Whisper:** viene con `small` (~470 MB, se descarga la primera vez); `medium` y `large-v3-turbo` se eligen en Configuración.
