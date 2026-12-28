import Dexie, { type Table } from 'dexie';

export const MAX_SYNC_RETRIES = 3;

export interface QueuedOp {
  id?: number;
  planId: string;
  action: 'VOTE' | 'CREATE_ITEM' | 'EDIT_ITEM' | 'DELETE_ITEM' | 'ADD_EXPENSE' | 'MANUAL_ADD_ITEM';
  payload: any;
  timestamp: number;
  retryCount?: number;
  lastError?: string;
}

export interface DeadLetterOp extends QueuedOp {
  failedAt: number;
  lastError: string;
  retryCount: number;
  statusCode?: number;
}

export interface PlanCache {
  id: string;
  data: any;
}

export interface ItemsCache {
  id: string;
  planId: string;
  data: any[];
}

export interface VotesCache {
  id: string;
  planId: string;
  data: any[];
}

export interface ExpensesCache {
  id: string;
  planId: string;
  data: any[];
}

class PlanoraOfflineDB extends Dexie {
  plans!: Table<PlanCache, string>;
  items!: Table<ItemsCache, string>;
  votes!: Table<VotesCache, string>;
  expenses!: Table<ExpensesCache, string>;
  syncQueue!: Table<QueuedOp, number>;
  deadLetterQueue!: Table<DeadLetterOp, number>;

  constructor() {
    super('PlanoraOfflineDB');
    this.version(2).stores({
      plans: 'id',
      items: 'id, planId',
      votes: 'id, planId',
      expenses: 'id, planId',
      syncQueue: '++id, planId',
    });
    this.version(3).stores({
      plans: 'id',
      items: 'id, planId',
      votes: 'id, planId',
      expenses: 'id, planId',
      syncQueue: '++id, planId',
      deadLetterQueue: '++id, planId, failedAt',
    });
  }
}

export const offlineDB = new PlanoraOfflineDB();

function isIndexedDBAvailable(): boolean {
  return (
    typeof globalThis !== 'undefined' &&
    typeof (globalThis as { indexedDB?: unknown }).indexedDB !== 'undefined' &&
    (globalThis as { indexedDB?: unknown }).indexedDB !== null
  );
}

function isOnline(): boolean {
  if (typeof navigator === 'undefined') return false;
  return navigator.onLine !== false;
}

function isPermanentClientError(status: number): boolean {
  return status >= 400 && status < 500 && status !== 408 && status !== 429;
}

function formatErrorMessage(err: unknown): string {
  const message = err instanceof Error ? err.message : String(err ?? 'Unknown error');
  return message.slice(0, 300);
}

async function readHttpErrorMessage(res: Response, action: QueuedOp['action']): Promise<string> {
  try {
    const contentType = res.headers?.get('content-type') || '';
    if (contentType.includes('application/json')) {
      const data = await res.json();
      if (data && typeof data.error === 'string' && data.error.trim().length > 0) {
        return `Sync ${action} failed (${res.status}): ${data.error.trim()}`.slice(0, 300);
      }
    }
    if (typeof res.text === 'function') {
      const text = (await res.text()).trim();
      if (text.length > 0) {
        return `Sync ${action} failed (${res.status}): ${text}`.slice(0, 300);
      }
    }
  } catch {
    // Fall back to status-based message
  }
  return `Sync ${action} failed with HTTP ${res.status}`;
}

async function executeQueuedOp(planId: string, op: QueuedOp): Promise<Response> {
  if (op.action === 'VOTE') {
    const { item_id, vote } = op.payload;
    return fetch(`/api/plans/${planId}/vote`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ item_id, vote }),
    });
  }
  if (op.action === 'CREATE_ITEM') {
    return fetch(`/api/plans/${planId}/transit/add`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(op.payload),
    });
  }
  if (op.action === 'EDIT_ITEM') {
    const { item_id, editData } = op.payload;
    return fetch(`/api/plans/${planId}/items/${item_id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(editData),
    });
  }
  if (op.action === 'DELETE_ITEM') {
    const { item_id } = op.payload;
    return fetch(`/api/plans/${planId}/items/${item_id}`, {
      method: 'DELETE',
    });
  }
  if (op.action === 'MANUAL_ADD_ITEM') {
    return fetch(`/api/plans/${planId}/items`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(op.payload),
    });
  }
  if (op.action === 'ADD_EXPENSE') {
    return fetch(`/api/plans/${planId}/expenses`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(op.payload),
    });
  }

  throw new Error(`Unknown offline sync action: ${String(op.action)}`);
}

async function moveToDeadLetter(
  op: QueuedOp,
  lastError: string,
  retryCount: number,
  statusCode?: number
): Promise<void> {
  const { id, ...rest } = op;
  const deadLetterEntry: DeadLetterOp = {
    ...rest,
    retryCount,
    lastError: lastError.slice(0, 300),
    failedAt: Date.now(),
    ...(statusCode !== undefined ? { statusCode } : {}),
  };
  await offlineDB.deadLetterQueue.add(deadLetterEntry);
  if (id !== undefined) {
    await offlineDB.syncQueue.delete(id);
  }
}

async function recordRetryFailure(
  op: QueuedOp,
  lastError: string,
  statusCode?: number
): Promise<void> {
  const nextRetryCount = (op.retryCount ?? 0) + 1;
  if (nextRetryCount >= MAX_SYNC_RETRIES) {
    await moveToDeadLetter(op, lastError, nextRetryCount, statusCode);
    return;
  }
  if (op.id !== undefined) {
    await offlineDB.syncQueue.update(op.id, {
      retryCount: nextRetryCount,
      lastError: lastError.slice(0, 300),
    });
  }
}

/**
 * Queue an operation while offline
 */
export async function queueOfflineOp(planId: string, action: QueuedOp['action'], payload: any) {
  if (!isIndexedDBAvailable()) return;
  try {
    await offlineDB.syncQueue.add({
      planId,
      action,
      payload,
      timestamp: Date.now(),
      retryCount: 0,
    });
  } catch (err) {
    console.error('Failed to queue offline operation:', err);
  }
}

/**
 * Synchronize any queued offline operations to the server with per-mutation
 * retry tracking and dead-letter queueing so one bad mutation never blocks others.
 */
export async function syncOfflineOps(planId: string, onSyncComplete: () => Promise<void>) {
  if (!isOnline() || !isIndexedDBAvailable()) return;

  let ops: QueuedOp[];
  try {
    ops = await offlineDB.syncQueue.where('planId').equals(planId).toArray();
  } catch (err) {
    console.error('Failed to read offline sync queue:', err);
    return;
  }

  if (ops.length === 0) return;

  // Process in deterministic FIFO order without halting the entire queue on one failure
  ops.sort((a, b) => (a.timestamp - b.timestamp) || ((a.id ?? 0) - (b.id ?? 0)));

  for (const op of ops) {
    try {
      const res = await executeQueuedOp(planId, op);

      if (res.ok) {
        if (op.id !== undefined) {
          await offlineDB.syncQueue.delete(op.id);
        }
        continue;
      }

      const errorMessage = await readHttpErrorMessage(res, op.action);
      if (isPermanentClientError(res.status)) {
        // Permanent 4xx errors (except 408/429) go straight to dead-letter queue
        await moveToDeadLetter(op, errorMessage, (op.retryCount ?? 0) + 1, res.status);
      } else {
        // Transient 5xx, 408, or 429 errors increment retryCount and let remaining ops flush
        await recordRetryFailure(op, errorMessage, res.status);
      }
    } catch (err) {
      const message = formatErrorMessage(err);
      console.error('Failed to sync queued operation:', op, err);
      const isUnknownAction = message.startsWith('Unknown offline sync action:');
      if (isUnknownAction) {
        await moveToDeadLetter(op, message, (op.retryCount ?? 0) + 1);
      } else {
        await recordRetryFailure(op, message);
      }
    }
  }

  // Refetch official server state
  await onSyncComplete();
}

/**
 * Count pending operations waiting to sync (optionally scoped to a single plan).
 */
export async function getPendingSyncCount(planId?: string): Promise<number> {
  if (!isIndexedDBAvailable()) return 0;
  try {
    if (planId) {
      return await offlineDB.syncQueue.where('planId').equals(planId).count();
    }
    return await offlineDB.syncQueue.count();
  } catch (err) {
    console.error('Failed to count pending sync operations:', err);
    return 0;
  }
}

/**
 * Retrieve dead-lettered mutations (optionally scoped to a single plan), newest failure first.
 */
export async function getDeadLetterMutations(planId?: string): Promise<DeadLetterOp[]> {
  if (!isIndexedDBAvailable()) return [];
  try {
    const items = planId
      ? await offlineDB.deadLetterQueue.where('planId').equals(planId).toArray()
      : await offlineDB.deadLetterQueue.toArray();
    return items.sort((a, b) => b.failedAt - a.failedAt);
  } catch (err) {
    console.error('Failed to read dead-letter mutations:', err);
    return [];
  }
}

/**
 * Re-queue dead-lettered mutations back into the active sync queue with reset retry counts.
 * Returns the number of mutations moved back to the sync queue.
 */
export async function retryDeadLetterMutations(planId?: string): Promise<number> {
  if (!isIndexedDBAvailable()) return 0;
  try {
    const items = planId
      ? await offlineDB.deadLetterQueue.where('planId').equals(planId).toArray()
      : await offlineDB.deadLetterQueue.toArray();

    let requeued = 0;
    for (const item of items) {
      const { id, failedAt: _failedAt, statusCode: _statusCode, ...rest } = item;
      void _failedAt;
      void _statusCode;
      await offlineDB.syncQueue.add({
        ...rest,
        timestamp: rest.timestamp ?? Date.now(),
        retryCount: 0,
        lastError: undefined,
      });
      if (id !== undefined) {
        await offlineDB.deadLetterQueue.delete(id);
      }
      requeued += 1;
    }
    return requeued;
  } catch (err) {
    console.error('Failed to retry dead-letter mutations:', err);
    return 0;
  }
}

/**
 * Clear dead-lettered mutations (optionally scoped to a single plan).
 * Returns the number of cleared records.
 */
export async function clearDeadLetterMutations(planId?: string): Promise<number> {
  if (!isIndexedDBAvailable()) return 0;
  try {
    if (planId) {
      return await offlineDB.deadLetterQueue.where('planId').equals(planId).delete();
    }
    const count = await offlineDB.deadLetterQueue.count();
    await offlineDB.deadLetterQueue.clear();
    return count;
  } catch (err) {
    console.error('Failed to clear dead-letter mutations:', err);
    return 0;
  }
}
