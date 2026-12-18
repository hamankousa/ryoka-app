import { fireEvent, render, screen } from "@testing-library/react-native";

const mockReplace = jest.fn();
jest.mock("expo-router", () => ({
  router: { replace: (href: string) => mockReplace(href) },
  Redirect: ({ href }: { href: string }) => {
    const { Text } = require("react-native");
    return <Text testID="redirect">{href}</Text>;
  },
}));

describe("pages that are not there", () => {
  it("shows a Japanese page for an unknown address, pointing home only", async () => {
    const NotFoundScreen = require("../app/+not-found").default;
    await render(<NotFoundScreen />);

    expect(screen.getByText("ページが見つかりません")).toBeTruthy();
    // no list of every page (the router's default 'Unmatched Route' page has one)
    expect(screen.queryByText(/Unmatched|sitemap/i)).toBeNull();

    await fireEvent.press(screen.getByTestId("not-found-home"));
    expect(mockReplace).toHaveBeenCalledWith("/home");
  });

  it("sends the old /songs page (and ryokaapp://songs) to the song list tab", async () => {
    const SongsRedirect = require("../app/songs").default;
    await render(<SongsRedirect />);

    expect(screen.getByTestId("redirect").props.children).toBe("/list");
  });
});
