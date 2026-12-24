/**
 * External-venue execution — SIMULATION ONLY (EXEC-03, EXEC-04, EXEC-05).
 *
 * No external venue is approved for execution. This module exports one way
 * to make a venue, `createSimulatedVenue`, and nothing that reaches a real
 * one: no network client, no signing, no credentials, no configuration
 * reads, no custody. It shares no code with the native execution path.
 */

export type * from "./types.ts";
export { createSimulatedVenue, isSimulatedVenue } from "./sim-venue.ts";
export type { Fault, SimOp, SimulatedVenue, SimVenueConfig, VenueTruth } from "./sim-venue.ts";
export { route } from "./router.ts";
export type {
  NoTradeCode,
  Reason,
  RouteDecision,
  RouteLeg,
  RouteRequest,
  RouterVenueInput,
} from "./router.ts";
export type { RouterExposure } from "./order-gate.ts";
export { fold, LogConflict, LogFailure, memoryLog } from "./order-log.ts";
export type {
  ExecEvent,
  ExecLogStore,
  ExecState,
  LocalOrder,
  LocalStatus,
  OrderIntent,
  WriteOff,
} from "./order-log.ts";
export { Executor } from "./executor.ts";
export type {
  Discrepancy,
  ExecLimits,
  ExecutorDeps,
  OrderView,
  ReconcileReport,
  StopReport,
  SubmitOutcome,
  WriteOffOutcome,
  WriteOffRequest,
} from "./executor.ts";
export { gatherVenueInputs, intentsFor } from "./plan.ts";
export { seededRng } from "./rng.ts";
export { feeMicro, fromMicro, levelsFromBook, notionalMicro, toMicro } from "./units.ts";
