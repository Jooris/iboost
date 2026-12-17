import type { RestrictionWindow } from './restriction.js';

/** Quantity per item id. */
export type Quantities = Record<string, number>;

export interface ItemSize {
  volumeLiters: number;
  weightKg: number;
}

/** Working time on one day, in seconds after local midnight. */
export interface TimeWindow {
  start: number;
  end: number;
}

export interface SolverInstaller {
  id: string;
  /** Point index of the van's home base: start and end of every day. */
  home: number;
  capacityLiters: number;
  maxPayloadKg: number;
  /** Materials in the van now. Also its standard stock: unloading at a warehouse never goes below it. */
  stock: Quantities;
  /** Days the installer can work, with their hours. Days missing here are not planned. */
  availability: Record<string, TimeWindow>;
}

export interface SolverWarehouse {
  id: string;
  point: number;
}

export interface SolverJob {
  id: string;
  projectId: string;
  point: number;
  /** Last day (YYYY-MM-DD) without a lateness penalty. */
  deadline: string;
  /** Lateness weight; more urgent = higher. At least 1. */
  weight: number;
  serviceSeconds: number;
  /** A job in this input that must be done before: earlier in the same route, or on an earlier day. */
  dependsOn?: string;
  /** First day it may be planned (e.g. the day after a dependency planned elsewhere). */
  earliestDate?: string;
  /**
   * When the job may be done (its project's planning restriction): the whole visit within one
   * of these windows, on one of their weekdays. Undefined: any day the installer works, any time.
   */
  restriction?: RestrictionWindow[];
  /** Materials to bring (taken from the van). */
  out: Quantities;
  /** Materials brought back (put in the van). */
  in: Quantities;
}

export interface SolverCosts {
  /** Cost of one day late, per unit of job weight, expressed in seconds of driving. */
  lateDaySeconds: number;
  /** Cost of leaving a job out of the plan, on top of its lateness after the period. */
  unplannedSeconds: number;
  /** Time spent at a warehouse loading and unloading. */
  warehouseStopSeconds: number;
}

export interface SolverInput {
  /** The days to plan, YYYY-MM-DD, ascending. */
  days: string[];
  installers: SolverInstaller[];
  warehouses: SolverWarehouse[];
  jobs: SolverJob[];
  items: Record<string, ItemSize>;
  /** Travel time in seconds between point indexes (Infinity = unreachable). */
  durations: number[][];
  /** Travel distance in metres between point indexes. */
  distances: number[][];
  costs: SolverCosts;
  /** Search budget: stops at whichever comes first. */
  limits: { timeMs: number; iterations?: number };
  /** For reproducible results. */
  seed?: number;
}

export type StopType = 'START' | 'JOB' | 'WAREHOUSE' | 'END' | 'BREAK';

export interface PlannedStop {
  type: StopType;
  point: number;
  projectId?: string;
  warehouseId?: string;
  /** For a BREAK stop: which break of the day plan. */
  breakId?: string;
  jobIds: string[];
  /** Seconds after local midnight. */
  arrival: number;
  departure: number;
  driveSeconds: number;
  distanceMeters: number;
  /** At a warehouse: loaded (positive) and unloaded (negative). */
  loads: Quantities;
}

export interface PlannedRoute {
  installerId: string;
  date: string;
  jobIds: string[];
  stops: PlannedStop[];
  driveSeconds: number;
  distanceMeters: number;
  /** Van contents at the end of the day. */
  endInventory: Quantities;
}

export type UnplannedReason =
  /** Its materials don't fit in any van, even alone. */
  | 'DOES_NOT_FIT'
  /** Not enough working time in the period for it (other work went first). */
  | 'NO_TIME'
  /** The job it depends on isn't planned. */
  | 'DEPENDENCY'
  /** Its project's planning restriction allows none of the days of the period. */
  | 'RESTRICTION';

export interface SolverResult {
  routes: PlannedRoute[];
  unplanned: { jobId: string; reason: UnplannedReason }[];
  cost: number;
  iterations: number;
}
