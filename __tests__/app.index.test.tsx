import { render, screen } from "@testing-library/react-native";

jest.mock("../src/features/player/audioEngine", () => ({
  audioEngine: {
    getSnapshot: () => ({ isPlaying: false }),
    subscribe: () => () => {},
  },
}));

jest.mock("../src/features/player/globalPlayer", () => ({
  playSongWithQueue: jest.fn(async () => {}),
}));

jest.mock("../src/features/download/downloadService", () => ({
  downloadService: {
    getSnapshot: jest.fn(() => ({ activeCount: 0, jobs: [] })),
    subscribe: jest.fn(() => () => {}),
    getJobBySongId: jest.fn(() => null),
    listOfflineEntries: jest.fn(async () => []),
    listDownloadMetas: jest.fn(async () => []),
  },
}));

// eslint-disable-next-line import/first
import HomeTabScreen from "../app/(tabs)/home";

describe("HomeTabScreen", () => {
  it("offers ways to start listening instead of marketing copy or developer info", async () => {
    await render(<HomeTabScreen />);
    expect(screen.queryByText("寮歌を、すぐ再生。")).toBeNull();
    expect(screen.getByText("曲を検索")).toBeTruthy();
    expect(screen.getByText("曲一覧")).toBeTruthy();
    expect(screen.getByText("プレイリスト")).toBeTruthy();
    expect(screen.getByText("設定")).toBeTruthy();
    // developer information now lives in 設定 > このアプリについて
    expect(screen.queryByText("技術仕様")).toBeNull();
  });
});
