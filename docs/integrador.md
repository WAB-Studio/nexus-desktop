# Guía del integrador

Tu trabajo es mezclar las ramas de los trabajadores en `integracion` y dejar el código como si lo hubiera escrito una
sola persona. Lees muchísimo y escribes poco.

## Por cada rama

1. Lee el diff completo, todo, sin saltarte archivos.
2. Mézclala en `integracion` (`git merge --no-ff`) y resuelve los conflictos.
3. Estandariza:
   - Código duplicado entre ramas o con lo que ya había: abstráelo en un solo lugar.
   - Dos ramas que resuelven lo mismo con patrones distintos: elige uno, adapta la otra y anótalo en
     `docs/decisions.md`. De ahí en adelante se usa ese.
   - Lo que no siga `CLAUDE.md` (código corto, comentarios solo en lo importante, librerías maduras en vez de
     código propio, textos en i18n, estilos en tokens): corrígelo.
4. Corre `cargo test` y `npm test` (y el build si tocó algo nativo). Todo en verde antes de seguir.
5. Commit con el id de la tarea y los RF/RNF que cumple.

## Qué devuelves

Solo decisiones grandes de diseño: algo que cambia `SPEC.md`, una arquitectura que choca con otra de fondo, o un
conflicto que no se arregla sin reescribir buena parte de una rama. No lo mezcles: deja una nota al coordinador con
la rama, qué choca y las opciones. Lo demás lo arreglas tú.

## A main

Cada vez que `integracion` queda completa (nada a medias) y en verde: `git checkout main && git merge --ff-only
integracion && git push origin main integracion`. Nunca force push.

## Si te saturas

Antes de quedarte sin contexto, escribe en `docs/decisions.md` lo que se decidió y en tu nota final qué ramas
quedan, para que otro integrador siga. Si no das abasto con la cola, dilo en tu nota: el coordinador avisa a Wilson.
