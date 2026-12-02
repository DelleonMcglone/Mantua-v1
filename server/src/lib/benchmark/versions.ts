/**
 * Task 003 (D-155) — the model version registry.
 *
 * Every candidate is a name bound to explicit estimator weights and an
 * optional post-hoc calibrator. `v_current` is PINNED to the weights that
 * were deployed before D-154 (margin off, form gap 2000); it is written
 * here as literals, never read from the live constants, so a change to
 * production can never rewrite the baseline. The registry is frozen.
 */

export type CalibratorName = "platt" | "beta" | "isotonic";

export interface ModelVersion {
  name: string;
  /** Estimator weights in place of the deployed ones; {} means the live constants. */
  overrides: Readonly<Record<string, number>>;
  /** Post-hoc calibrator fitted on the calibration seasons, or null. */
  calibrator: CalibratorName | null;
  note: string;
}

export const V_CURRENT: ModelVersion = Object.freeze({
  name: "v_current",
  overrides: Object.freeze({ marginBpsPerPoint: 0, formGapBps: 2000 }),
  calibrator: null,
  note: "Weights deployed until D-154 (2026-11-16): point differential off, form gap 2000.",
});

const STRUCTURAL = Object.freeze({ marginBpsPerPoint: 200, formGapBps: 1000 });

export const MODEL_VERSIONS: Readonly<Record<string, ModelVersion>> = Object.freeze({
  v_current: V_CURRENT,
  v_fix_structural: Object.freeze({
    name: "v_fix_structural",
    overrides: STRUCTURAL,
    calibrator: null,
    note: "Point differential 200 bps/pt (cap 1500), form gap 1000 — chosen walk-forward on the training seasons.",
  }),
  v_fix_structural_platt: Object.freeze({
    name: "v_fix_structural_platt",
    overrides: STRUCTURAL,
    calibrator: "platt",
    note: "Structural fix plus a logistic (Platt) calibrator fitted on the calibration seasons.",
  }),
  v_fix_structural_beta: Object.freeze({
    name: "v_fix_structural_beta",
    overrides: STRUCTURAL,
    calibrator: "beta",
    note: "Structural fix plus beta calibration fitted on the calibration seasons.",
  }),
  v_fix_structural_isotonic: Object.freeze({
    name: "v_fix_structural_isotonic",
    overrides: STRUCTURAL,
    calibrator: "isotonic",
    note: "Structural fix plus isotonic regression fitted on the calibration seasons.",
  }),
});

export function resolveVersion(name: string): ModelVersion {
  if (!Object.hasOwn(MODEL_VERSIONS, name)) {
    throw new Error(
      `unknown model version "${name}"; known: ${Object.keys(MODEL_VERSIONS).join(", ")}`,
    );
  }
  return MODEL_VERSIONS[name];
}
