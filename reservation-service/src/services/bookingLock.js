const tails = new Map();

function withLock(key, fn) {
  const previous = tails.get(key) || Promise.resolve();
  const next = previous.catch(() => {}).then(fn);
  tails.set(key, next);
  return next;
}

module.exports = { withLock };
