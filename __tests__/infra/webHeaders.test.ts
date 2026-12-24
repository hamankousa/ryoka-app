import fs from "fs";
import path from "path";
import vm from "vm";

import { parse as parseYaml } from "yaml";

const root = path.resolve(__dirname, "../..");
const readText = (relative: string) => fs.readFileSync(path.join(root, relative), "utf8");

/** Headers of one path block in a Cloudflare Pages `_headers` file. */
function readHeaderBlock(source: string, pathPattern: string) {
  const headers: Record<string, string> = {};
  let inBlock = false;
  for (const line of source.split("\n")) {
    if (line.trim() === "" || line.trimStart().startsWith("#")) {
      continue;
    }
    if (!/^\s/.test(line)) {
      inBlock = line.trim() === pathPattern;
      continue;
    }
    if (inBlock) {
      const colon = line.indexOf(":");
      headers[line.slice(0, colon).trim().toLowerCase()] = line.slice(colon + 1).trim();
    }
  }
  return headers;
}

function parseCsp(policy: string) {
  const directives = new Map<string, string[]>();
  for (const part of policy.split(";")) {
    const [name, ...sources] = part.trim().split(/\s+/);
    if (name) {
      directives.set(name.toLowerCase(), sources);
    }
  }
  return directives;
}

function pngSize(relative: string) {
  const bytes = fs.readFileSync(path.join(root, relative));
  expect(bytes.subarray(1, 4).toString("ascii")).toBe("PNG");
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
}

const CONTENT_ORIGIN = "https://ryoka-content.pages.dev";

describe("web response headers (public/_headers)", () => {
  const headers = readHeaderBlock(readText("public/_headers"), "/*");
  const csp = parseCsp(headers["content-security-policy"] ?? "");

  it("forbids putting the app in a frame on another site", () => {
    expect(headers["x-frame-options"]).toBe("DENY");
    expect(csp.get("frame-ancestors")).toEqual(["'none'"]);
  });

  it("enforces a policy (not report-only) without inline or eval'd scripts", () => {
    expect(headers["content-security-policy-report-only"]).toBeUndefined();
    const scriptSources = csp.get("script-src") ?? [];
    expect(scriptSources).toContain("'self'");
    expect(scriptSources).not.toContain("'unsafe-inline'");
    expect(scriptSources).not.toContain("'unsafe-eval'");
    expect(csp.get("object-src")).toEqual(["'none'"]);
    expect(csp.get("base-uri")).toEqual(["'self'"]);
    expect(csp.get("default-src")).toEqual(["'self'"]);
  });

  it("lets the app reach the content site it reads songs from", () => {
    const { getManifestBaseUrl } = require("../../src/infra/manifestRepository") as typeof import("../../src/infra/manifestRepository");
    const saved = { ...process.env };
    delete process.env.EXPO_PUBLIC_MANIFEST_BASE_URL;
    delete process.env.MANIFEST_BASE_URL;
    try {
      expect(new URL(getManifestBaseUrl()).origin).toBe(CONTENT_ORIGIN);
    } finally {
      process.env = saved;
    }
    // manifest / lyrics / MIDI fetches, the mp3 stream, the score PDF iframe, score images
    for (const directive of ["connect-src", "media-src", "frame-src", "img-src"]) {
      expect(csp.get(directive)).toContain(CONTENT_ORIGIN);
    }
    // the in-memory mp3 copy used for seeking on the web
    expect(csp.get("media-src")).toContain("blob:");
    // react-native-web styles and the lyrics page's own <style>
    expect(csp.get("style-src")).toContain("'unsafe-inline'");
  });

  it("keeps the Cloudflare Web Analytics beacon that Pages injects working", () => {
    expect(csp.get("script-src")).toContain("https://static.cloudflareinsights.com");
    expect(csp.get("connect-src")).toContain("https://cloudflareinsights.com");
  });
});

describe("web page shell (public/index.html)", () => {
  const html = readText("public/index.html");

  it("has no inline scripts, so the policy needs no 'unsafe-inline' for scripts", () => {
    const scripts = html.match(/<script\b[^>]*>/gi) ?? [];
    expect(scripts.length).toBeGreaterThan(0);
    for (const tag of scripts) {
      expect(tag).toMatch(/\ssrc="\/[^"]+"/);
    }
    expect(html).not.toMatch(/\son[a-z]+\s*=/i);
    for (const [, src] of html.matchAll(/<script\b[^>]*\ssrc="\/([^"]+)"/gi)) {
      expect(fs.existsSync(path.join(root, "public", src))).toBe(true);
    }
  });

  it("links an apple-touch-icon that exists and is 180x180", () => {
    const href = html.match(/<link rel="apple-touch-icon" href="\/([^"]+)"/)?.[1];
    expect(href).toBeDefined();
    expect(pngSize(`public/${href}`)).toEqual({ width: 180, height: 180 });
  });
});

describe("home-screen script (public/standalone.js)", () => {
  function runStandaloneScript({ standalone }: { standalone: boolean }) {
    const attributes: Record<string, string> = {};
    const viewport = {
      content: "width=device-width, initial-scale=1",
      getAttribute() {
        return this.content;
      },
      setAttribute(_name: string, value: string) {
        this.content = value;
      },
    };
    const context = {
      window: {
        navigator: { standalone },
        matchMedia: () => ({ matches: false }),
      },
      document: {
        documentElement: {
          setAttribute: (name: string, value: string) => {
            attributes[name] = value;
          },
        },
        querySelector: () => viewport,
      },
    };
    vm.runInNewContext(readText("public/standalone.js"), context);
    return { attributes, viewport: viewport.content };
  }

  it("draws under the home indicator when opened from the home screen", () => {
    const result = runStandaloneScript({ standalone: true });
    expect(result.attributes).toEqual({ "data-standalone": "" });
    expect(result.viewport).toBe("width=device-width, initial-scale=1, viewport-fit=cover");
  });

  it("changes nothing in a normal browser tab", () => {
    const result = runStandaloneScript({ standalone: false });
    expect(result.attributes).toEqual({});
    expect(result.viewport).toBe("width=device-width, initial-scale=1");
  });
});

describe("PWA manifest (public/manifest.json)", () => {
  const manifest = JSON.parse(readText("public/manifest.json")) as {
    icons?: { src: string; sizes: string; type: string }[];
  };

  it("lists 192px and 512px PNG icons that exist at their stated size", () => {
    const icons = manifest.icons ?? [];
    expect(icons.map((icon) => icon.sizes).sort()).toEqual(["192x192", "512x512"]);
    for (const icon of icons) {
      expect(icon.type).toBe("image/png");
      expect(icon.src.startsWith("/")).toBe(true);
      const [width, height] = icon.sizes.split("x").map(Number);
      expect(pngSize(`public${icon.src}`)).toEqual({ width, height });
    }
  });
});

describe("Android APK workflow (.github/workflows/build-android-apk.yml)", () => {
  const source = readText(".github/workflows/build-android-apk.yml");
  const workflow = parseYaml(source) as {
    on: { push: { paths: string[] } };
    jobs: Record<string, { env: Record<string, string>; steps: { name?: string; uses?: string; run?: string }[] }>;
  };
  const job = workflow.jobs["build-apk"];

  it("pins every action to a full commit hash", () => {
    const uses = job.steps.map((step) => step.uses).filter((value): value is string => Boolean(value));
    expect(uses.length).toBeGreaterThan(0);
    for (const value of uses) {
      expect(value).toMatch(/^[\w.-]+\/[\w.-]+@[0-9a-f]{40}$/);
    }
    // the version name stays readable next to each hash
    for (const line of source.split("\n").filter((text) => /^\s*uses:/.test(text))) {
      expect(line).toMatch(/# v\d+\.\d+\.\d+$/);
    }
  });

  it("runs one fixed EAS CLI version", () => {
    expect(job.env.EAS_CLI_VERSION).toMatch(/^\d+\.\d+\.\d+$/);
    const easCalls = job.steps.flatMap((step) => (step.run ?? "").split("\n")).filter((line) => line.includes("eas-cli"));
    expect(easCalls.length).toBeGreaterThan(0);
    for (const line of easCalls) {
      expect(line).toContain('"eas-cli@${EAS_CLI_VERSION}"');
    }
  });

  it("builds on the runner itself, not in the EAS cloud", () => {
    const builds = job.steps.flatMap((step) => (step.run ?? "").split("\n")).filter((line) => /eas-cli.* build /.test(line));
    expect(builds).toHaveLength(1);
    expect(builds[0]).toContain(" --local ");
  });

  it("checks the signer and the versionCode against the last release before publishing", () => {
    const check = job.steps.findIndex((step) => /apksigner/.test(step.run ?? "") && /versionCode/.test(step.run ?? ""));
    const publish = job.steps.findIndex((step) => (step.run ?? "").includes("gh release create"));
    expect(check).toBeGreaterThan(-1);
    expect(publish).toBeGreaterThan(check);
  });

  it("writes credentials.json with a JSON tool, not by pasting secrets into a heredoc", () => {
    const step = job.steps.find((candidate) => (candidate.run ?? "").includes("credentials.json"));
    expect(step?.run).toContain("jq -n");
    expect(step?.run).not.toMatch(/<<\s*'?EOF/);
    expect(step?.run).not.toMatch(/"\$ANDROID_(KEYSTORE|KEY)_PASSWORD"\s*,?\s*$/m);
  });

  it("rebuilds when anything that goes into the APK changes", () => {
    const paths = workflow.on.push.paths;
    for (const required of ["app/**", "src/**", "modules/**", "assets/**", "public/**", "app.json", "app.config.js", "eas.json", "package.json", "package-lock.json"]) {
      expect(paths).toContain(required);
    }
    for (const file of paths.filter((entry) => !entry.includes("*"))) {
      expect(fs.existsSync(path.join(root, file))).toBe(true);
    }
  });
});
