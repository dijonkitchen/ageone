# Decision Record 2026-11-30: Mimic Wire Estimates and Slow-Corner Timing

## Status timeline

2026-11-30: Proposed by Claude, at JC's request to make sure Mimic does what the competition asks

## Objective Context

### Simple, lovable, complete must haves

#### Functional

60 MHz at every corner the flow signs off: typical (1.20 V, 25 °C), slow (1.08 V, 125 °C) and
fast (1.32 V, −40 °C). 10BASE-T needs 60 MHz (6 cycles a bit), and a chip on a hot board or a
low supply runs nearer the slow corner than the typical one. Until now Mimic met 60 MHz at the
typical and fast corners and needed about 38 MHz at the slow one.

#### Non-functional

Settings in `src/config.json` only: no change to the RTL, the PDK or Tiny Tapeout's flow, so the
submission repository's GitHub Action reproduces the result. Routing, antenna, LVS and precheck
stay clean, and the flow stays well inside Tiny Tapeout's 6-hour job.

### Nice to haves

#### Functional

#### Non-functional

Fewer slew and capacitance violations at the slow corner (24 and 3 before).

### Avoid out of scope runaway rabbit hole risks

#### Functional

Removing features to shorten paths, or lowering the clock target.

#### Non-functional

Editing the layout by hand, or patching OpenROAD.

## Decision

**The cause.** Every estimate before detailed routing (placement, timing repair, global routing)
computes wire delay from per-layer resistance and capacitance set by `set_layer_rc`. The IHP
PDK's LibreLane configuration sets none (`LAYERS_RC` is empty), so OpenROAD falls back on the
tech LEF's capacitance, about 9.2e-5 pF/µm on Metal2 to Metal4, which leaves out coupling to
neighbouring wires. Fitting each net's capacitance from OpenRCX's extraction against its routed
length per layer, on the routed layout (11,172 nets, r² 0.97), gives:

| Layer | LEF (pF/µm) | Extracted (pF/µm) | Ratio |
|---|---|---|---|
| Metal2 | 9.3e-5 | 1.73e-4 | 1.86 |
| Metal3 | 9.2e-5 | 2.13e-4 | 2.32 |
| Metal4 | 9.2e-5 | 1.71e-4 | 1.86 |

Resistance matched the LEF (0.515 Ω/µm, about 20 Ω a via). Every repair therefore aimed at
wires half as heavy as they routed, and sign-off lost 5 ns at the typical corner and 9.7 ns at
the slow one against the estimate. The slew violations at the slow corner had the same cause.

**The settings**, each in `src/config.json` with a comment:

- `LAYERS_RC` with the extracted capacitance and the LEF's resistance for Metal2 to Metal4.
- `PL_TIMING_DRIVEN`: global placement weights nets on failing paths. With the estimate
  corrected, the instruction memory's read ports and the state machines that use them pull
  together.
- `PL_RESIZER_SETUP_SLACK_MARGIN` 1.5 ns: timing repair after clock tree synthesis aims 1.5 ns
  past the clock period. Its placement estimate still misses the detours global routing finds,
  and paths it left at zero slack (chains of the smallest buffer on configuration registers)
  came back 1 ns short at the slow corner after routing, beyond what later repair could fix.

Each was a full hardening run, signed off on extracted parasitics at 16.6 ns:

| Run | Settings | Typical | Slow | Slow endpoints failing | Fast | Slow slew / cap violations |
|---|---|---|---|---|---|---|
| A | before | +0.13 | −9.63 | 1,184 | +5.86 | 24 / 3 |
| B | `LAYERS_RC` | +4.24 | −2.70 | 581 | +8.27 | 14 / 1 |
| C | B + `PL_TIMING_DRIVEN` | +5.33 | −1.02 | 7 | +9.16 | 4 / 0 |
| D | C + `PL_RESIZER_SETUP_SLACK_MARGIN` 1.5 | **+6.12** | **−0.03** | 2 | **+9.59** | **0 / 0** |
| E | C + `MAX_TRANSITION_CONSTRAINT` 1.5 ns | +5.97 | −0.23 | 3 | +9.52 | 0 / 1 |
| F | D + `MAX_TRANSITION_CONSTRAINT` 1.5 ns | +5.09 | −1.65 | 7 | +8.96 | 2 / 0 |

Run D needs 16.63 ns at the slow corner: 60.1 MHz, inside 60 MHz's 16.67 ns period, and 28 ps
over the flow's 16.6 ns target on two endpoints. Hold slack is +0.22 ns (typical), +0.51 ns
(slow) and +0.06 ns (fast). The area, wirelength and power hardly moved (43% utilization,
2.65 m, 10.3 mW).

### Choices and Tradeoffs/Risks

`SETUP_VIOLATION_CORNERS` stays typical and fast: the slow corner's 28 ps against the 16.6 ns
target would fail the flow, though 60 MHz itself holds there.

The two endpoints left run through a chain of 44 single-input buffers that setup repair after
global routing inserted (5.7 ns at the slow corner); the same path has 2.7 ns of hold slack, so
the chain does nothing useful. That is OpenROAD's repair, not the design, and a later OpenROAD
could remove it.

`MAX_TRANSITION_CONSTRAINT` 1.5 ns (run E) helped run C by 0.8 ns, by buffering small gates that
drove 1 mm wires at 2.7-2.9 ns slews, but less than the repair margin did, and on top of the
margin (run F) it cost 1.6 ns, so it is not used. Small changes move the slow corner by a
nanosecond or so either way; the settings kept are the ones whose run measured best.

The fitted capacitance belongs to this layout's density and layer use; a very different design
would need its own fit (`LAYERS_RC` in `src/config.json` says how it was made).

### Dependencies

LibreLane 3.1.0.dev4 and the IHP PDK at the version Tiny Tapeout's template pins.

### Interfaces

## Key Results and retrospective feedback

2026-11-30: run D, routed with 0 violations, 0 antenna violations, LVS clean; 60 MHz at every
corner (slow −0.03 ns against 16.6 ns); 0 slew and 0 capacitance violations; all 41 scenarios
pass on the routed gate-level netlist.
