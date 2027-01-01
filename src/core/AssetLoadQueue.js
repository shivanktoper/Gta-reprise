const pending = [];
let active = false;
let pacingTimer = 0;

/** A single shared loader lane for GLBs and PBR images, paced after each task. */
export function enqueueAssetLoad(task) {
  return new Promise((resolve, reject) => {
    pending.push({ task, resolve, reject });
    pump();
  });
}

function pump() {
  if (active || pacingTimer || pending.length === 0) return;
  const item = pending.shift();
  active = true;
  Promise.resolve()
    .then(item.task)
    .then(item.resolve, item.reject)
    .finally(() => {
      active = false;
      if (pending.length) pacingTimer = setTimeout(() => {
        pacingTimer = 0;
        pump();
      }, 250);
    });
}
