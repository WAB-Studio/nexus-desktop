# Live captions: Deepgram streaming vs local Whisper turbo on the GPU (RF-30, RF-44, RF-58)

Run on 2026-12-11 on this PC (AMD Radeon RX 9070 XT, Vulkan). Harness: `eval/live-captions/`.

## Setup

- **Audio:** three excerpts of meeting `d2ecb4d6`. Each channel is a separate 16 kHz mono file (app = the others,
  mic = me). The excerpts stay on this PC; Deepgram received only what it received.
  - `e1-mic`, 79:30–83:30 (240 s): mostly my microphone.
  - `e2-remote`, 03:00–07:00 (240 s): remote voices only.
  - `e3-mixed-silence`, 34:30–39:30 (300 s): both channels, then about 1 minute of silence.
- **Pacing:** both engines were fed in real time, in 100 ms frames.
- **Deepgram live:** the app's own `adapters::deepgram::live::stream`, configured exactly as the app does: nova-3,
  `language=es`, `endpointing=300`, `smart_format`, interim results, `diarize_model=latest`, 2 channels interleaved.
  Every interim and final result was logged with its arrival time.
- **Whisper live (simulated):**
  - Engine: the GPU pack's `whisper-server.exe` (CI artifact, Vulkan) with `ggml-large-v3-turbo-q8_0`, using the app's
    flags (`-l es -nf -sns`, temperature 0).
  - Every second, each channel's unconfirmed buffer is re-transcribed (at most the last 8 s), with the confirmed text
    as the prompt.
  - LocalAgreement-2 confirms words. An energy gate (-48 dBFS, at least 300 ms of voice) skips silence, and segments
    with `no_speech_prob > 0.6` are dropped.
  - Whisper's usual repetition guard is applied: a pass whose text has a zlib compression ratio over 2.4 is dropped,
    and the next pass runs without a prompt (see "Hallucinations" for the run without this guard).
- **Reference (machine-made, nobody listened to it):**
  - A: Deepgram pre-recorded nova-3, per channel, as the app's final transcript.
  - B: Whisper turbo on the whole channel with beam 5 and temperature fallback.
  - Words A and B agree on are "confident". The **consensus WER** counts errors on confident words only (plus
    insertions between two of them), so neither engine's family is favored.
  - Scores against A alone and against B alone are given for transparency: each favors its own engine.
- **Text normalization:** lower case, no punctuation or accents, numbers written out in Spanish words ("40" →
  "cuarenta").
- **Latency:** measured from the end of the spoken word (A's word timestamps) until the word first appears (interim or
  provisional) and until it is final or confirmed. It covers confident words each engine got right.

## Results

| Excerpt | Engine | Consensus WER | WER vs A / vs B | CER vs A | First shown, median / p90 | Final, median / p90 | Confident words finalized | Hallucinated words |
|---|---|---|---|---|---|---|---|---|
| e1-mic | Deepgram live | **1.9 %** | 4.1 % / 12.4 % | 2.3 % | 0.59 / 1.09 s | 2.28 / 4.06 s | 422 / 428 | 0 |
| e1-mic | Whisper live | 17.8 % | 23.3 % / 22.6 % | 18.8 % | 0.63 / 1.25 s | 2.25 / 7.23 s | 351 / 428 | 1 |
| e2-remote | Deepgram live | **2.4 %** | 3.5 % / 15.0 % | 2.0 % | 0.61 / 1.11 s | 2.43 / 4.83 s | 503 / 510 | 0 |
| e2-remote | Whisper live | 22.7 % | 28.9 % / 27.7 % | 22.5 % | 0.72 / 1.52 s | 3.16 / 7.66 s | 395 / 510 | 1 |
| e3-mixed-silence | Deepgram live | **3.0 %** | 4.0 % / 42.0 %* | 3.0 % | 0.57 / 1.04 s | 2.46 / 4.52 s | 359 / 365 | 0 |
| e3-mixed-silence | Whisper live | 26.0 % | 29.7 % / 52.2 %* | 24.5 % | 0.73 / 2.00 s | 2.74 / 7.31 s | 275 / 365 | 4 |

\* On e3 the offline Whisper reference (B) itself broke down: it looped "que es una tasa o algún gasto" about 15
times and wrote "Gracias." over and over in silence. Scores against B are meaningless there; the consensus WER is
not affected, because looped words never agree with A.

How the two offline references compare (WER between A and B): 13.2 % on e1, 15.0 % on e2, 52 % on e3 (B broken).

**Whisper's error mix** (live, final text vs A, substitutions / deletions / insertions):

| Excerpt | Substitutions | Deletions | Insertions |
|---|---|---|---|
| e1 | 30 | 73 | 6 |
| e2 | 47 | 112 | 7 |
| e3 | 40 | 85 | 15 |

About two thirds of Whisper's live errors are **deletions**: words lost when the buffer is cut at the 8 s cap, in
passes dropped by the guard (6–7 per excerpt), or when consecutive passes never agree before the speech moves on.

**Whisper resources** (whisper-server process; the same in all three runs):

- Pass time: median 350–366 ms, p90 388–402 ms, max about 660 ms, for windows of 5–8 s (median).
- Passes: 235–265 over 480–600 possible; the gate skipped the rest.
- GPU utilization (busiest engine): mean 27–31 %, max 63–75 %.
- Dedicated VRAM: 1,185 MB peak.
- Server CPU: about 0.6 % of all cores.
- The server started in about 1.1 s, with the model on the RX 9070 XT.
- It always kept up with real time.

## Hallucinations

- **Deepgram live:** 0 final words over silence or music in all three excerpts, including the silent last minute of
  e3.
- **Whisper live, with the guard:** 1–4 words per excerpt, all of them classic Whisper silence fillers: "gracias"
  (three times, two of them in e3's silent minute), "y", "que", "adri".
- **Whisper live, without the guard** (the first run of e1, kept as `raw_*` next to the excerpt data):
  - A 207-word loop of "…en un momento en un momento…" fed by its own prompt.
  - Consensus WER **68.1 %** for that excerpt.
  - This is the main risk of a Whisper streaming design: a loop goes on until something breaks it.
- **Whisper offline beam reference:** the same failure modes, with no streaming involved: a 15× phrase loop, a
  string of "Gracias." over silence on e3, and an invented "me hace un minuto que voy al baño".

## Error examples (final text; reference shown as Deepgram pre-recorded wrote it)

These are short excerpts, normalized to lower case without accents. `_` = word missing, `+x` = word inserted.

| # | Where | Reference | Deepgram live | Whisper live |
|---|---|---|---|---|
| 1 | e2 app 6 s | 3 modelos de la tabla estaca | tres modelos de _ _ tablestackout | _ modelos de _ _ _ _ |
| 2 | e2 app 13 s | se van como castrando 1.1 | se van como castrando uno coma | se van _ castrando _ _ |
| 3 | e2 app 18 s | el 4º ítem era una pieza | el cuatro item era una pieza | el _ cuarto y tener una pieza |
| 4 | e2 app 100 s | metemos la puerta. 10 puntos | metemos la puerta diez puntos | metemos la puerta _ bueno |
| 5 | e2 app 116 s | un barco para 4 contenedores | un barco para cuatro contenedores | un barco _ _ _ |
| 6 | e2 app 185 s | del 30 100 | del treinta por cien | _ treinta por ciento |
| 7 | e2 app 205 s | manejarme con 2 proformas | manejarme con con dos proformas | manejarme _ _ pro formas |
| 8 | e1 app 134 s | el despachante divide en 2 partes | el despachante divide en dos partes | el despachante _ en dos partes |
| 9 | e1 mic 154 s | 2 pantallas separadas y capaz agregar | dos pantallas separadas y capaz agregar | dos pantallas separ adas y capaz _ |
| 10 | e1 mic 177 s | perdón, el CIF, esto viene | perdon el sif esto viene | perdon el sif esto viene |
| 11 | e3 app 0–7 s | Viene de China … el buque viene de China | _ de china … el el buque viene de china | en el cine … en el _ _ _ _ cine |
| 12 | e3 app 94 s | en realidad X-Work (EXW) | en realidad x | realidad en _ ex |
| 13 | e3 mic 33 s | si es XW o FOB | si es xw o fob | _ _ _ fob eh |
| 14 | e3 mic 55 s | algún otro Incoterm. ¿Tienes alguna idea | algun otro incotarm tienes alguna idea | algun otro idea de alguna idea |
| 15 | e3 mic 61 s | estables para llegar al FOV | estables para llegar al fov | estables para _ _ _ |

What the examples show:

- **Deepgram's errors** are mostly technical terms and acronyms: "tablestackout", "incotarm", "EXW" written as "x",
  "FOB" written as "fov". Even the reference spells "CIF" as "sif"/"CIF" and "EXW" as "X-Work".
- Deepgram also produces small doublings at endpoint boundaries ("con con", "el el").
- **Whisper's errors** are mostly dropped words and phrases, plus a few mishearings with a different meaning ("China"
  heard as "cine", "ítem era" as "y tener").
- Whisper also splits words across segments ("separ adas", "pro formas"). That is a harness artifact (whisper-server
  cuts segments mid-word) and could be fixed, but it is what this design would display.

## Verdict

- **Keep Deepgram streaming for live captions.** On the user's real Spanish meetings it is about 8–10× more accurate
  than simulated Whisper turbo streaming: consensus WER 2–3 % vs 18–26 %.
- Deepgram finalizes 98–99 % of the confident words vs 75–82 % for Whisper, and shows text sooner and more steadily:
  final p90 about 4–5 s vs about 7.5 s.
- Deepgram showed no hallucinations over silence.
- The first-shown latency is about equal (about 0.6 s vs 0.6–0.7 s median), so Whisper on the GPU is fast enough. The
  RX 9070 XT kept up easily: about 0.35 s per pass, about 30 % GPU, 1.2 GB VRAM.
- Whisper's problem is the streaming method, not the hardware:
  - Re-transcribing short windows loses words at the window edges.
  - Without a guard, its own prompt can lock it into long loops (68 % WER on one excerpt).
  - Its silence fillers ("gracias") leak through even with an energy gate and the `no_speech` threshold.
- Offline, turbo is much closer to Deepgram: 13–15 % WER between the two references on normal excerpts, and part of
  that is Deepgram's own errors. But even with beam search it still looped and hallucinated on e3.
- Whisper turbo local could serve as a **no-key / offline fallback** for captions, but only with more work and at
  clearly lower quality:
  - Voice-activity-based segmentation (Silero VAD) instead of a sliding window.
  - The repetition guard.
  - A filter for "gracias"-type fillers.
- It should not replace Deepgram.

## What was not measured

- Real human ground truth: the reference is machine-made, and errors that both references share are invisible.
- Speaker diarization quality: the live adapter diarizes the others' channel, but it was not scored.
- The cost of running Whisper next to the app's other GPU or CPU work. Whisper ran alone on an otherwise idle GPU,
  and the GPU counters are Windows' per-process "GPU Engine" counters, sampled once a second.
- Network jitter: Deepgram was measured from this PC's connection at one time of day, with the three streams running
  in parallel.
- Whisper with a different streaming design (VAD chunks, a longer window, larger beam): only the specified design was
  run.

## Reproduce

Files under `eval/live-captions/`:

- `excerpts.py <meeting dir> <out>` cuts the excerpts.
- `dg <excerpt> pre|live` runs Deepgram. It is a Rust binary built against the app crate:
  `cargo build --offline --release --bin dg` in this folder.
- `reference.py` and `whisper_live.py <excerpt> <whisper-server.exe> <model>` run Whisper.
- `metrics.py <excerpt>` writes `metrics.json`, `reference_<channel>.txt` and `examples.txt` next to the audio.
