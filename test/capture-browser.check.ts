import { test } from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { capturePage } from "../src/capture.js";

test("real browser captures a highlighted paragraph with heading and keeps an unannotated image", async () => {
  const browser = await chromium.launch({
    headless: true,
    chromiumSandbox: true,
  });
  try {
    const page = await browser.newPage({
      viewport: { width: 1100, height: 900 },
    });
    await page.setContent(
      '<main style="font:20px sans-serif;margin:40px;max-width:800px"><h2 id="acceptance">Acceptance</h2><p>exitZeroOnChanges does not accept visual changes. Review is still required.</p></main>',
    );
    const result = await capturePage(
      page,
      "exitZeroOnChanges does not accept visual changes.",
      "https://www.chromatic.com/docs/configure#acceptance",
    );
    assert.equal(result.status, "captured");
    assert.ok(result.image && result.original);
    assert.ok(!result.image.equals(result.original));
    assert.equal(result.anchor, "acceptance");
    assert.ok(result.clip!.height < 850);
    assert.equal(
      await page.locator("p").innerText(),
      "exitZeroOnChanges does not accept visual changes. Review is still required.",
    );
  } finally {
    await browser.close();
  }
});
test("changed, duplicate, missing and oversized live passages do not produce proof images", async () => {
  const browser = await chromium.launch({
    headless: true,
    chromiumSandbox: true,
  });
  try {
    const p = await browser.newPage();
    await p.setContent(
      '<main><h2 id="source">Source</h2><p>Original text has changed completely.</p></main>',
    );
    assert.equal(
      (await capturePage(p, "The cached passage is no longer here.", null))
        .status,
      "source_changed",
    );
    assert.equal(
      (
        await capturePage(
          p,
          "Original text has changed completely.",
          "https://www.chromatic.com/docs/configure#missing",
        )
      ).status,
      "source_changed",
    );
    await p.setContent(
      "<main><p>Identical text appears twice.</p><p>Identical text appears twice.</p></main>",
    );
    assert.equal(
      (await capturePage(p, "Identical text appears twice.", null)).status,
      "ambiguous",
    );
    await p.setContent(
      '<main><p style="height:1200px">This entire paragraph is too tall to capture.</p></main>',
    );
    assert.equal(
      (
        await capturePage(
          p,
          "This entire paragraph is too tall to capture.",
          null,
        )
      ).status,
      "too_large",
    );
  } finally {
    await browser.close();
  }
});
test("section scope disambiguates repeated text without selecting an unrelated occurrence", async () => {
  const b = await chromium.launch({ headless: true, chromiumSandbox: true });
  try {
    const p = await b.newPage({ viewport: { width: 1100, height: 900 } });
    await p.setContent(
      '<main><h2 id="one">One</h2><p>The same exact wording occurs here.</p><h2 id="two">Two</h2><p>The same exact wording occurs here.</p></main>',
    );
    assert.equal(
      (
        await capturePage(
          p,
          "The same exact wording occurs here.",
          "https://www.chromatic.com/docs/configure#two",
        )
      ).status,
      "captured",
    );
  } finally {
    await b.close();
  }
});
test("captures document coordinates correctly after a long page scroll", async () => {
  const b = await chromium.launch({ headless: true, chromiumSandbox: true });
  try {
    const p = await b.newPage({ viewport: { width: 1100, height: 900 } });
    await p.setContent(
      '<main style="font:20px sans-serif;margin:30px"><div style="height:4000px"></div><h2 id="target">Target section</h2><p>This complete source statement must remain visible.</p><div style="height:1000px"></div></main>',
    );
    const r = await capturePage(
      p,
      "This complete source statement must remain visible.",
      "https://www.chromatic.com/docs/configure#target",
    );
    assert.equal(r.status, "captured");
    assert.ok(r.clip!.y > 3000);
    assert.ok(r.image!.length > 1000);
  } finally {
    await b.close();
  }
});
test("a passage that changes during capture produces no proof image", async (t) => {
  const b = await chromium.launch({ headless: true, chromiumSandbox: true });
  try {
    const p = await b.newPage({ viewport: { width: 1100, height: 900 } });
    await p.setContent(
      "<main><p>This source statement was present before capture.</p></main>",
    );
    const screenshot = p.screenshot.bind(p);
    let calls = 0;
    t.mock.method(
      p,
      "screenshot",
      async (options: Parameters<typeof p.screenshot>[0]) => {
        calls++;
        if (calls === 2)
          await p.locator("p").evaluate((el) => {
            el.textContent = "The source changed during capture.";
          });
        return screenshot(options);
      },
    );
    const r = await capturePage(
      p,
      "This source statement was present before capture.",
      null,
    );
    assert.equal(r.status, "source_changed");
    assert.equal(r.image, undefined);
  } finally {
    await b.close();
  }
});
test("horizontally hidden source text cannot be claimed as visible evidence", async () => {
  const b = await chromium.launch({ headless: true, chromiumSandbox: true });
  try {
    const p = await b.newPage({ viewport: { width: 1100, height: 900 } });
    await p.setContent(
      '<main><pre style="width:120px;overflow:auto;white-space:pre">This selected line extends well beyond its narrow visible code container.</pre></main>',
    );
    const r = await capturePage(
      p,
      "This selected line extends well beyond its narrow visible code container.",
      null,
    );
    assert.equal(r.status, "too_large");
    assert.equal(r.image, undefined);
  } finally {
    await b.close();
  }
});
test("invisible copies do not count as visible matching passages", async () => {
  const b = await chromium.launch({ headless: true, chromiumSandbox: true });
  try {
    const p = await b.newPage({ viewport: { width: 1100, height: 900 } });
    await p.setContent(
      '<main><div style="opacity:0"><p>Only the visible copy should be evidence.</p></div><p>Only the visible copy should be evidence.</p></main>',
    );
    const r = await capturePage(
      p,
      "Only the visible copy should be evidence.",
      null,
    );
    assert.equal(r.status, "captured");
    assert.ok(r.image);
  } finally {
    await b.close();
  }
});

test("covered, vertically clipped and zero-scale text cannot produce proof images", async () => {
  const b = await chromium.launch({ headless: true, chromiumSandbox: true });
  try {
    const p = await b.newPage({ viewport: { width: 1100, height: 900 } });
    for (const [html, quote] of [
      [
        '<main><p>The source is fully hidden behind this overlay.</p></main><div style="position:fixed;inset:0;z-index:999999;background:white">Cover</div>',
        "The source is fully hidden behind this overlay.",
      ],
      [
        '<main><p>The source is covered by a pointer-transparent overlay.</p></main><div style="pointer-events:none;position:fixed;inset:0;z-index:999999;background:white">Cover</div>',
        "The source is covered by a pointer-transparent overlay.",
      ],
      [
        '<main><div style="height:20px;overflow:hidden"><p style="margin:0">First visible line.<br><br><br>The selected source is vertically clipped.</p></div></main>',
        "The selected source is vertically clipped.",
      ],
      [
        '<main><p style="transform:scale(0)">This source has a zero size transformation.</p></main>',
        "This source has a zero size transformation.",
      ],
    ]) {
      await p.setContent(html!);
      const r = await capturePage(p, quote!, null);
      assert.notEqual(r.status, "captured", quote);
      assert.equal(r.image, undefined);
    }
  } finally {
    await b.close();
  }
});

test("a narrow overlay hiding a negation is rejected", async () => {
  const b = await chromium.launch({ headless: true, chromiumSandbox: true });
  try {
    const p = await b.newPage({ viewport: { width: 1100, height: 900 } });
    await p.setContent(
      '<main><p style="font:24px sans-serif">This option does not accept visual changes automatically.</p></main>',
    );
    await p.locator("p").evaluate((el) => {
      const node = el.firstChild!;
      const offset = node.textContent!.indexOf("not");
      const r = document.createRange();
      r.setStart(node, offset);
      r.setEnd(node, offset + 3);
      const rect = r.getBoundingClientRect();
      const overlay = document.createElement("div");
      overlay.style.cssText = `position:absolute;left:${rect.left + scrollX}px;top:${rect.top + scrollY}px;width:${rect.width}px;height:${rect.height}px;background:white;pointer-events:none;z-index:99999`;
      document.body.append(overlay);
    });
    const r = await capturePage(
      p,
      "This option does not accept visual changes automatically.",
      null,
    );
    assert.equal(r.status, "unavailable");
    assert.equal(r.image, undefined);
  } finally {
    await b.close();
  }
});
test("a new overlay during capture is rejected even if source text stays the same", async (t) => {
  const b = await chromium.launch({ headless: true, chromiumSandbox: true });
  try {
    const p = await b.newPage({ viewport: { width: 1100, height: 900 } });
    await p.setContent(
      "<main><p>The text stays the same while an overlay covers it.</p></main>",
    );
    const screenshot = p.screenshot.bind(p);
    let calls = 0;
    t.mock.method(
      p,
      "screenshot",
      async (options: Parameters<typeof p.screenshot>[0]) => {
        calls++;
        if (calls === 2)
          await p.evaluate(() => {
            const el = document.createElement("div");
            el.style.cssText =
              "position:fixed;inset:0;background:white;z-index:9999";
            document.body.append(el);
          });
        return screenshot(options);
      },
    );
    const r = await capturePage(
      p,
      "The text stays the same while an overlay covers it.",
      null,
    );
    assert.equal(r.status, "unavailable");
    assert.equal(r.image, undefined);
  } finally {
    await b.close();
  }
});
test("highlighted ranges omit controls that were excluded from the source text match", async () => {
  const b = await chromium.launch({ headless: true, chromiumSandbox: true });
  try {
    const p = await b.newPage({ viewport: { width: 1100, height: 900 } });
    await p.setContent(
      "<main><p>The first source sentence.</p><button>Copy control</button><p>The second source sentence.</p></main>",
    );
    const r = await capturePage(
      p,
      "The first source sentence. The second source sentence.",
      null,
    );
    assert.equal(r.status, "captured");
    const highlighted = await p.evaluate(() =>
      Array.from(
        (
          CSS as unknown as { highlights: Map<string, Set<Range>> }
        ).highlights.get("docs-mcp-evidence")!,
      )
        .map((range) => range.toString())
        .join(" "),
    );
    assert.equal(
      highlighted,
      "The first source sentence. The second source sentence.",
    );
  } finally {
    await b.close();
  }
});
test("all selected blocks are checked, including a later block initially below the viewport", async () => {
  const b = await chromium.launch({ headless: true, chromiumSandbox: true });
  try {
    const p = await b.newPage({ viewport: { width: 1100, height: 900 } });
    const html =
      '<main><div style="height:4000px"></div><p>The first source statement.</p><div style="height:450px"></div><p id="last">The second source statement.</p><div style="height:1200px"></div></main>';
    await p.setContent(html);
    assert.equal(
      (
        await capturePage(
          p,
          "The first source statement. The second source statement.",
          null,
        )
      ).status,
      "captured",
    );
    await p.setContent(html);
    await p.locator("#last").evaluate((el) => {
      const r = el.getBoundingClientRect();
      const mask = document.createElement("div");
      mask.style.cssText = `position:absolute;left:${r.left + scrollX}px;top:${r.top + scrollY}px;width:${r.width}px;height:${r.height}px;z-index:9999;background:white`;
      document.body.append(mask);
    });
    const r = await capturePage(
      p,
      "The first source statement. The second source statement.",
      null,
    );
    assert.notEqual(r.status, "captured");
    assert.equal(r.image, undefined);
  } finally {
    await b.close();
  }
});
test("text that becomes transparent during capture is rejected", async (t) => {
  const b = await chromium.launch({ headless: true, chromiumSandbox: true });
  try {
    const p = await b.newPage({ viewport: { width: 1100, height: 900 } });
    await p.setContent(
      "<main><p>The text becomes transparent during capture.</p></main>",
    );
    const shot = p.screenshot.bind(p);
    let calls = 0;
    t.mock.method(
      p,
      "screenshot",
      async (options: Parameters<typeof p.screenshot>[0]) => {
        calls++;
        if (calls === 2)
          await p.locator("p").evaluate((el) => (el.style.opacity = "0"));
        return shot(options);
      },
    );
    const r = await capturePage(
      p,
      "The text becomes transparent during capture.",
      null,
    );
    assert.equal(r.status, "unavailable");
    assert.equal(r.image, undefined);
  } finally {
    await b.close();
  }
});
