export function createQueue() {
  const tails = new Map();

  function enqueue(key, job) {
    const run = (tails.get(key) ?? Promise.resolve()).then(job);
    const tail = run.catch(() => {});
    tails.set(key, tail);
    tail.then(() => {
      if (tails.get(key) === tail) tails.delete(key);
    });
    return run;
  }

  return { enqueue, size: () => tails.size };
}
