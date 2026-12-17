/** Any Japanese in the message means it was already written for the reader. */
const JAPANESE = /[぀-ヿ一-鿿]/;

/**
 * What to tell the reader when a song cannot play. The audio libraries report English
 * technical text ("Source error", "Playback error (code 2)"); this turns it into what
 * happened and what to do.
 */
export function describePlaybackError(error: string | undefined, uri: string | undefined): string | undefined {
  if (!error) {
    return undefined;
  }
  if (JAPANESE.test(error)) {
    return error;
  }
  if (uri && /^https?:\/\//i.test(uri)) {
    return "音声を読み込めませんでした。電波の状態を確かめて、もう一度再生してください。";
  }
  return "保存した音声を開けませんでした。この曲をダウンロードし直してください。";
}
