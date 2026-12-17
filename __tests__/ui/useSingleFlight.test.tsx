import { act, renderHook } from "@testing-library/react-native";

import { useSingleFlight } from "../../src/ui/hooks/useSingleFlight";

describe("useSingleFlight", () => {
  it("ignores a second tap while the first is still saving", async () => {
    const { result } = await renderHook(() => useSingleFlight());
    let finish!: () => void;
    const task = jest.fn(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    );

    let first!: Promise<void>;
    await act(async () => {
      first = result.current.run(task);
      void result.current.run(task); // the double tap
    });
    expect(task).toHaveBeenCalledTimes(1);
    expect(result.current.busy).toBe(true);

    await act(async () => {
      finish();
      await first;
    });
    expect(result.current.busy).toBe(false);

    // once done, the next tap works again
    await act(async () => {
      const again = result.current.run(task);
      finish();
      await again;
    });
    expect(task).toHaveBeenCalledTimes(2);
  });

  it("lets the next tap through after a failure", async () => {
    const { result } = await renderHook(() => useSingleFlight());
    await act(async () => {
      await result.current.run(async () => {
        throw new Error("boom");
      }).catch(() => {});
    });
    const task = jest.fn(async () => {});
    await act(async () => {
      await result.current.run(task);
    });
    expect(task).toHaveBeenCalledTimes(1);
  });
});
