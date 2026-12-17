import { requireOptionalNativeModule } from "expo";

export type RyokaSystemUiNativeModule = {
  /** true: light buttons on a dark strip (dark theme); false: dark buttons on a light strip. */
  setNavigationBarDark(dark: boolean): Promise<void>;
};

/** Present only in Android builds of the app (not in Expo Go, not on iOS or the web). */
export default requireOptionalNativeModule<RyokaSystemUiNativeModule>("RyokaSystemUi");
