/** Lock: script lock around Sheet writes; waits 20s, retries once (APP_FLOW TextEntry error path). */
const Lock = (() => {
  function withLock(fn) {
    const lock = LockService.getScriptLock();
    let ok = lock.tryLock(20000);
    if (!ok) ok = lock.tryLock(20000);
    if (!ok) { const e = new Error('lock timeout'); e.kind = 'lock_timeout'; throw e; }
    try { return fn(); } finally { lock.releaseLock(); }
  }
  return { withLock };
})();
