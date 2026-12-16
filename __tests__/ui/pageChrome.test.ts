import { applyPageChromeColor } from "../../src/ui/web/pageChrome";

describe("applyPageChromeColor", () => {
  it("paints the page background and every theme-color tag", () => {
    const metas = [{ content: "#F2F2F7" }, { content: "#000000" }].map((meta) => ({
      ...meta,
      setAttribute(name: string, value: string) {
        if (name === "content") {
          this.content = value;
        }
      },
    }));
    const doc = {
      documentElement: { style: { backgroundColor: "" } },
      body: { style: { backgroundColor: "" } },
      querySelectorAll: (selector: string) => (selector === 'meta[name="theme-color"]' ? metas : []),
    };

    applyPageChromeColor("#1C1C1E", doc as never);

    expect(doc.documentElement.style.backgroundColor).toBe("#1C1C1E");
    expect(doc.body.style.backgroundColor).toBe("#1C1C1E");
    expect(metas.map((meta) => meta.content)).toEqual(["#1C1C1E", "#1C1C1E"]);
  });

  it("does nothing where there is no page (the phone apps)", () => {
    expect(() => applyPageChromeColor("#000000", undefined)).not.toThrow();
  });
});
