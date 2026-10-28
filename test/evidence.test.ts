import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { plainText, sectionAnchors } from "../src/evidence-text.js";
import { SearchIndex, type Page } from "../src/corpus.js";
import { selectEvidence } from "../src/capture.js";
const page: Page = {
  id: "chromatic:configure",
  source: "chromatic",
  url: "https://www.chromatic.com/docs/configure",
  fetchedFrom: "https://www.chromatic.com/docs/configure",
  title: "Config",
  version: "live",
  fetchedAt: new Date().toISOString(),
  sha256: "source-hash",
  text: "# Config\n\n## Acceptance\n\nexitZeroOnChanges does not accept visual changes.\n\nUse manual review when needed.",
  anchors: { "actual-acceptance-anchor": "Acceptance" },
  anchorsCheckedAt: new Date().toISOString(),
};
const index = new SearchIndex({ schemaVersion: 1, reports: [], pages: [page] });
test("default search and read include exact excerpt hashes and verified real section links", () => {
  const hit = index.search("exitZeroOnChanges")[0]!;
  assert.equal(
    hit.sectionUrl,
    "https://www.chromatic.com/docs/configure#actual-acceptance-anchor",
  );
  assert.equal(hit.linkStatus, "verified");
  assert.equal(
    hit.excerpt,
    page.text
      .split("\n")
      .slice(hit.startLine - 1, hit.endLine)
      .join("\n"),
  );
  assert.equal(
    hit.excerptSha256,
    createHash("sha256").update(hit.excerpt).digest("hex"),
  );
  const read = index.read(page.id, 5, 1, undefined, index.revision);
  assert.equal(read.text, "exitZeroOnChanges does not accept visual changes.");
  assert.equal(read.sectionUrl, hit.sectionUrl);
});
test("missing and ambiguous anchors never manufacture a section URL", () => {
  for (const anchors of [
    undefined,
    { first: "Acceptance", second: "Acceptance" },
  ]) {
    const other = new SearchIndex({
      schemaVersion: 1,
      reports: [],
      pages: [{ ...page, anchors }],
    });
    assert.equal(other.read(page.id, 5, 1).sectionUrl, null);
    assert.equal(other.read(page.id, 5, 1).linkStatus, "unverified");
  }
});
test("HTML anchors come from actual document headings, not navigation or derived slugs", () => {
  assert.deepEqual(
    sectionAnchors(
      '<nav><h2 id="fake">Fake</h2></nav><main><h2 id="real">Real <code>value</code></h2><h3>No anchor</h3></main>',
    ),
    { real: "Real value" },
  );
});
test("visible-text normalization retains code and identifier underscores", () => {
  assert.equal(
    plainText("**Use** [the docs](https://example.test) and `exit_zero`."),
    "Use the docs and exit_zero.",
  );
  assert.equal(
    plainText('```html\n<Button v-bind="args" />\n```'),
    '<Button v-bind="args" />',
  );
});
test("capture is bound to an existing source, revision and a narrow line range", () => {
  assert.equal(
    selectEvidence(index, {
      id: page.id,
      revision: index.revision,
      startLine: 5,
      endLine: 5,
    }).text,
    "exitZeroOnChanges does not accept visual changes.",
  );
  assert.throws(
    () =>
      selectEvidence(index, {
        id: page.id,
        revision: "0".repeat(64),
        startLine: 5,
        endLine: 5,
      }),
    /changed/,
  );
  assert.throws(
    () =>
      selectEvidence(index, {
        id: "https://evil.test",
        revision: index.revision,
        startLine: 5,
        endLine: 5,
      }),
    /Unknown/,
  );
  assert.throws(
    () =>
      selectEvidence(index, {
        id: page.id,
        revision: index.revision,
        startLine: 1,
        endLine: 90,
      }),
    /40/,
  );
  assert.throws(
    () =>
      selectEvidence(index, {
        id: page.id,
        revision: index.revision,
        startLine: 3,
        endLine: 3,
      }),
    /20/,
  );
});

import { plainExcerpt } from "../src/evidence-text.js";
import { captureUrl } from "../src/capture.js";
test("isolated table rows and code lines retain their actual visible text", () => {
  const table =
    "| Option | Type |\n| --- | --- |\n| [flag](#flag) | `glob \\| boolean` |";
  assert.equal(plainExcerpt(table, 3, 3), "flag glob | boolean");
  const code = '## Example\n\n```html\n<Button v-bind="args" />\n```';
  assert.equal(plainExcerpt(code, 4, 4), '<Button v-bind="args" />');
});
test("capture navigation rejects arbitrary hosts, credentials and non-document paths", () => {
  for (const url of [
    "https://localhost/docs",
    "https://storybook.js.org/blog",
    "http://chromatic.com/docs",
    "https://www.chromatic.com.evil.test/docs",
    "https://user:pass@chromatic.com/docs",
  ])
    assert.throws(() => captureUrl(url));
  assert.equal(
    captureUrl(
      "https://storybook.js.org/docs/writing-stories/args?renderer=vue#story-args",
    ).hostname,
    "storybook.js.org",
  );
});

import { refreshSectionLinks } from "../src/links.js";
import { atomicJson, loadCorpus } from "../src/corpus.js";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
test("link-only refresh preserves source text and age, uses variant URLs, and clears failed link claims", async () => {
  const cache = await mkdtemp(join(tmpdir(), "docs-links-"));
  try {
    const pages = [
      {
        ...page,
        id: "storybook:args",
        source: "storybook" as const,
        url: "https://storybook.js.org/docs/args?renderer=react&language=ts",
      },
      {
        ...page,
        id: "storybook:args@vue:js",
        source: "storybook" as const,
        url: "https://storybook.js.org/docs/args?renderer=vue&language=js",
      },
    ];
    await atomicJson(join(cache, "corpus.json"), {
      schemaVersion: 1,
      pages,
      reports: [],
    });
    const seen: string[] = [];
    const result = await refreshSectionLinks(cache, async (url) => {
      seen.push(url);
      if (url.includes("renderer=vue")) throw new Error("offline");
      return '<main><h2 id="new-anchor">Acceptance</h2></main>';
    });
    assert.equal(result.checked, 1);
    assert.equal(result.failed.length, 1);
    assert.equal(new Set(seen).size, 2);
    const next = await loadCorpus(cache);
    for (const p of next.pages) {
      assert.equal(p.text, page.text);
      assert.equal(p.fetchedAt, page.fetchedAt);
      assert.equal(p.sha256, page.sha256);
    }
    assert.equal(next.pages[0]?.anchors?.["new-anchor"], "Acceptance");
    assert.equal(next.pages[1]?.anchors, undefined);
  } finally {
    await rm(cache, { recursive: true });
  }
});
test("citation caches are scoped to the source snapshot and cannot retain removed anchors", () => {
  const original = new SearchIndex({
    schemaVersion: 1,
    reports: [],
    pages: [page],
  });
  assert.equal(original.read(page.id, 5, 1).linkStatus, "verified");
  const refreshed = new SearchIndex({
    schemaVersion: 1,
    reports: [],
    pages: [
      { ...page, anchors: {}, anchorsCheckedAt: new Date().toISOString() },
    ],
  });
  assert.equal(refreshed.read(page.id, 5, 1).sectionUrl, null);
  assert.equal(refreshed.read(page.id, 5, 1).linkStatus, "unverified");
  assert.equal(
    original.read(page.id, 5, 1).sectionUrl,
    "https://www.chromatic.com/docs/configure#actual-acceptance-anchor",
  );
});
