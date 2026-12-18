/** 进程内失败次数限流（单实例足够；云托管多实例时可平滑降级为单实例限流） */
export class FailureLimiter {
  constructor({ maxFailures = 5, windowMs = 10 * 60 * 1000 } = {}) {
    this.maxFailures = maxFailures;
    this.windowMs = windowMs;
    this.entries = new Map();
  }

  #entry(key, now) {
    const entry = this.entries.get(key);
    if (!entry || now >= entry.resetAt) return null;
    return entry;
  }

  isBlocked(key, now = Date.now()) {
    const entry = this.#entry(key, now);
    return Boolean(entry && entry.count >= this.maxFailures);
  }

  failureCount(key, now = Date.now()) {
    const entry = this.#entry(key, now);
    return entry ? entry.count : 0;
  }

  recordFailure(key, now = Date.now()) {
    let entry = this.#entry(key, now);
    if (!entry) {
      entry = { count: 0, resetAt: now + this.windowMs };
      this.entries.set(key, entry);
    }
    entry.count += 1;
    // 顺带清理过期条目，避免内存膨胀
    if (this.entries.size > 5000) {
      for (const [k, v] of this.entries) {
        if (now >= v.resetAt) this.entries.delete(k);
      }
    }
    return entry.count;
  }

  reset(key) {
    this.entries.delete(key);
  }

  clear() {
    this.entries.clear();
  }
}
