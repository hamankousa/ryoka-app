import { Alert } from "react-native";

/**
 * Starts a bulk download and tells the reader why when it cannot start (for example, not
 * enough free space on the phone). The menus close on a tap, so a message on the screen
 * would not be seen.
 */
export async function startBulkDownload(task: () => Promise<unknown>) {
  try {
    await task();
  } catch (error) {
    Alert.alert(
      "ダウンロードを始められません",
      error instanceof Error && error.message ? error.message : "時間をおいて、もう一度お試しください。"
    );
  }
}
