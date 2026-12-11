import { ServerStateStore, StoredDataConnector } from "./ServerStateStore";
import { backgroundWorkerQueue, BackgroundJob } from "./backgroundWorker";

const DAY_MS = 24 * 60 * 60 * 1000;
const WEEK_MS = 7 * DAY_MS;

type SyncExecutor = (
  userId: string,
  connectorId: string,
  tenantId?: string
) => Promise<{
  tableName: string;
  rowCount: number;
  parquetUri?: string;
  datasetHash?: string;
  executionMs: number;
}>;

let registeredSyncExecutor: SyncExecutor | null = null;
let schedulerInterval: ReturnType<typeof setInterval> | null = null;
let lastSweepAt: string | null = null;
let totalScheduledRuns = 0;

export function registerConnectorSyncExecutor(executor: SyncExecutor): void {
  registeredSyncExecutor = executor;
  backgroundWorkerQueue.registerJobHandler("CONNECTOR_SYNC", async (job: BackgroundJob) => {
    if (!registeredSyncExecutor) {
      throw new Error("Connector sync executor is not registered.");
    }
    const { userId, connectorId, tenantId } = job.payload || {};
    if (!userId || !connectorId) {
      throw new Error("CONNECTOR_SYNC job missing userId or connectorId.");
    }
    return registeredSyncExecutor(String(userId), String(connectorId), tenantId ? String(tenantId) : undefined);
  });
}

export function isConnectorDueForSync(connector: StoredDataConnector, nowMs: number = Date.now()): boolean {
  const cadence = connector.schedule_cadence || "manual";
  if (cadence === "manual") return false;
  if (!connector.last_synced_at) return true;
  const lastMs = new Date(connector.last_synced_at).getTime();
  if (!Number.isFinite(lastMs)) return true;
  const intervalMs = cadence === "weekly" ? WEEK_MS : DAY_MS;
  return nowMs - lastMs >= intervalMs;
}

/**
 * Finds all scheduled (`daily` / `weekly`) connectors that are due and enqueues them
 * into the PostgreSQL `FOR UPDATE SKIP LOCKED` background worker queue so multiple
 * server replicas never double-execute the same scheduled sync.
 */
export function runDueConnectorSyncs(nowMs: number = Date.now()): {
  checked: number;
  enqueued: string[];
  skippedInFlight: string[];
  sweptAt: string;
} {
  lastSweepAt = new Date(nowMs).toISOString();
  const scheduled = ServerStateStore.getAllScheduledConnectors();
  const activeJobs = backgroundWorkerQueue
    .getAllJobs()
    .filter((j) => j.type === "CONNECTOR_SYNC" && (j.status === "PENDING" || j.status === "RUNNING"));
  const inFlightConnectorIds = new Set(activeJobs.map((j) => String(j.payload?.connectorId || "")));

  const enqueued: string[] = [];
  const skippedInFlight: string[] = [];

  for (const connector of scheduled) {
    if (!isConnectorDueForSync(connector, nowMs)) continue;
    if (inFlightConnectorIds.has(connector.id)) {
      skippedInFlight.push(connector.id);
      continue;
    }
    backgroundWorkerQueue.enqueue(
      "CONNECTOR_SYNC",
      {
        userId: connector.user_id,
        connectorId: connector.id,
        connectorName: connector.name,
        connectorType: connector.connector_type,
        cadence: connector.schedule_cadence,
        tenantId: connector.user_id,
      },
      60_000
    );
    enqueued.push(connector.id);
    totalScheduledRuns += 1;
  }

  return {
    checked: scheduled.length,
    enqueued,
    skippedInFlight,
    sweptAt: lastSweepAt,
  };
}

export function startConnectorScheduler(intervalMs: number = 5 * 60 * 1000): void {
  if (schedulerInterval) return;
  schedulerInterval = setInterval(() => {
    try {
      runDueConnectorSyncs();
      import("./scheduledBriefingService")
        .then((mod) => mod.runDueScheduledBriefings())
        .catch(() => {});
    } catch (err: any) {
      console.warn("[ConnectorScheduler] Sweep warning:", err?.message || err);
    }
  }, intervalMs);
  // Allow Node processes (tests, CLI) to exit cleanly without waiting for the timer
  if (typeof schedulerInterval.unref === "function") {
    schedulerInterval.unref();
  }
}

export function getConnectorSchedulerStatus() {
  const scheduled = ServerStateStore.getAllScheduledConnectors();
  return {
    active: Boolean(schedulerInterval),
    scheduledConnectorsCount: scheduled.length,
    lastSweepAt,
    totalScheduledRuns,
  };
}
