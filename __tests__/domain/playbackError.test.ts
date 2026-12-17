import { describePlaybackError } from "../../src/domain/playbackError";

describe("describePlaybackError", () => {
  it("says nothing when there is no error", () => {
    expect(describePlaybackError(undefined, "https://example.com/a.mp3")).toBeUndefined();
  });

  it("points at the connection for an online song", () => {
    expect(describePlaybackError("Source error", "https://example.com/a.mp3")).toMatch(/電波/);
  });

  it("asks to download again when a saved file cannot be opened", () => {
    expect(describePlaybackError("Source error", "file:///offline/audio/vocal/m45.mp3")).toMatch(/ダウンロードし直/);
  });

  it("keeps a message already written in Japanese", () => {
    expect(describePlaybackError("ピアノはこの端末では鳴らせません。", "file:///x.mid")).toBe(
      "ピアノはこの端末では鳴らせません。",
    );
  });
});
