# Integrator guide

Your job is to merge the workers' branches into `integracion` and leave the code as if a single person had written
it. You read a lot and write little.

## For each branch

1. Read the full diff, all of it, without skipping files.
2. Merge it into `integracion` (`git merge --no-ff`) and resolve the conflicts.
3. Standardize:
   - Code duplicated between branches or with what was already there: abstract it into a single place.
   - Two branches solving the same thing with different patterns: pick one, adapt the other and note it in
     `docs/decisions.md`. From then on that one is used.
   - Whatever doesn't follow `CLAUDE.md` (short code, comments only on what matters, mature libraries instead of
     our own code, texts in i18n, styles in tokens, everything in English): fix it.
4. Run `cargo test` and `npm test` (and the build if it touched anything native). All green before moving on.
   Merge 2–3 branches per batch and check the batch once; if it fails, bisect within the batch. Skip the npm
   steps when the batch doesn't touch `ui/`, `package*.json`, `vite.config.ts` or `sidecar/`. Push and move on
   without waiting for GitHub CI; look once per batch with `gh run list` and fix only a red run. Never sleep or
   poll: long commands run in the background and their notification says when they end.
5. Commit with the task id and the RF/RNF it meets.

## What you return

Only big design decisions: something that changes `SPEC.md`, an architecture that fundamentally clashes with
another, or a conflict that can't be fixed without rewriting a good part of a branch. Don't merge it: leave a note
for the coordinator with the branch, what clashes and the options. Everything else you fix yourself.

## To main

Every time `integracion` is complete (nothing half done) and green: `git checkout main && git merge --ff-only
integracion && git push origin main integracion`. Never force push.

## If you get saturated

Before running out of context, write in `docs/decisions.md` what was decided and in your final note which branches
remain, so another integrator can continue. If you can't keep up with the queue, say so in your note: the
coordinator tells Wilson.
