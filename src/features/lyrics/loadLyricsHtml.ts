import { Platform } from "react-native";

import { SongManifestItem } from "../../domain/manifest";

export const LYRICS_OFFLINE_MESSAGE =
  "電波がないため歌詞を読み込めません。通信できる場所で開くか、この曲をダウンロードしておいてください。";

type Deps = {
  /** The saved lyrics file of a downloaded song, if any. */
  getOfflineLyricsPath: (songId: string) => Promise<string | undefined>;
  readFile: (path: string) => Promise<string>;
  fetchText: (url: string) => Promise<{ ok: boolean; status: number; text: () => Promise<string> }>;
  platformOs: string;
};

function defaultDeps(): Deps {
  return {
    getOfflineLyricsPath: async (songId) => {
      // required lazily: the download service pulls in the file system and storage
      const { downloadService } = require("../download/downloadService") as typeof import("../download/downloadService");
      const files = await downloadService.getUsableOfflineFiles(songId);
      return files?.lyricsPath;
    },
    readFile: async (path) => {
      const fs = require("expo-file-system/legacy") as { readAsStringAsync: (p: string) => Promise<string> };
      return fs.readAsStringAsync(path);
    },
    fetchText: (url) => fetch(url),
    platformOs: Platform.OS,
  };
}

/**
 * A song's lyrics page as HTML text: the downloaded copy when there is one, otherwise from the
 * content site. Throws an Error with a message for the reader when neither can be had.
 *
 * Reading the text (instead of pointing a WebView at the file) is what makes downloaded lyrics
 * show on Android, whose WebView refuses to open files on the phone.
 */
export async function loadLyricsHtml(song: SongManifestItem, deps: Partial<Deps> = {}): Promise<string> {
  const { getOfflineLyricsPath, readFile, fetchText, platformOs } = { ...defaultDeps(), ...deps };

  if (platformOs !== "web") {
    try {
      const path = await getOfflineLyricsPath(song.id);
      if (path) {
        const html = await readFile(path);
        if (html.trim().length > 0) {
          return html;
        }
      }
    } catch {
      // the saved copy is missing or unreadable: try online
    }
  }

  let response: Awaited<ReturnType<Deps["fetchText"]>>;
  try {
    response = await fetchText(song.lyrics.htmlUrl);
  } catch {
    throw new Error(LYRICS_OFFLINE_MESSAGE);
  }
  if (!response.ok) {
    throw new Error(`歌詞を読み込めませんでした（${response.status}）。時間をおいて開き直してください。`);
  }
  return response.text();
}
