/** O que a API usa quando a hospedagem não tem lugar para um processo só do worker. */
export { readEnv as readWorkerEnv, type WorkerEnv } from "./env";
export { runWorker } from "./loop";
export { summarizeOldChecks } from "./retention";
