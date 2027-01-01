/**
 * Concurrency Manager for controlling proxy request concurrency
 * Manages a queue of requests and processes them with limited workers
 */

import { Semaphore } from "./semaphore";
import { PriorityQueue } from "./priority-queue";
import type {
  RequestTask,
  ProxyResult,
  QueueStats,
  QueueDetailStats,
  QueueTaskSnapshot,
  ConcurrencyConfig,
} from "../types";
import { ScopedLogger } from "../utils/logger";

type TaskExecutor = (task: RequestTask) => Promise<ProxyResult>;

/** After cancel/abort, release the worker if the executor promise is still pending. */
const CANCEL_RELEASE_GRACE_MS = 5000;

interface QueuedTask {
  task: RequestTask;
  resolve: (result: ProxyResult) => void;
  reject: (error: Error) => void;
  queuedAt: number;
  timeoutHandle?: NodeJS.Timeout;
  timedOut?: boolean;
  rejected?: boolean; // Track if promise was already rejected
}

interface ProcessingTask {
  task: RequestTask;
  startedAt: number;
  resolve: (result: ProxyResult) => void;
  reject: (error: Error) => void;
  /** Armed by {@link ConcurrencyManager.cancelTask} while the executor promise is in flight. */
  onCancel?: () => void;
}

export class ConcurrencyManager {
  private semaphore: Semaphore;
  private queue: PriorityQueue<QueuedTask>;
  private processingTasks: Map<string, ProcessingTask> = new Map();
  private taskExecutor: TaskExecutor;
  private log: ScopedLogger;
  private config: ConcurrencyConfig;

  // Statistics
  private totalProcessed: number = 0;
  private totalFailed: number = 0;
  private totalWaitTime: number = 0;
  private totalProcessTime: number = 0;

  constructor(config: ConcurrencyConfig, taskExecutor: TaskExecutor) {
    this.config = config;
    this.taskExecutor = taskExecutor;
    this.log = new ScopedLogger("ConcurrencyManager");

    const maxWorkers = config.maxWorkers > 0 ? config.maxWorkers : 1;
    this.semaphore = new Semaphore(maxWorkers);
    this.queue = new PriorityQueue<QueuedTask>((a, b) => {
      // Sort by priority (higher first), then by enqueue time (earlier first)
      if (a.task.priority !== b.task.priority) {
        return (b.task.priority ?? 0) - (a.task.priority ?? 0);
      }
      return a.queuedAt - b.queuedAt;
    });

    this.log.info(
      `ConcurrencyManager initialized: maxWorkers=${maxWorkers}, maxQueueSize=${
        config.maxQueueSize && config.maxQueueSize > 0
          ? config.maxQueueSize
          : "unlimited (capped at 10000)"
      }, retry429=${config.retry429?.enabled ? `enabled(maxRetries=${config.retry429.maxRetries}, delayMs=${config.retry429.delayMs})` : "disabled"}`
    );
  }

  /**
   * Submit a task to the queue
   * Returns a Promise that resolves when the task is completed
   */
  async submit(task: RequestTask): Promise<ProxyResult> {
    // Check queue size limit
    // maxQueueSize refers to the waiting queue size, not including actively processing tasks
    // If maxQueueSize is 0 or undefined, use safe fallback of 10000
    const maxQueueLimit =
      this.config.maxQueueSize && this.config.maxQueueSize > 0 ? this.config.maxQueueSize : 10000;

    // Only count tasks waiting in queue, not those being processed
    const currentQueueSize = this.queue.size();

    // Total capacity = maxConcurrency (processing) + maxQueueSize (waiting)
    // Check if the waiting queue is full
    if (currentQueueSize >= maxQueueLimit) {
      throw new Error(
        `Queue is full (${currentQueueSize}/${maxQueueLimit} waiting). Please try again later.`
      );
    }

    return new Promise<ProxyResult>((resolve, reject) => {
      const queuedAt = Date.now();
      const queuedTask: QueuedTask = {
        task,
        resolve,
        reject,
        queuedAt,
      };

      // Set up queue timeout - if task times out while waiting in queue, reject immediately
      // requestTimeout is in seconds, convert to milliseconds
      const timeoutMs =
        task.timeout ??
        (this.config.requestTimeout ? this.config.requestTimeout * 1000 : undefined);
      if (timeoutMs && timeoutMs > 0) {
        queuedTask.timeoutHandle = setTimeout(() => {
          // Mark as timed out
          queuedTask.timedOut = true;

          // Try to remove from queue if still there
          const removed = this.queue.remove(qt => qt === queuedTask);
          if (removed && !queuedTask.rejected) {
            // Task was still in queue, reject it without sending to upstream
            this.log.info(`[Task ${task.id}] Timed out while waiting in queue (${timeoutMs}ms)`);
            queuedTask.rejected = true;
            reject(new Error(`Task timeout after ${timeoutMs}ms (waiting in queue)`));
          }
          // If not in queue, it's either being processed or already completed
          // The executeTask will handle the timeout for processing tasks
        }, timeoutMs);
      }

      // Add to queue
      this.queue.enqueue(queuedTask, task.priority ?? 0);

      this.log.debug(
        `Task ${task.id} queued (position: ${this.queue.size()}, priority: ${task.priority ?? 0})`
      );

      // Try to process next task
      void this.processNext();
    });
  }

  /**
   * Process the next task in the queue if a worker is available
   */
  private async processNext(): Promise<void> {
    // Check if there's a task to process
    const queuedTask = this.queue.dequeue();
    if (!queuedTask) {
      return; // No tasks in queue
    }

    // Clear the queue timeout handle since we're about to process
    if (queuedTask.timeoutHandle) {
      clearTimeout(queuedTask.timeoutHandle);
      queuedTask.timeoutHandle = undefined;
    }

    // Check if task was timed out while waiting in queue
    if (queuedTask.timedOut) {
      // Task was marked as timed out by timeout handler
      // Reject it if not already rejected (could happen if task was dequeued before remove() succeeded)
      this.log.info(`[Task ${queuedTask.task.id}] Skipped (already timed out in queue)`);
      if (!queuedTask.rejected) {
        queuedTask.rejected = true;
        // Use task.timeout (already in ms) or config.requestTimeout (converted to ms)
        const timeoutMs =
          queuedTask.task.timeout ??
          (this.config.requestTimeout ? this.config.requestTimeout * 1000 : 0);
        queuedTask.reject(new Error(`Task timeout after ${timeoutMs}ms (waiting in queue)`));
      }
      // Process next task
      void this.processNext();
      return;
    }

    // Check if task has already exceeded its timeout while waiting
    // requestTimeout is in seconds, convert to milliseconds
    const timeoutMs =
      queuedTask.task.timeout ??
      (this.config.requestTimeout ? this.config.requestTimeout * 1000 : undefined);
    const elapsed = Date.now() - queuedTask.queuedAt;
    if (timeoutMs && elapsed >= timeoutMs) {
      // Task has already exceeded its timeout, reject it
      queuedTask.timedOut = true;
      this.log.info(
        `[Task ${queuedTask.task.id}] Rejected (timeout exceeded while waiting: ${elapsed}ms >= ${timeoutMs}ms)`
      );
      if (!queuedTask.rejected) {
        queuedTask.rejected = true;
        queuedTask.reject(new Error(`Task timeout after ${timeoutMs}ms (waiting in queue)`));
      }
      void this.processNext();
      return;
    }

    // Check if task was cancelled while waiting in queue (before acquiring semaphore)
    if (queuedTask.task.cancelled) {
      this.log.info(
        `[Task ${queuedTask.task.id}] Skipped (cancelled while queuing): ${queuedTask.task.cancelledReason ?? "unknown"}`
      );
      queuedTask.reject(new Error(queuedTask.task.cancelledReason ?? "Task cancelled"));
      // Process next task
      void this.processNext();
      return;
    }

    // Acquire semaphore (non-blocking check)
    const stats = this.semaphore.getStats();
    if (stats.available <= 0) {
      // No available workers, put task back
      // Note: We've already cleared the timeout handle, need to set a new one based on remaining time
      const remainingTimeout = timeoutMs ? Math.max(0, timeoutMs - elapsed) : undefined;

      if (remainingTimeout !== undefined && remainingTimeout > 0) {
        queuedTask.timeoutHandle = setTimeout(() => {
          // Mark as timed out first to prevent race with processNext
          queuedTask.timedOut = true;
          const removed = this.queue.remove(qt => qt === queuedTask);
          if (removed && !queuedTask.rejected) {
            this.log.info(
              `[Task ${queuedTask.task.id}] Timed out while waiting in queue (${timeoutMs}ms)`
            );
            queuedTask.rejected = true;
            queuedTask.reject(new Error(`Task timeout after ${timeoutMs}ms (waiting in queue)`));
          }
          // If not removed, task was already dequeued
          // processNext will check timedOut flag and reject the task there
        }, remainingTimeout);
      } else if (timeoutMs && remainingTimeout === 0) {
        // Already exceeded timeout, reject immediately
        queuedTask.timedOut = true;
        if (!queuedTask.rejected) {
          queuedTask.rejected = true;
          queuedTask.reject(new Error(`Task timeout after ${timeoutMs}ms (waiting in queue)`));
        }
        void this.processNext();
        return;
      }

      this.queue.enqueue(queuedTask, queuedTask.task.priority ?? 0);
      return;
    }

    // Acquire the semaphore and process
    const lease = await this.semaphore.acquire();
    await this.executeTask(queuedTask, lease);
  }

  /**
   * Execute a single task with optional 429 retry support
   *
   * IMPORTANT: The queue applies no total execution timeout once a task starts.
   * Running tasks end on:
   * 1. Upstream server response
   * 2. Client disconnection detection
   * 3. The executor's upstream idle timeout (`concurrency.upstreamTimeout`)
   * 4. Cancel/abort grace ({@link CANCEL_RELEASE_GRACE_MS}) if the executor promise never settles
   *
   * Queue timeout only applies while waiting in queue.
   */
  private async executeTask(queuedTask: QueuedTask, lease: { release(): void }): Promise<void> {
    const { task, resolve, reject, queuedAt } = queuedTask;
    const startedAt = Date.now();
    const waitTime = startedAt - queuedAt;
    task.queuedAt = queuedAt;
    task.startedAt = startedAt;

    // Track the task
    const processingTask: ProcessingTask = {
      task,
      startedAt,
      resolve,
      reject,
    };
    this.processingTasks.set(task.id, processingTask);

    this.log.info(
      `[Task ${task.id}] Started (wait: ${waitTime}ms, queue: ${this.queue.size()}, active: ${this.processingTasks.size})`
    );

    try {
      // Get retry configuration
      const retry429Config = this.config.retry429;
      const maxRetries = retry429Config?.enabled ? (retry429Config.maxRetries ?? 3) : 0;
      const delayMs = retry429Config?.delayMs ?? 1000;

      let result: ProxyResult;
      let attempt = 0;

      // Execute with optional retry on 429
      while (true) {
        // Check if task was cancelled (client disconnected)
        if (task.cancelled) {
          this.log.info(
            `[Task ${task.id}] Cancelled during execution: ${task.cancelledReason ?? "unknown"}`
          );
          resolve({
            statusCode: 499,
            headers: {},
            duration: Date.now() - startedAt,
            errorMessage: task.cancelledReason ?? "Task cancelled",
          });
          return;
        }

        // Execute the task. A cancel/abort that the executor never observes still
        // returns after CANCEL_RELEASE_GRACE_MS so the worker lease cannot stick.
        result = await this.runExecutor(task, processingTask);
        attempt++;

        // Check if we got a 429 and should retry
        if (result.statusCode === 429 && attempt <= maxRetries) {
          // Try to get Retry-After header (can be seconds or HTTP date)
          const retryAfter = result.headers["retry-after"];
          let actualDelay = delayMs;
          let retryAfterInfo = "";

          if (retryAfter) {
            const retryAfterValue = Array.isArray(retryAfter) ? retryAfter[0] : retryAfter;
            // Check if it's a number (seconds)
            const seconds = /^\d+$/.test(retryAfterValue.trim()) ? Number(retryAfterValue) : NaN;
            const when = Date.parse(retryAfterValue);
            if (!isNaN(seconds)) {
              actualDelay = seconds * 1000;
              retryAfterInfo = ` (from Retry-After: ${seconds}s)`;
            } else if (when > Date.now()) {
              actualDelay = Math.max(0, when - Date.now());
            }
          }

          this.log.info(
            `[Task ${task.id}] Got 429 (attempt ${attempt}/${maxRetries + 1}), retrying in ${actualDelay}ms${retryAfterInfo}...`
          );

          // Do not retry earlier than instructed or occupy a worker indefinitely.
          if (actualDelay > 300_000) {
            break;
          }
          await new Promise<void>(resume => {
            const signal = task.abortController?.signal;
            const finish = () => {
              clearTimeout(timer);
              signal?.removeEventListener("abort", cancel);
              processingTask.onCancel = undefined;
              resume();
            };
            const cancel = () => {
              task.cancelled = true;
              finish();
            };
            const timer = setTimeout(finish, actualDelay);
            processingTask.onCancel = cancel;
            if (task.cancelled || signal?.aborted) {
              cancel();
            } else {
              signal?.addEventListener("abort", cancel, { once: true });
            }
          });
          continue;
        }

        // Not a 429 or max retries exceeded, return the result
        break;
      }

      // Update statistics
      const completedAt = Date.now();
      const processTime = completedAt - startedAt;
      this.totalProcessed++;
      this.totalWaitTime += waitTime;
      this.totalProcessTime += processTime;

      // Log completion with retry info if applicable
      if (attempt > 1 && result.statusCode !== 429) {
        this.log.info(
          `[Task ${task.id}] Completed (${result.statusCode} in ${processTime}ms, wait: ${waitTime}ms, retries: ${attempt - 1})`
        );
      } else if (result.statusCode === 429) {
        this.log.info(
          `[Task ${task.id}] Completed with 429 after ${attempt} attempts (${processTime}ms, wait: ${waitTime}ms)`
        );
      } else {
        this.log.info(
          `[Task ${task.id}] Completed (${result.statusCode} in ${processTime}ms, wait: ${waitTime}ms)`
        );
      }

      resolve(result);
    } catch (error) {
      const err = error instanceof Error ? error : new Error(String(error));
      this.totalFailed++;
      this.log.warn(`[Task ${task.id}] Failed: ${err.message}`);
      reject(err);
    } finally {
      // Clean up
      this.processingTasks.delete(task.id);
      lease.release();

      // Process next task (fire and forget to avoid error propagation)
      void this.processNext();
    }
  }

  /**
   * Run the executor and force-finish if cancellation or abort never settles it.
   * The original promise is converted to a result so a late rejection is not unhandled.
   */
  private runExecutor(task: RequestTask, processingTask: ProcessingTask): Promise<ProxyResult> {
    let finished = false;
    let graceTimer: ReturnType<typeof setTimeout> | undefined;

    const execution = this.taskExecutor(task).then(
      result => ({ ok: true as const, result }),
      (error: unknown) => ({ ok: false as const, error })
    );

    return new Promise<ProxyResult>((resolve, reject) => {
      const signal = task.abortController?.signal;
      let onAbort: () => void = () => {};
      const stopWatchingAbort = (): void => {
        signal?.removeEventListener("abort", onAbort);
      };

      const finishResult = (result: ProxyResult): void => {
        if (finished) {
          return;
        }
        finished = true;
        stopWatchingAbort();
        if (graceTimer) {
          clearTimeout(graceTimer);
          graceTimer = undefined;
        }
        resolve(result);
      };
      const finishError = (error: unknown): void => {
        if (finished) {
          return;
        }
        finished = true;
        stopWatchingAbort();
        if (graceTimer) {
          clearTimeout(graceTimer);
          graceTimer = undefined;
        }
        reject(error instanceof Error ? error : new Error(String(error)));
      };

      const armGrace = (): void => {
        if (finished || graceTimer) {
          return;
        }
        graceTimer = setTimeout(() => {
          if (finished) {
            return;
          }
          this.log.warn(
            `[Task ${task.id}] Force-released worker after cancel grace (${CANCEL_RELEASE_GRACE_MS}ms)`
          );
          finishResult({
            statusCode: 499,
            headers: {},
            duration: Date.now() - (task.startedAt ?? Date.now()),
            errorMessage: task.cancelledReason ?? "Client disconnected",
            streamCompleted: false,
          });
        }, CANCEL_RELEASE_GRACE_MS);
      };
      onAbort = (): void => {
        armGrace();
      };

      processingTask.onCancel = armGrace;
      if (task.cancelled || signal?.aborted) {
        armGrace();
      } else if (signal) {
        signal.addEventListener("abort", onAbort);
      }

      void execution.then(outcome => {
        if (outcome.ok) {
          finishResult(outcome.result);
        } else {
          finishError(outcome.error);
        }
      });
    });
  }

  /**
   * Get current queue statistics
   */
  getStats(): QueueStats {
    const avgWaitTime =
      this.totalProcessed > 0 ? Math.round(this.totalWaitTime / this.totalProcessed) : 0;
    const avgProcessTime =
      this.totalProcessed > 0 ? Math.round(this.totalProcessTime / this.totalProcessed) : 0;

    return {
      queueLength: this.queue.size(),
      activeWorkers: this.processingTasks.size,
      maxWorkers: this.config.maxWorkers,
      totalProcessed: this.totalProcessed,
      totalFailed: this.totalFailed,
      avgWaitTime,
      avgProcessTime,
    };
  }

  /**
   * Get detailed information about currently processing tasks
   */
  getProcessingTasks(): QueueTaskSnapshot[] {
    const now = Date.now();
    return Array.from(this.processingTasks.values()).map(t => ({
      id: t.task.id,
      elapsed: now - t.startedAt,
      providerId: t.task.provider?.id,
      path: t.task.inboundPath,
    }));
  }

  /**
   * Get tasks waiting in the queue (not yet assigned a worker)
   */
  getQueuedTasks(): QueueTaskSnapshot[] {
    const now = Date.now();
    return this.queue
      .toArray()
      .map(qt => ({
        id: qt.task.id,
        elapsed: now - qt.queuedAt,
        providerId: qt.task.provider?.id,
        path: qt.task.inboundPath,
      }))
      .sort((a, b) => b.elapsed - a.elapsed);
  }

  /**
   * Queue stats with live task snapshots (for dashboard / API)
   */
  getDetailStats(): QueueDetailStats {
    const maxQueueLimit =
      this.config.maxQueueSize && this.config.maxQueueSize > 0 ? this.config.maxQueueSize : 10000;

    return {
      ...this.getStats(),
      maxQueueSize: maxQueueLimit,
      processingTasks: this.getProcessingTasks().sort((a, b) => b.elapsed - a.elapsed),
      queuedTasks: this.getQueuedTasks(),
    };
  }

  /**
   * Apply updated concurrency settings without recreating the manager.
   * In-flight and queued tasks keep their existing timeout handles.
   */
  applyConfig(next: ConcurrencyConfig): void {
    if (next.maxWorkers !== this.config.maxWorkers) {
      this.updateMaxWorkers(next.maxWorkers);
    }
    this.config.maxQueueSize = next.maxQueueSize;
    this.config.requestTimeout = next.requestTimeout;
    if (next.retry429 !== undefined) {
      this.config.retry429 = next.retry429;
    }
  }

  /**
   * Update the max workers limit
   */
  updateMaxWorkers(newMax: number): void {
    if (newMax <= 0) {
      throw new Error("Max workers must be greater than 0");
    }

    const oldMax = this.config.maxWorkers;
    this.config.maxWorkers = newMax;

    // Update semaphore permits
    this.semaphore.updatePermits(newMax);

    this.log.info(`Max workers updated: ${oldMax} -> ${newMax}`);

    // Trigger processNext to pick up any newly available capacity
    // We need to trigger this multiple times if we added multiple slots
    // or just once? processNext processes ONE task.
    // If we added N spots, we might need to trigger N times.
    // But processNext calls processNext at the end of executeTask.
    // However, if we just opened up 5 spots, we want 5 tasks to start NOW.
    const diff = newMax - oldMax;
    if (diff > 0) {
      // Trigger processing for each new slot
      for (let i = 0; i < diff; i++) {
        void this.processNext();
      }
    } else {
      // If we reduced concurrency, we don't need to do anything.
      // processNext will check available permits and stop if none available.
      void this.processNext();
    }
  }

  /**
   * Clear all pending tasks from the queue
   * Does not affect currently running tasks
   * @param silently If true, don't reject tasks (for cleanup without causing unhandled rejections)
   */
  clearQueue(silently: boolean = false): number {
    const cleared = this.queue.size();

    // Drain the queue
    while (!this.queue.isEmpty()) {
      const item = this.queue.dequeue();
      if (item && !silently) {
        // Clear timeout handle before rejecting
        if (item.timeoutHandle) {
          clearTimeout(item.timeoutHandle);
        }
        item.reject(new Error("Queue cleared"));
      } else if (item?.timeoutHandle) {
        clearTimeout(item.timeoutHandle);
      }
    }

    this.log.info(`Cleared ${cleared} pending tasks from queue`);
    return cleared;
  }

  /**
   * Cancel a specific task by ID
   * Returns true if the task was found and cancelled in the queue
   * Returns false if the task is already being processed or not found
   */
  cancelTask(taskId: string, reason: string): boolean {
    // Check if task is currently being processed
    const processingTask = this.processingTasks.get(taskId);
    if (processingTask) {
      // Mark, abort the upstream socket, then arm the release grace if the
      // executor promise still does not settle.
      processingTask.task.cancelled = true;
      processingTask.task.cancelledReason = reason;
      processingTask.task.abortController?.abort();
      processingTask.onCancel?.();
      this.log.info(`[Task ${taskId}] Marked as cancelled (currently processing): ${reason}`);
      return false;
    }

    // Try to find and remove from queue
    const queuedTask = this.queue.remove(item => item.task.id === taskId);
    if (queuedTask) {
      queuedTask.reject(new Error(reason));
      this.log.info(`[Task ${taskId}] Cancelled from queue: ${reason}`);
      return true;
    }

    this.log.debug(`[Task ${taskId}] Not found in queue or processing`);
    return false;
  }

  /**
   * Shutdown the manager, rejecting all pending tasks
   */
  shutdown(): void {
    const pendingCount = this.queue.size();
    this.log.info(`Shutting down, rejecting ${pendingCount} pending tasks`);

    // Reject all queued tasks
    while (!this.queue.isEmpty()) {
      const task = this.queue.dequeue();
      if (task) {
        // Clear any timeout handle to prevent race conditions
        if (task.timeoutHandle) {
          clearTimeout(task.timeoutHandle);
          task.timeoutHandle = undefined;
        }
        task.reject(new Error("ConcurrencyManager is shutting down"));
      }
    }

    this.queue.clear();
  }
}
