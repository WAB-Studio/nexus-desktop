# Cola de tareas

La escribe el coordinador. Una tarea se despacha cuando sus dependencias están en `integracion`.
Estados: `libre` · `en curso` · `por integrar` · `integrada` · `devuelta`.

## Fase 0 (sola, antes del paralelo)

| Id | Tarea | Requisitos | Depende | Estado |
| --- | --- | --- | --- | --- |
| F0 | Esqueleto: Tauri 2 + React/TS (Vite), estructura del repo de `SPEC.md`, tipos del dominio (comando, tarjeta, módulo), traits base, registro de módulos vacío, `ui/theme/tokens.css`, i18n es/en, `cargo test` y Vitest corriendo, icono en la bandeja | RNF-12, RNF-13, RNF-15 | — | integrada |

## Paralelo

| Id | Tarea | Requisitos | Depende | Estado |
| --- | --- | --- | --- | --- |
| T01 | Almacén local SQLCipher con llave en `keyring`; outbox con idempotencia, cola con reintentos, historial | RF-09, RF-38, RF-39, RNF-05, RNF-06, RNF-10 | F0 | libre |
| T02 | Barra rápida: ventana flotante, atajo global configurable, clic en la bandeja, tarjeta con Enter/Esc/Tab y opciones cuando hay duda | RF-01, RF-03, RF-04, RNF-01 | F0 | libre |
| T03 | Sidecar de Claude (Agent SDK, Node) + intérprete: frase → comando tipado validado con su esquema, corrección por texto, preguntas de solo lectura, estado «pensando» | RF-02, RF-03, RF-05, RNF-04 | F0 | libre |
| T04 | Conector MCP genérico (`rmcp`) + sesión única de Supabase con tokens en `keyring` | RNF-05 | F0 | libre |
| T05 | Módulo HomeFund: gastos/ingresos con splits, transferencias y pagos de deuda, pagos programados, recordatorios, presupuestos; reglas en `rules/homefund` | RF-10, RF-11, RF-13, RF-41 | T04 | libre |
| T06 | Bandeja de HomeFund: Realtime, aceptar/editar/rechazar, destinatarios; avisos de escritorio con acciones | RF-12, RF-15, RF-36 | T05 | libre |
| T07 | Módulo Nodex: nota nueva, diario, editar nota, buscar y responder; reglas en `rules/nodex` | RF-16, RF-17, RF-18, RF-19, RF-41 | T04 | libre |
| T08 | Módulo WordBook + atajo para guardar la palabra seleccionada con su frase | RF-25, RF-26 | T04 | libre |
| T09 | TimeLog: rastreador de ventana activa y AFK, URL por UI Automation con respaldo del historial del navegador, reglas de privacidad | RF-20, RF-21, RF-22, RNF-09 | F0 | libre |
| T10 | TimeLog: resumen diario y subida con el contrato del uploader, preguntas sobre el tiempo, estado en la bandeja | RF-23, RF-24 | T09, T04 | libre |
| T11 | Ventana completa: barra lateral por módulo, webs embebidas con sesión, vistas de Historial y Cola, capacidades mínimas de Tauri | RF-07, RF-08, RF-09, RNF-08 | T01, T04 | libre |
| T12 | Configuración: módulos, atajo, idioma, acento, modelos, arranque con Windows, base (tamaño, exportar, borrar), logs; actualizador firmado | RF-40, RF-42, RF-43, RNF-03, RNF-11, RNF-14 | T11 | libre |
| T13 | Dictado con whisper.cpp (`whisper-rs`): Ctrl+Espacio, modelo descargable y configurable, carga y liberación bajo demanda | RF-06, RNF-02 | T02 | libre |
| T14 | Reuniones: detección de apps, pregunta antes de grabar, máquina de estados, grabación por bloques con WASAPI por proceso y micrófono, recuperación tras corte, varias a la vez | RF-27, RF-28, RF-29 | F0 | libre |
| T15 | Reuniones: Deepgram en vivo, transcripción final, Discord por título, nota en Nodex, #tags, MCP de solo lectura | RF-30, RF-31, RF-32, RF-33 | T14, T07 | libre |
| T16 | Lector de Gmail que manda comprobantes a la Bandeja | RF-14 | T06 | libre |
| T17 | studyAid embebido con arranque bajo demanda y voz local ofrecida a la página (más el PR en `WAB-Studio/studyAid`) | RF-34, RF-35 | T11, T13 | libre |
| T18 | Avisos retenidos durante una reunión; flujo sin internet o sin sesión de Claude de punta a punta | RF-37, RF-38, RF-39 | T01, T03, T14 | libre |
| T19 | MCP de prueba (127.0.0.1, llave por encendido, apagado a los 60 min, indicador) + servidores falsos + `set_scenario` | RNF-07 | T11 | libre |
| T20 | Eval: ~150 frases con comando esperado, runner por modelo, `eval/results.md` | — | T03 | libre |
| T21 | Tests de los flujos fundamentales y medición de rendimiento (barra < 100 ms, RAM < 100 MB) | RNF-01, RNF-02 | T01, T02, T03 | libre |
| T22 | Estilo Windows 11 (Mica, Fluent, acento), tema claro/oscuro, pase de teclado y contraste AA | RNF-13, RNF-16 | T11 | libre |
| T23 | Instalador y migración: apagar ActivityWatch, el uploader de TimeLog y Meeting Transcriber al instalar | — | T10, T15 | libre |
