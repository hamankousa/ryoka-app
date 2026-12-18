import { readFileSync } from "fs";
import path from "path";

// The Android piano module is Kotlin and has no test runner here; these checks read its source
// to keep the guard against a pause or close pressed while the next song is still prepared
// (prepareAsync leaves the main thread free, so the notification's buttons arrive meanwhile).
const source = readFileSync(
  path.join(__dirname, "../../modules/ryoka-midi/android/src/main/java/expo/modules/ryokamidi/RyokaMidiModule.kt"),
  "utf8"
);

function body(signature: string) {
  const start = source.indexOf(signature);
  expect(start).toBeGreaterThanOrEqual(0);
  let depth = 0;
  for (let i = source.indexOf("{", start); i < source.length; i += 1) {
    if (source[i] === "{") depth += 1;
    if (source[i] === "}") {
      depth -= 1;
      if (depth === 0) {
        return source.slice(start, i + 1);
      }
    }
  }
  throw new Error(`no body for ${signature}`);
}

describe("RyokaMidiModule (Android) while the next song is prepared", () => {
  it("starts the prepared song only if nothing paused or closed the piano meanwhile", () => {
    const prepared = body("created.setOnPreparedListener");
    expect(prepared).toMatch(/if \(startWhenPrepared\) \{\s*start\(prepared\)/);
    expect(prepared).not.toMatch(/options\.autoPlay/);
  });

  it("takes the load's autoPlay as the starting choice", () => {
    expect(body("private fun load(")).toMatch(/startWhenPrepared = options\.autoPlay\s*\n\s*created\.prepareAsync\(\)/);
  });

  it("remembers a pause (also the one inside close) before it returns for a missing player", () => {
    const pause = body("private fun pause()");
    expect(pause.indexOf("startWhenPrepared = false")).toBeGreaterThanOrEqual(0);
    expect(pause.indexOf("startWhenPrepared = false")).toBeLessThan(pause.indexOf("player ?: return"));
    expect(body("override fun close()")).toMatch(/this@RyokaMidiModule\.pause\(\)/);
  });
});
