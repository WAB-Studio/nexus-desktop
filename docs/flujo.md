# Agent workflow

A coordinator hands out tasks from `docs/cola.md` to 4–6 workers in parallel, each in its own worktree. Everything
enters the `integracion` branch through an integrator agent, and `integracion` goes to `main` every time something
is complete and green.

```
        Coordinator ── writes docs/cola.md, dispatches, receives what is returned, asks Wilson
             │ dispatches (one task per agent)
   ┌────┬────┼────┬────┬────┐
   ▼    ▼    ▼    ▼    ▼    ▼
  W    W    W    W    W    W      workers: own worktree, branch task/<id>-<name>
   │    │    │    │    │    │     start from the latest integracion, work freely
   └────┴────┴──┬─┴────┴────┘     when done: push their branch and that's it (the coordinator
                ▼                 dispatches the next task right away)
      integration queue (FIFO)
                ▼
          Integrator ── reads everything · standardizes · resolves conflicts · fixes details
                │        big design decision → returns it to the coordinator
                ▼
           integracion ── green and complete → fast-forward to main → push
```

## Workers

- They take a task from the queue, start from the latest `integracion` and do it completely, at whatever size it
  takes.
- They read `SPEC.md`, `CLAUDE.md` and `docs/decisions.md`, and work on what is already there.
- When done: tests green, commit, push `task/<id>-<name>`. They don't merge anything or wait for anyone.

## Integrator

See `docs/integrador.md`.

## Coordinator

- Keeps `docs/cola.md`: the status of each task and the next one to dispatch.
- When a worker finishes, puts their branch in the integration queue and dispatches another task immediately.
- What the integrator returns: if `SPEC.md` resolves it, decides; if not, asks Wilson. It goes back to the queue as
  a new task.
- If the integrator can't keep up or gets saturated, tells Wilson and doesn't change the strategy on its own.
