# Decisiones

Decisiones de diseño y patrones elegidos. Lo que está aquí se usa en todo el código. El integrador agrega los
patrones que elige al mezclar.

| Fecha | Decisión | Por qué |
| --- | --- | --- |
| 2026-12-09 | Arquitectura: mezcla pragmática de hexagonal, DDD y clean; traits solo donde cambia la implementación | Hexagonal purista agrega capas que no pagan |
| 2026-12-09 | Si una librería madura resuelve algo, se usa en vez de escribirlo | Menos código propio que mantener |
| 2026-12-09 | Ramas del tamaño que pide la tarea; el integrador estandariza | Partir a la fuerza deja código a medias |
