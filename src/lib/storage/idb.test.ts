// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import 'fake-indexeddb/auto';
import { idbClear, idbDelete, idbGetAll, idbPut } from './idb';

describe('idb', () => {
  beforeEach(async () => {
    await idbClear('cases');
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('puts and reads back', async () => {
    await idbPut('cases', { id: 'c1', transcript: 'hi' });
    const all = await idbGetAll<{ id: string; transcript: string }>('cases');
    expect(all).toEqual([{ id: 'c1', transcript: 'hi' }]);
  });

  it('deletes by id', async () => {
    await idbPut('cases', { id: 'c1' });
    await idbPut('cases', { id: 'c2' });
    await idbDelete('cases', 'c1');
    const all = await idbGetAll<{ id: string }>('cases');
    expect(all.map((item) => item.id)).toEqual(['c2']);
  });

  it('closes after synchronous transaction setup failure and recovers', async () => {
    const close = vi.spyOn(IDBDatabase.prototype, 'close');
    vi.spyOn(IDBDatabase.prototype, 'transaction').mockImplementationOnce(() => {
      throw new DOMException('setup failed', 'InvalidStateError');
    });

    await expect(idbGetAll('cases')).rejects.toThrow('setup failed');
    expect(close).toHaveBeenCalledTimes(1);

    await idbPut('cases', { id: 'recovered-after-setup' });
    expect(await idbGetAll<{ id: string }>('cases')).toEqual([
      { id: 'recovered-after-setup' },
    ]);
    expect(close).toHaveBeenCalledTimes(3);
  });

  it('rejects and closes on transaction abort, then recovers', async () => {
    const originalTransaction = IDBDatabase.prototype.transaction;
    const close = vi.spyOn(IDBDatabase.prototype, 'close');
    let openedDatabase: IDBDatabase | undefined;
    vi.spyOn(IDBDatabase.prototype, 'transaction').mockImplementationOnce(function (
      this: IDBDatabase,
      storeNames: string | Iterable<string>,
      mode?: IDBTransactionMode,
      options?: IDBTransactionOptions,
    ) {
      openedDatabase = this;
      const activeTransaction = originalTransaction.call(this, storeNames, mode, options);
      queueMicrotask(() => activeTransaction.abort());
      return activeTransaction;
    });

    try {
      const outcome = await Promise.race([
        idbGetAll('cases').then(() => 'resolved', () => 'rejected'),
        new Promise<'pending'>((resolve) => setTimeout(() => resolve('pending'), 25)),
      ]);

      await idbPut('cases', { id: 'recovered-after-abort' });
      expect(await idbGetAll<{ id: string }>('cases')).toEqual([
        { id: 'recovered-after-abort' },
      ]);
      expect(outcome).toBe('rejected');
      expect(close).toHaveBeenCalledTimes(3);
    } finally {
      openedDatabase?.close();
    }
  });
});
