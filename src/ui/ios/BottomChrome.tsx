import { ReactNode, createContext, useContext, useMemo, useState } from "react";

type BottomChromeValue = {
  /** Height of the floating tab bar + mini player, so screens can pad their scroll content. */
  height: number;
  setHeight: (height: number) => void;
};

const BottomChromeContext = createContext<BottomChromeValue>({ height: 0, setHeight: () => {} });

export function BottomChromeProvider({ children }: { children: ReactNode }) {
  const [height, setHeight] = useState(0);
  const value = useMemo(() => ({ height, setHeight }), [height]);
  return <BottomChromeContext.Provider value={value}>{children}</BottomChromeContext.Provider>;
}

export function useBottomChromeInset() {
  return useContext(BottomChromeContext).height;
}

export function useSetBottomChromeHeight() {
  return useContext(BottomChromeContext).setHeight;
}
