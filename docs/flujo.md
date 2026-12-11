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
- While developing they run `cargo clippy` (type errors without codegen).
- At the end they run only their own test (`cargo test --test <their_file>`), `npm test` if they touched the UI,
  and `cargo fmt --check`.
- They open the app only when the task needs a check on real hardware (audio, shortcuts, UI Automation).
- They don't run `cargo build`, `npm run build`, `tauri build` or the full test suite: the integrator runs those
  once per merge.
- The coordinator seeds each new worktree's `src-tauri/target` from the integrator's, so dependencies come
  precompiled.
- In the checkout where the app runs with `npm run tauri:dev`, agents run cargo (`clippy`, `test`, `fmt` is fine)
  with `CARGO_TARGET_DIR=target-agents` from `src-tauri/`. Cargo locks the build directory, so a `cargo test` in
  the shared `target` makes the app's restart wait until it ends; its own directory doesn't block the app (the
  first run builds the dependencies once).
- When done: their checks green, commit, push `task/<id>-<name>`. They don't merge anything or wait for anyone,
  and never wait for CI.
- No sleep or poll loops, and no polling of global processes (`tasklist | grep cargo` never ends while other lanes
  build): long commands run with `run_in_background` and the notification says when they end, or a Monitor
  watches that task's own output.

## Integrator

See `docs/integrador.md`. In short:

- Merges in batches of 2–3 branches and runs the checks once per batch; if one fails, bisects within the batch.
- Skips `npm ci`/`npm test`/`npm run build` when the batch doesn't touch `ui/`, `package*.json`,
  `vite.config.ts` or `sidecar/`.
- Doesn't wait for GitHub CI: pushes and moves on, looks once per batch with `gh run list`, and fixes only a red run.
- The same rule on waiting: `run_in_background` plus the notification, never sleep or poll loops.
- Opens the app only when a merge needs a check on real hardware.

## Coordinator

- Keeps `docs/cola.md`: the status of each task and the next one to dispatch.
- When a worker finishes, puts their branch in the integration queue and dispatches another task immediately.
- What the integrator returns: if `SPEC.md` resolves it, decides; if not, asks Wilson. It goes back to the queue as
  a new task.
- If the integrator can't keep up or gets saturated, tells Wilson and doesn't change the strategy on its own.
