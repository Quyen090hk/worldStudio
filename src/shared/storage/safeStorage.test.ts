import { describe, expect, it } from "vitest";
import {
  safeGetLocalStorage,
  safeRemoveLocalStorage,
  safeSetLocalStorage,
} from "./safeStorage";

describe("safeStorage", () => {
  it("degrades safely when localStorage getter throws SecurityError", () => {
    const previousDescriptor = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
    Object.defineProperty(globalThis, "localStorage", {
      configurable: true,
      get() {
        throw new DOMException("Access denied", "SecurityError");
      },
    });

    try {
      expect(safeGetLocalStorage("world-studio-locale")).toBeNull();
      expect(() => safeSetLocalStorage("world-studio-locale", "zh-CN")).not.toThrow();
      expect(() => safeRemoveLocalStorage("world-studio-locale")).not.toThrow();
    } finally {
      if (previousDescriptor) {
        Object.defineProperty(globalThis, "localStorage", previousDescriptor);
      } else {
        delete (globalThis as Record<string, unknown>).localStorage;
      }
    }
  });
});
