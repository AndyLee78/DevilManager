import { IDBFactory } from "fake-indexeddb";
import { describe, expect, it } from "vitest";
import {
  createIndexedDbStorage,
  createMemoryStorage,
  openSaveStorage,
  type SaveStorage,
} from "@platform/storage";
import { useSaveStore } from "@ui/save/saveStore";

/** 2단계 T20: 저장소. 기술 설계서 8절, 10.1절. */

async function exercise(storage: SaveStorage) {
  expect(await storage.list()).toEqual([]);
  expect(await storage.read("auto")).toBeNull();
  await storage.write("manual1", "abc");
  await storage.write("auto", "hello");
  await storage.write("auto", "hello2");
  expect(await storage.read("auto")).toBe("hello2");
  expect(await storage.list()).toEqual([
    { slot: "auto", savedAt: 42, bytes: 6 },
    { slot: "manual1", savedAt: 42, bytes: 3 },
  ]);
  await storage.remove("manual1");
  expect((await storage.list()).map((m) => m.slot)).toEqual(["auto"]);
}

/** 열기에 실패하는 IndexedDB(사생활 보호 모드 흉내). */
function brokenFactory(): IDBFactory {
  return {
    open: () => {
      throw new Error("SecurityError");
    },
  } as unknown as IDBFactory;
}

describe("세이브 저장소", () => {
  it("메모리 저장소", async () => {
    await exercise(createMemoryStorage(() => 42));
  });

  it("IndexedDB 저장소", async () => {
    await exercise(await createIndexedDbStorage(new IDBFactory(), () => 42));
  });

  it("IndexedDB는 다시 열어도 내용이 남는다", async () => {
    const factory = new IDBFactory();
    await (await createIndexedDbStorage(factory)).write("manual3", "kept");
    expect(await (await createIndexedDbStorage(factory)).read("manual3")).toBe("kept");
  });

  it("IndexedDB가 있으면 영속 저장소를 연다", async () => {
    const opened = await openSaveStorage(new IDBFactory());
    expect(opened.persistent).toBe(true);
    expect(await opened.storage.list()).toEqual([]);
  });

  it("IndexedDB가 없거나 열리지 않으면 메모리 저장소로 계속한다", async () => {
    for (const factory of [undefined, brokenFactory()]) {
      const opened = await openSaveStorage(factory);
      expect(opened.persistent).toBe(false);
      await opened.storage.write("auto", "x");
      expect(await opened.storage.read("auto")).toBe("x");
    }
  });

  it("화면 스토어: 저장소를 쓸 수 없으면 unavailable(경고 표시)이고 저장은 계속 된다", async () => {
    useSaveStore.setState({ status: "checking", storage: null });
    await useSaveStore.getState().init(brokenFactory());
    expect(useSaveStore.getState().status).toBe("unavailable");
    expect(useSaveStore.getState().storage).not.toBeNull();

    useSaveStore.setState({ status: "checking", storage: null });
    await useSaveStore.getState().init(new IDBFactory());
    expect(useSaveStore.getState().status).toBe("ready");
  });
});
