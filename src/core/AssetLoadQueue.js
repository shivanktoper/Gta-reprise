const pending = [];
let active = 0;
const MAX_CONCURRENCY = 3;

/** Queues only leaf network/decode operations. Higher-level work runs outside the queue. */
export function enqueueAssetLoad(task, { timeoutMs = 15000 } = {}) {
  return new Promise((resolve, reject) => {
    pending.push({ task, resolve, reject, timeoutMs });
    pump();
  });
}

function pump() {
  while (active < MAX_CONCURRENCY && pending.length) {
    const item = pending.shift();
    active++;
    let timeoutId = 0;
    const timedTask = new Promise((resolve, reject) => {
      timeoutId = setTimeout(() => reject(new Error(`Asset load timed out after ${item.timeoutMs}ms`)), item.timeoutMs);
      Promise.resolve().then(item.task).then(resolve, reject);
    });
    timedTask.finally(() => clearTimeout(timeoutId)).catch(() => {});
    timedTask
      .then(item.resolve, item.reject)
      .finally(() => {
        active = Math.max(0, active - 1);
        pump();
      });
  }
}
