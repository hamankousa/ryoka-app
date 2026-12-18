import { ExpoDownloadAdapter } from "../../src/features/download/downloadService";

function fakeFileSystem(response: { status?: number } | undefined | Error, size = 1200) {
  const calls: string[] = [];
  const removeSubscription = jest.fn();
  let progress: ((event: { totalBytesWritten: number; totalBytesExpectedToWrite: number }) => void) | undefined;
  const fs = {
    createDownloadResumable: jest.fn((src: string, dest: string, _options: Record<string, unknown>, callback?: typeof progress) => {
      calls.push(`download ${src} -> ${dest}`);
      progress = callback;
      return {
        downloadAsync: async () => {
          progress?.({ totalBytesWritten: 600, totalBytesExpectedToWrite: 1200 });
          if (response instanceof Error) {
            throw response;
          }
          return response;
        },
        pauseAsync: async () => ({}),
        removeSubscription,
      };
    }),
    getInfoAsync: jest.fn(async () => ({ exists: true, size })),
    makeDirectoryAsync: jest.fn(async () => {}),
    moveAsync: jest.fn(async ({ from, to }: { from: string; to: string }) => {
      calls.push(`move ${from} -> ${to}`);
    }),
    deleteAsync: jest.fn(async (path: string) => {
      calls.push(`delete ${path}`);
    }),
  };
  return { fs, calls, removeSubscription, report: () => progress };
}

describe("ExpoDownloadAdapter", () => {
  it("downloads to a temporary file and gives the HTTP status and size", async () => {
    const { fs, calls } = fakeFileSystem({ status: 404 }, 9);
    const adapter = new ExpoDownloadAdapter(fs);

    const result = await adapter.download("https://x/h26.mp3", "file:///doc/offline/audio/vocal/h26.mp3", () => {}, {
      jobId: "h26-3",
    });

    expect(result).toEqual({
      tempPath: "file:///doc/offline/audio/vocal/h26.mp3.h26-3.part",
      httpStatus: 404,
      sizeBytes: 9,
    });
    expect(calls).toEqual(["download https://x/h26.mp3 -> file:///doc/offline/audio/vocal/h26.mp3.h26-3.part"]);
  });

  it("stops listening for progress after each file", async () => {
    const { fs, removeSubscription, report } = fakeFileSystem({ status: 200 });
    const adapter = new ExpoDownloadAdapter(fs);
    const progress = jest.fn();

    await adapter.download("https://x/a.mp3", "file:///a.mp3", progress, { jobId: "m45-1" });
    expect(removeSubscription).toHaveBeenCalledTimes(1);

    // a late report from the file system is not passed on
    report()?.({ totalBytesWritten: 1200, totalBytesExpectedToWrite: 1200 });
    expect(progress).toHaveBeenCalledTimes(1);
  });

  it("removes the temporary file when the download fails or stops part way", async () => {
    const failing = fakeFileSystem(new Error("network"));
    await expect(
      new ExpoDownloadAdapter(failing.fs).download("https://x/a.mp3", "file:///a.mp3", () => {}, { jobId: "m45-1" })
    ).rejects.toThrow("network");
    expect(failing.calls).toContain("delete file:///a.mp3.m45-1.part");
    expect(failing.removeSubscription).toHaveBeenCalled();

    const paused = fakeFileSystem(undefined);
    await expect(
      new ExpoDownloadAdapter(paused.fs).download("https://x/a.mp3", "file:///a.mp3", () => {}, { jobId: "m45-2" })
    ).rejects.toThrow("途中で止まりました");
    expect(paused.calls).toContain("delete file:///a.mp3.m45-2.part");
  });

  it("moves a checked file over the saved one, and deletes one that is not used", async () => {
    const { fs, calls } = fakeFileSystem({ status: 200 });
    const adapter = new ExpoDownloadAdapter(fs);

    await adapter.commit("file:///a.mp3.m45-1.part", "file:///a.mp3");
    await adapter.discard("file:///b.mp3.m45-1.part");

    expect(calls).toEqual(["move file:///a.mp3.m45-1.part -> file:///a.mp3", "delete file:///b.mp3.m45-1.part"]);
  });
});
