const pending = [];
let active = 0;
const LIMIT = 2;

export function enqueueAssetLoad(task) {
  return new Promise((resolve, reject) => {
    pending.push({ task, resolve, reject });
    pump();
  });
}

function pump() {
  while (active < LIMIT && pending.length) {
    const item = pending.shift();
    active++;
    Promise.resolve().then(item.task).then(item.resolve, item.reject).finally(() => {
      active--;
      pump();
    });
  }
}
