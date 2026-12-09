# Nexus Desktop

App de escritorio (Tauri 2: núcleo en Rust, interfaz en React + TypeScript) que reúne HomeFund, Nodex, TimeLog,
WordBook, Reuniones y studyAid.

## El documento manda

- `SPEC.md` es la fuente de verdad. Si lo que se pide choca con él, pregunta.
- `docs/decisions.md` tiene los patrones ya elegidos: úsalos.
- Cita el código del requisito (RF-xx, RNF-xx) en commits y PR.

## Código corto

- Archivos de menos de ~400 líneas, una responsabilidad por módulo.
- Lo mínimo que cumple el requisito: sin abstracciones, opciones ni features que nadie pidió.
- Si hay una librería madura que lo resuelve, úsala en vez de escribirlo nosotros.
- Sin dependencias que no se usen. El código muerto se borra.
- Comentarios solo en las partes importantes (una decisión no obvia, un caso raro). No comentes lo que el código ya
  dice.

## Tests: pocos

- Solo los flujos fundamentales del plan de pruebas de `SPEC.md`. Nada de tests por componente ni por función.
- `cargo test` para el núcleo, Vitest para la interfaz; con el intérprete falso, nunca Claude real.

## Arquitectura

Mezcla pragmática de hexagonal, DDD y clean, no hexagonal purista:

- El dominio y los casos de uso no dependen de Windows, de las apps ni de Claude.
- Traits solo donde hace falta cambiar la implementación (sistema operativo, apps, Claude, voz, almacenamiento),
  no una capa por cada cosa.
- Cada app es un módulo que declara sus acciones, esquemas, reglas y vista.
- La interfaz solo muestra y envía comandos; sin lógica de negocio.

## Interfaz

- Ningún texto escrito directo en un componente: todo va a `ui/i18n` (español e inglés).
- Ningún color, radio, sombra ni espaciado escritos a mano: todo es token de `ui/theme/tokens.css`.
