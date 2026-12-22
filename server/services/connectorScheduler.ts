import { ServerStateStore, StoredDataConnector } from "./ServerStateStore";
import { backgroundWorkerQueue, BackgroundJob } from "./backgroundWorker";
import { distributedRateLimiter } from "./distributedRateLimiter";
import { PurePostgresStore } from "./purePostgresStore";
import { executeScheduledBriefing, isBriefingDue } from "./scheduledBriefingService";
import { logger } from "../utils/logger";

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
let briefingHandlerRegistered = false;
let schedulerInterval: ReturnType<typeof setInterval> | null = null;
let lastSweepAt: string | null = null;
let totalScheduledRuns = 0;

function ensureBriefingWorkerRegistered(): void {
  if (briefingHandlerRegistered) return;
  briefingHandlerRegistered = true;
  backgroundWorkerQueue.registerJobHandler("SCHEDULED_BRIEFING", async (job: BackgroundJob) => {
    const briefingId = String(job.payload?.briefingId || "");
    if (!briefingId) {
      throw new Error("SCHEDULED_BRIEFING job missing briefingId.");
    }
    const lockKey = `briefing:run:${briefingId}`;
    const lockToken = await distributedRateLimiter.acquireDistributedLock(lockKey, 120_000);
    if (!lockToken) {
      return { skipped: true, reason: "already_locked_by_another_replica", briefingId };
    }
    try {
      return await executeScheduledBriefing(briefingId);
    } finally {
      await distributedRateLimiter.releaseDistributedLock(lockKey, lockToken).catch((err) => {
        logger.warn({ err: err?.message || err, lockKey }, "connector_scheduler_briefing_lock_release_failed");
      });
    }
  });
}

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
  ensureBriefingWorkerRegistered();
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

/**
 * Enqueues all due scheduled briefings into the PostgreSQL `FOR UPDATE SKIP LOCKED`
 * background worker queue under a distributed sweep lock so multi-replica deployments
 * never double-send CFO emails or Slack posts.
 */
export async function enqueueDueScheduledBriefings(nowMs: number = Date.now()): Promise<{
  checked: number;
  enqueued: string[];
  skippedInFlight: string[];
}> {
  ensureBriefingWorkerRegistered();
  const allBriefings = await PurePostgresStore.listScheduledBriefings();
  const activeJobs = backgroundWorkerQueue
    .getAllJobs()
    .filter((j) => j.type === "SCHEDULED_BRIEFING" && (j.status === "PENDING" || j.status === "RUNNING"));
  const inFlightBriefingIds = new Set(activeJobs.map((j) => String(j.payload?.briefingId || "")));

  const enqueued: string[] = [];
  const skippedInFlight: string[] = [];

  for (const b of allBriefings) {
    if (!isBriefingDue(b, nowMs)) continue;
    if (inFlightBriefingIds.has(b.id)) {
      skippedInFlight.push(b.id);
      continue;
    }
    backgroundWorkerQueue.enqueue(
      "SCHEDULED_BRIEFING",
      {
        briefingId: b.id,
        userId: b.user_id,
        name: b.name,
        datasetTable: b.dataset_table,
      },
      120_000
    );
    enqueued.push(b.id);
  }

  return { checked: allBriefings.length, enqueued, skippedInFlight };
}

export async function runLockedSchedulerSweep(nowMs: number = Date.now()): Promise<{
  acquiredLock: boolean;
  connectorsEnqueued: number;
  briefingsEnqueued: number;
}> {
  const lockToken = await distributedRateLimiter.acquireDistributedLock("scheduler:sweep", 240_000);
  if (!lockToken) {
    return { acquiredLock: false, connectorsEnqueued: 0, briefingsEnqueued: 0 };
  }
  try {
    const connRes = runDueConnectorSyncs(nowMs);
    const briefRes = await enqueueDueScheduledBriefings(nowMs);
    return {
      acquiredLock: true,
      connectorsEnqueued: connRes.enqueued.length,
      briefingsEnqueued: briefRes.enqueued.length,
    };
  } finally {
    await distributedRateLimiter.releaseDistributedLock("scheduler:sweep", lockToken).catch((err) => {
      logger.warn({ err: err?.message || err }, "connector_scheduler_sweep_lock_release_failed");
    });
  }
}

export function startConnectorScheduler(intervalMs: number = 5 * 60 * 1000): void {
  if (schedulerInterval) return;
  ensureBriefingWorkerRegistered();
  schedulerInterval = setInterval(() => {
    runLockedSchedulerSweep().catch((err: any) => {
      logger.warn({ err: err?.message || err }, "ConnectorScheduler locked sweep warning");
    });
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
    distributedLocking: true,
  };
}
