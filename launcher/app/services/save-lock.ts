export type ProductLock = { signal: AbortSignal; assert(): boolean; release(): void };
const lockLeaseMs = 12_000;
export const saveSyncPrefix = 'eagler-cloud-sync-v1:';

// Keep the existing product name and heartbeat so an older open launcher
// and a page without the optional cloud module still see the same writer.
export function acquireProductSaveLock(
  product: string,
  manager: LockManager | undefined,
  storage: Storage | undefined,
): Promise<ProductLock | null> {
  return acquireSaveLock(saveSyncPrefix + 'product:' + product, manager, storage, saveSyncPrefix + 'lock:' + product);
}

// Acquire without queuing behind another player. Older hosts share the
// existing storage heartbeat. Callers choose the persistence scope and know
// whether a second reader can continue without writing back.
export async function acquireSaveLock(
  key: string,
  manager: LockManager | undefined,
  storage: Storage | undefined,
  keyName = key,
): Promise<ProductLock | null> {
  if (manager) {
    let resolveLock!: (lease: ProductLock | null) => void;
    const acquired = new Promise<ProductLock | null>((resolve) => {
      resolveLock = resolve;
    });
    const request = manager
      .request(key, { mode: 'exclusive', ifAvailable: true }, async (lock) => {
        if (!lock) {
          resolveLock(null);
          return;
        }
        let releaseHeld!: () => void,
          done = false;
        const controller = new AbortController();
        const held = new Promise<void>((resolve) => {
          releaseHeld = resolve;
        });
        const lease: ProductLock = {
          signal: controller.signal,
          assert: () => !done && !controller.signal.aborted,
          release() {
            if (!done) {
              done = true;
              controller.abort();
              releaseHeld();
            }
          },
        };
        resolveLock(lease);
        await held;
      })
      .catch(() => resolveLock(null));
    const lease = await acquired;
    if (!lease) return null;
    return {
      ...lease,
      release() {
        lease.release();
        void request;
      },
    };
  }
  if (!storage) throw new Error('Save storage is unavailable');
  const token = crypto.randomUUID();
  try {
    const current = JSON.parse(storage.getItem(keyName) || 'null') as {
      token?: string;
      expiresAt?: number;
    } | null;
    if (current && typeof current.expiresAt === 'number' && current.expiresAt > Date.now()) return null;
    const write = () =>
      storage.setItem(keyName, JSON.stringify({ token, expiresAt: Date.now() + lockLeaseMs }));
    write();
    const verify = () => {
      try {
        return (JSON.parse(storage.getItem(keyName) || 'null') as { token?: string } | null)?.token === token;
      } catch {
        return false;
      }
    };
    if (!verify()) return null;
    const controller = new AbortController();
    let active = true;
    const assert = () => {
      if (!active) return false;
      if (verify()) return true;
      active = false;
      controller.abort();
      return false;
    };
    const timer = setInterval(() => {
      if (!assert()) return;
      try {
        write();
      } catch {
        active = false;
        controller.abort();
      }
    }, lockLeaseMs / 3);
    return {
      signal: controller.signal,
      assert,
      release() {
        if (active) {
          active = false;
          controller.abort();
          clearInterval(timer);
          if (verify())
            try {
              storage.removeItem(keyName);
            } catch {}
        } else clearInterval(timer);
      },
    };
  } catch {
    throw new Error('Cloud sync storage is unavailable');
  }
}
