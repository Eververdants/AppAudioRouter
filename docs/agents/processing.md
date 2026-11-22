# Processing — the words, before the widgets

> 2.4.0 · the terminology half of the roadmap's B6. Every component that lands
> from 2.5.0 on (equalizer, crossover, the processing surface, the channel
> matrix) names its parts from this page. When a word is missing, add it here first and
> then write the component — not the other way around.

## The four scopes

A processor belongs to exactly one scope. The scope decides where it runs, what
it affects, and which surface edits it. Nothing is in two scopes at once.

| Scope | Keyed by | Affects | Runs on | Edited from |
|---|---|---|---|---|
| **Source** (source-level) | `exe` | Every mirror and every feed of that program — never the primary output | The capture thread, once per program | The stage band of the programme the plugs aim at (today: the source gain; the processing surface lands in 2.5.0) |
| **Branch** (branch-level) | `(route, device)` | That one destination | The mirror's render thread | The stage's copy row (delay / share today) |
| **Device** (device-level) | `device id` | Every route that targets the device | Same as branch, deduplicated per device | Settings → Devices (planned) |
| **Channel** (channel-level) | `(route, channel)` | One channel of one destination | Same as branch | Channel matrix (2.9.0) |

The rules that fall out of this and are not negotiable:

1. **The primary output is played by Windows and is not ours.** A source chain
   therefore never touches it. Every processing surface says so in one standing
   sentence; a surface that forgets it is lying about what the user hears.
2. **A program with a single device has no engine.** No engine, no chain, no
   processing entry — the entry is hidden, not drawn disabled.
3. **A source chain runs once**, in the capture thread. It is not re-run per
   destination; a destination that wants a different sound uses its branch chain.

## The chain

- **Stage** — one processor in a chain: an EQ, a crossover, a trim. Has
  `prepare(rate, channels)`, `process(&mut [f32], frames)`, `latency_frames()`,
  and a `bypass`.
- **Chain** — an ordered list of stages. Order is the user's; the UI shows it as
  a numbered list (`01`, `02`, …) and never as a graph.
- **ChainSpec** — the immutable description of a chain (what is *configured*).
  Compiling it produces the live stages. A change of spec is a new generation;
  the audio thread swaps at a block boundary.
- **Generation** — the counter that says which spec the running chain was built
  from. Events carry it so a stale answer cannot be applied to a newer chain.
- **Bypass** — the chain is skipped, bit-for-bit. Not a muted chain; a skipped
  one. Any bypass that costs DSP work is a bug.
- **Trim** — a gain stage, no memory. The existing three factors
  (`source_gain × volume_gain × session_compensation`) are expressed as two
  trims: a **source trim** and a **branch trim**. They are the empty chain's
  identity, which is what "空链恒等" is measured against.

## Latency

- **Pipeline latency** — frames between capture and a device's first sample:
  ring depth + engine buffering + the stage latencies of that branch's chain.
- **Compensation delay** — the integer milliseconds a user sets for one device,
  shown in the UI. It is *not* pipeline latency and the two are never added
  into one number.
- **Alignment line** — the imaginary instant every destination of one route is
  padded to. `target = 基础管线 + 组内延迟差 + (组内最大链延迟 − 本分支链延迟)`.
  A chain that adds latency moves its branch's target; the accounting owns the
  difference, or enabling an EQ audibly pans the stereo image.
- **Drift corrector** — the per-mirror rate that holds a branch on its
  alignment line when the device's clock disagrees with the capture's
  (`duplication/drift.rs`). The backlog is the observation; a PI controller
  turns its error into a ±1000 ppm rate; the ring read advances fractionally
  with linear interpolation. Not a fifth scope and not a stage — it is the
  executor of the ledger above, living behind a ±2 ms band the discrete
  settles keep for moved delays and stalls.

## Meters

- **Source level** — measured at capture, before any chain. What the program
  produced.
- **Branch level** — measured after a branch's chain, published only while a
  surface is open, and stopped when it closes. No resident meters, ever.
- **Clipping** — a sample whose absolute value leaves the format's range,
  detected after the last stage of the branch that produced it.

## Words that are banned here

- **"Mix"** for anything that is not an actual sum of two streams. The feed's
  target input is *replaced*, not mixed.
- **"Master"** for the primary output. The seat is **primary**; the others are
  **mirrors**.
- **"EQ"** as a synonym for processing in general. It is one stage of several.
- **"Enhancement"**, **"3D"**, **"spatial"** — none of these are promises this
  code can keep today.
