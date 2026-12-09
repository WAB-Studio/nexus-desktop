# Flujo de trabajo con agentes

Un coordinador reparte tareas de `docs/cola.md` a 4–6 trabajadores en paralelo, cada uno en su worktree. Todo entra
a la rama `integracion` por un agente integrador, y `integracion` pasa a `main` cada vez que queda algo completo y en
verde.

```
        Coordinador ── escribe docs/cola.md, despacha, recibe lo devuelto, consulta a Wilson
             │ despacha (una tarea por agente)
   ┌────┬────┼────┬────┬────┐
   ▼    ▼    ▼    ▼    ▼    ▼
  T    T    T    T    T    T      trabajadores: worktree propio, rama tarea/<id>-<nombre>
   │    │    │    │    │    │     parten de la última integracion, trabajan libres
   └────┴────┴──┬─┴────┴────┘     al terminar: push de su rama y listo (el coordinador
                ▼                 despacha la siguiente tarea al instante)
      cola de integración (FIFO)
                ▼
          Integrador ── lee todo · estandariza · resuelve conflictos · corrige detalles
                │        decisión grande de diseño → la devuelve al coordinador
                ▼
           integracion ── en verde y completa → fast-forward a main → push
```

## Trabajadores

- Toman una tarea de la cola, parten de la última `integracion` y la hacen completa, del tamaño que pida.
- Leen `SPEC.md`, `CLAUDE.md` y `docs/decisions.md`, y trabajan sobre lo que ya hay.
- Al terminar: tests en verde, commit, push de `tarea/<id>-<nombre>`. No mezclan nada ni esperan a nadie.

## Integrador

Ver `docs/integrador.md`.

## Coordinador

- Mantiene `docs/cola.md`: estado de cada tarea y la siguiente a despachar.
- Cuando un trabajador termina, mete su rama en la cola de integración y despacha otra tarea de inmediato.
- Lo que el integrador devuelve: si `SPEC.md` lo resuelve, decide; si no, pregunta a Wilson. Vuelve a la cola como
  tarea nueva.
- Si el integrador no da abasto o se satura, avisa a Wilson y no cambia la estrategia por su cuenta.
