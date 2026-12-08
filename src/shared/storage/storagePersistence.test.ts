import { afterEach, describe, expect, it, vi } from "vitest";
import {
  clearStorageWriteError,
  getStorageEstimate,
  getStorageWriteError,
  isQuotaExceededError,
  reportStorageWriteError,
  requestPersistentStorage,
  subscribeStorageWriteError,
} from "./storagePersistence";

afterEach(() => {
  clearStorageWriteError();
  vi.unstubAllGlobals();
});

describe("storagePersistence", () => {
  it("detects QuotaExceededError across DOMException variants", () => {
    expect(isQuotaExceededError(new DOMException("Quota exceeded", "QuotaExceededError"))).toBe(true);
    expect(isQuotaExceededError({ name: "NS_ERROR_DOM_QUOTA_REACHED" })).toBe(true);
    expect(isQuotaExceededError({ code: 22 })).toBe(true);
    expect(isQuotaExceededError(new Error("network error"))).toBe(false);
    expect(isQuotaExceededError(null)).toBe(false);
  });

  it("publishes and clears storage write errors for subscribers", () => {
    const listener = vi.fn();
    const unsubscribe = subscribeStorageWriteError(listener);

    reportStorageWriteError(new DOMException("Full", "QuotaExceededError"));
    expect(getStorageWriteError()).toEqual({ quotaExceeded: true, message: "Full" });
    expect(listener).toHaveBeenCalledTimes(1);

    clearStorageWriteError();
    expect(getStorageWriteError()).toBeNull();
    expect(listener).toHaveBeenCalledTimes(2);
    unsubscribe();
  });

  it("handles navigator.storage.persist and estimate gracefully", async () => {
    const persist = vi.fn(async () => true);
    const persisted = vi.fn(async () => false);
    const estimate = vi.fn(async () => ({ usage: 1024, quota: 4096 }));
    vi.stubGlobal("navigator", { storage: { persist, persisted, estimate } });

    await expect(requestPersistentStorage()).resolves.toBe(true);
    expect(persist).toHaveBeenCalledTimes(1);

    await expect(getStorageEstimate()).resolves.toEqual({
      usage: 1024,
      quota: 4096,
      persisted: false,
    });
  });
});
