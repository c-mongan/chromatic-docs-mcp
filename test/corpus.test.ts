import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import {
  SearchIndex,
  allowedUrl,
  atomicJson,
  chromaticIndex,
  fetchText,
  htmlToMarkdown,
  loadCorpus,
  refresh,
  sitemapUrls,
  sourcesNeedingRefresh,
  status,
  storybookIndex,
  type Corpus,
  type Page,
} from "../src/corpus.js";

const html = `<html><main><h1>Configuration reference</h1><script>bad()</script><nav>Sidebar noise</nav>
<h2>Options</h2><h3>Only changed</h3><p>Option: <code>onlyChanged</code></p>
<pre><code>const example = { onlyChanged: true };</code></pre>
<table><thead><tr><th>Default</th><th>Type</th></tr></thead><tbody><tr><td>false</td><td>boolean</td></tr></tbody></table></main></html>`;
const chromatic =
  "- [Configuration](https://chromatic.com/docs/llms/configure.txt): options";
const storybook =
  "Current version: Version 10.6 (10.6)\n## Docs Pages\n- /docs/writing-stories/args\n";
const page = (id: string, text: string, title = "Options"): Page => ({
  id,
  text,
  title,
  source: "chromatic",
  version: "live",
  url: "https://www.chromatic.com/docs/configure",
  fetchedFrom: "https://www.chromatic.com/docs/configure",
  fetchedAt: new Date().toISOString(),
  sha256: "fixture",
});
const corpus = (pages: Page[]): Corpus => ({
  schemaVersion: 1,
  pages,
  reports: [],
});

test("only official HTTPS doc URLs are accepted, including redirected targets", () => {
  assert.equal(
    allowedUrl("https://chromatic.com/docs/cli").hostname,
    "chromatic.com",
  );
  for (const url of [
    "http://chromatic.com/docs",
    "https://chromatic.com.evil.test/docs",
    "https://localhost/docs",
    "https://chromatic.com:444/docs",
    "https://user:pass@chromatic.com/docs",
    "https://chromatic.com/blog",
    "https://chromatic.com/docs/../../private",
  ])
    assert.throws(() => allowedUrl(url));
});

test("official indexes are parsed and deduplicated without unrelated examples", () => {
  assert.deepEqual(chromaticIndex(`${chromatic}\n${chromatic}`), [
    "https://www.chromatic.com/docs/configure",
  ]);
  assert.deepEqual(storybookIndex(storybook), {
    urls: ["https://storybook.js.org/docs/writing-stories/args"],
    version: "Version 10.6 (10.6)",
  });
  assert.throws(() => storybookIndex("No version"));
  assert.throws(() => chromaticIndex("Empty"));
  assert.deepEqual(
    sitemapUrls(
      "<urlset><url><loc>https://chromatic.com/docs/api</loc></url></urlset>",
    ),
    ["https://chromatic.com/docs/api"],
  );
});

test("rendered reference conversion retains generated options, code and tables, not navigation", () => {
  const text = htmlToMarkdown(html);
  assert.match(text, /onlyChanged/);
  assert.match(text, /```[\s\S]*const example/);
  assert.match(text, /\| Default \| Type \|/);
  assert.doesNotMatch(text, /bad\(\)|Sidebar noise/);
  assert.throws(() => htmlToMarkdown("<html>error</html>"));
});

test("ranked retrieval finds identifiers and returns cited paginated source", () => {
  const index = new SearchIndex(
    corpus([
      page(
        "chromatic:configure",
        "# Options\n\nonlyChanged uses the dependency graph.\n```js\nconst a = true;\n```",
      ),
      page("chromatic:other", "# Other\n\nSomething unrelated.", "Other"),
    ]),
  );
  assert.equal(index.search("onlyChanged")[0]?.id, "chromatic:configure");
  assert.equal(
    index.search("only changed dependency")[0]?.id,
    "chromatic:configure",
  );
  assert.deepEqual(index.search("qzxvplmokn987654321"), []);
  assert.deepEqual(index.search("onlyChanged", "storybook"), []);
  const first = index.read("chromatic:configure", 1, 3);
  assert.equal(first.nextLine, 4);
  assert.match(index.read("chromatic:configure", 4, 10).text, /```js/);
  assert.throws(() => index.read("missing"));
  assert.throws(() => index.read("chromatic:configure", 99));
});

test("section search skips version boilerplate and exposes exact heading-aware source ranges", () => {
  const text = [
    "> **Version 10.6** — React / TypeScript",
    "> Version boilerplate should not be indexed.",
    "# Configuration[](#configuration)",
    "",
    "## Deployment[](#deployment)",
    "General setup.",
    "",
    "### Exit zero[](#exitzero)",
    "exitZeroOnChanges exits successfully without accepting changes.",
    "",
    "### Acceptance",
    "autoAcceptChanges accepts changes automatically.",
  ].join("\n");
  const index = new SearchIndex(corpus([page("chromatic:configure", text)]));
  const found = index.search("exitZeroOnChanges accepting changes")[0]!;
  assert.equal(found.sectionId, "exitzero");
  assert.equal(found.heading, "Exit zero");
  assert.deepEqual(found.headingPath, [
    "Configuration",
    "Deployment",
    "Exit zero",
  ]);
  assert.match(found.excerpt, /exitZeroOnChanges/);
  assert.doesNotMatch(found.excerpt, /Version boilerplate|autoAcceptChanges/);
  assert.equal(
    found.excerpt,
    text
      .split("\n")
      .slice(found.startLine - 1, found.endLine)
      .join("\n"),
  );
  const section = index.read(found.id, undefined, 200, found.sectionId);
  assert.equal(section.startLine, 8);
  assert.equal(section.nextLine, null);
  assert.doesNotMatch(section.text, /autoAcceptChanges/);
  const parent = index.read(found.id, undefined, 200, "deployment");
  assert.match(parent.text, /autoAcceptChanges/);
  assert.equal(index.read(found.id).sections.length, 4);
});

test("section directories ignore fenced example headings and disambiguate duplicate names", () => {
  const index = new SearchIndex(
    corpus([
      page(
        "chromatic:configure",
        [
          "# Guide",
          "## Example",
          "```md",
          "# Not a section",
          "~~~",
          "```js",
          "# Still not a section",
          "```",
          "Content.",
          "## Example",
          "Second content.",
          "### Details",
          "Last detail.",
          "## example-2",
          "Explicitly suffixed heading.",
        ].join("\n"),
      ),
    ]),
  );
  const directory = index.read("chromatic:configure").sections;
  assert.deepEqual(
    directory.map((item) => item.id),
    ["guide", "example", "example-2", "details", "example-2-2"],
  );
  assert.throws(
    () => index.read("chromatic:configure", undefined, 200, "Example"),
    /ambiguous/,
  );
  assert.throws(
    () => index.read("chromatic:configure", undefined, 200, "missing"),
    /missing/,
  );
  const first = index.read("chromatic:configure", undefined, 2, "example-2");
  assert.equal(first.nextLine, 12);
  const second = index.read(
    "chromatic:configure",
    first.nextLine!,
    200,
    "example-2",
  );
  assert.match(second.text, /Last detail/);
  assert.equal(second.nextLine, null);
  assert.throws(
    () => index.read("chromatic:configure", 1, 200, "example-2"),
    /startLine/,
  );
});

test("documents without Markdown headings remain searchable and fully readable", () => {
  const text =
    "A plain-text guide to environmentFingerprint and snapshot stability.";
  const index = new SearchIndex(corpus([page("chromatic:plain", text)]));
  const found = index.search("environmentFingerprint")[0]!;
  assert.equal(found.id, "chromatic:plain");
  assert.equal(
    index.read(found.id, undefined, 200, found.sectionId).text,
    text,
  );
});

test("catalogue pagination discovers every document and detects a changed snapshot", () => {
  const data = corpus([
    page("chromatic:z", "# Last\n\nLast page."),
    page("chromatic:a", "# First\n\nFirst page."),
    { ...page("storybook:m", "# Middle\n\nMiddle page."), source: "storybook" },
  ]);
  const index = new SearchIndex(data);
  const first = index.list(undefined, 0, 2);
  assert.deepEqual(
    first.documents.map((document) => document.id),
    ["chromatic:a", "chromatic:z"],
  );
  assert.equal(first.nextOffset, 2);
  assert.equal(first.total, 3);
  assert.ok(first.documents.every((document) => !("text" in document)));
  const last = index.list(undefined, first.nextOffset!, 2, first.revision);
  assert.deepEqual(
    last.documents.map((document) => document.id),
    ["storybook:m"],
  );
  assert.equal(last.nextOffset, null);
  assert.deepEqual(
    index.list("storybook").documents.map((document) => document.id),
    ["storybook:m"],
  );
  assert.deepEqual(index.list(undefined, 3).documents, []);
  assert.throws(() => index.list(undefined, 4), /offset/);
  const changed = new SearchIndex({
    ...data,
    pages: data.pages.map((document) => ({ ...document, sha256: "changed" })),
  });
  assert.throws(() => changed.list(undefined, 2, 2, first.revision), /changed/);
  assert.throws(
    () => changed.read("chromatic:a", 1, 200, undefined, first.revision),
    /changed/,
  );
});

test("byte-bounded catalogue pages never hide entries behind client truncation", () => {
  const data = corpus(
    Array.from({ length: 75 }, (_, number) =>
      page(
        `chromatic:guide-${number}`,
        "# Guide\n\nBody.",
        "Long title " + "x".repeat(100),
      ),
    ),
  );
  data.reports.push({
    source: "chromatic",
    version: "live",
    discovered: 75,
    refreshed: 0,
    failed: Array.from({ length: 300 }, (_, number) => ({
      url: `https://www.chromatic.com/docs/unavailable-${number}`,
      error: "Upstream request failed; last-good page retained.",
    })),
    discoveryErrors: [],
    startedAt: new Date().toISOString(),
    finishedAt: new Date().toISOString(),
  });
  const index = new SearchIndex(data);
  const ids: string[] = [];
  let offset = 0;
  do {
    const result = index.list(undefined, offset, 100);
    assert.equal(result.coverage.sources[0]?.complete, false);
    assert.ok(Buffer.byteLength(JSON.stringify(result)) <= 16_000);
    assert.ok(result.documents.length < 75);
    ids.push(...result.documents.map((document) => document.id));
    if (result.nextOffset === null) break;
    assert.ok(result.nextOffset > offset);
    offset = result.nextOffset;
  } while (offset < 75);
  assert.equal(ids.length, 75);
  assert.equal(new Set(ids).size, 75);
});

test("byte-bounded document pagination preserves Unicode, escaped text and final newlines", () => {
  const text =
    "# Guide\n\n" +
    Array.from(
      { length: 200 },
      (_, number) => `${number}: "quoted" \\escaped ${"é字".repeat(90)}`,
    ).join("\n") +
    "\n";
  const index = new SearchIndex(corpus([page("chromatic:large", text)]));
  const parts: string[] = [];
  let startLine = 1;
  let calls = 0;
  do {
    const result = index.read("chromatic:large", startLine, 200);
    calls++;
    assert.ok(Buffer.byteLength(JSON.stringify(result)) <= 16_000);
    parts.push(result.text);
    if (result.nextLine === null) break;
    assert.ok(result.nextLine > startLine);
    startLine = result.nextLine;
  } while (startLine <= text.split("\n").length);
  assert.ok(calls > 2);
  assert.equal(parts.join("\n"), text);
});

test("refresh covers sitemap-only pages, preserves last-good failed pages and exposes errors", async () => {
  const cache = await mkdtemp(join(tmpdir(), "docs-mcp-test-"));
  try {
    let fail = false;
    const fetcher = async (url: string) => {
      if (url.endsWith("/llms.txt")) return chromatic;
      if (url.endsWith("/sitemap-index.xml"))
        return "<sitemapindex><sitemap><loc>https://chromatic.com/docs/sitemap-0.xml</loc></sitemap></sitemapindex>";
      if (url.endsWith("/sitemap-0.xml"))
        return "<urlset><url><loc>https://chromatic.com/docs/api</loc></url><url><loc>https://chromatic.com/docs/configure</loc></url></urlset>";
      if (fail && url.endsWith("/configure")) throw new Error("HTTP 503");
      return html;
    };
    const first = await refresh(["chromatic"], cache, fetcher);
    assert.equal(first.pages.length, 2);
    assert.equal(status(first).sources[0]?.complete, true);
    fail = true;
    const second = await refresh(["chromatic"], cache, fetcher);
    assert.equal(second.pages.length, 2);
    assert.equal(second.reports[0]?.failed[0]?.error, "HTTP 503");
    assert.equal(status(second).sources[0]?.complete, false);
    assert.equal(
      second.pages.find((item) => item.id === "chromatic:configure")?.fetchedAt,
      first.pages.find((item) => item.id === "chromatic:configure")?.fetchedAt,
    );
    assert.equal((await loadCorpus(cache)).pages.length, 2);
  } finally {
    await rm(cache, { recursive: true });
  }
});

test("discovery failure, stale content and corrupt caches cannot claim healthy coverage", async () => {
  const cache = await mkdtemp(join(tmpdir(), "docs-mcp-test-"));
  try {
    const failed = await refresh(["chromatic"], cache, async () => {
      throw new Error("offline");
    });
    assert.equal(status(failed).sources[0]?.complete, false);
    assert.match(failed.reports[0]?.discoveryErrors[0] ?? "", /offline/);
    const oldPage = {
      ...page("chromatic:configure", "# Old page"),
      fetchedAt: "2020-01-01T00:00:00.000Z",
    };
    assert.equal(status(corpus([oldPage])).sources[0]?.stale, 1);
    await writeFile(join(cache, "corpus.json"), "{}");
    await assert.rejects(loadCorpus(cache), /Cannot read documentation cache/);
  } finally {
    await rm(cache, { recursive: true });
  }
});

test("refresh serializes writers and rejects version-mismatched Storybook pages", async () => {
  const cache = await mkdtemp(join(tmpdir(), "docs-mcp-test-"));
  try {
    await writeFile(join(cache, "refresh.lock"), "another writer");
    await assert.rejects(
      refresh(["storybook"], cache),
      /Refresh lock unavailable/,
    );
    await rm(join(cache, "refresh.lock"));
    const result = await refresh(["storybook"], cache, async (url) =>
      url.endsWith("/llms.txt")
        ? storybook
        : "> **Version 9**\n# Args\nWrong version.",
    );
    assert.equal(result.pages.length, 0);
    assert.match(result.reports[0]?.failed[0]?.error ?? "", /version/);
    assert.match(
      await readFile(join(cache, "events.jsonl"), "utf8"),
      /"ok":false/,
    );
  } finally {
    await rm(cache, { recursive: true });
  }
});

test("an unexpectedly truncated upstream index cannot delete the last-good corpus", async () => {
  const cache = await mkdtemp(join(tmpdir(), "docs-mcp-test-"));
  try {
    const previous = corpus(
      Array.from({ length: 12 }, (_, index) => ({
        ...page(`storybook:page-${index}`, `# Existing page ${index}`),
        source: "storybook",
      })),
    );
    previous.reports = [
      {
        source: "storybook",
        version: "Version 10.6 (10.6)",
        discovered: 12,
        refreshed: 12,
        failed: [],
        discoveryErrors: [],
        startedAt: new Date().toISOString(),
        finishedAt: new Date().toISOString(),
      },
    ];
    await atomicJson(join(cache, "corpus.json"), previous);
    const result = await refresh(["storybook"], cache, async () => storybook);
    assert.equal(result.pages.length, 12);
    assert.match(
      result.reports[0]?.discoveryErrors[0] ?? "",
      /Discovery shrank/,
    );
    assert.equal(status(result).sources[1]?.complete, false);
    const retry = await refresh(["storybook"], cache, async () => storybook);
    assert.equal(retry.pages.length, 12);
    assert.match(
      retry.reports[0]?.discoveryErrors[0] ?? "",
      /Discovery shrank/,
    );
  } finally {
    await rm(cache, { recursive: true });
  }
});

test("all sitemap partitions are read before resolving exported canonical aliases", async () => {
  const cache = await mkdtemp(join(tmpdir(), "docs-mcp-test-"));
  try {
    const result = await refresh(["chromatic"], cache, async (url) => {
      if (url.endsWith("/llms.txt"))
        return `${chromatic}\n- [Why](https://chromatic.com/docs/llms/introduction.txt): intro`;
      if (url.endsWith("/sitemap-index.xml"))
        return "<sitemapindex><sitemap><loc>https://chromatic.com/docs/first.xml</loc></sitemap><sitemap><loc>https://chromatic.com/docs/second.xml</loc></sitemap></sitemapindex>";
      if (url.endsWith("/first.xml"))
        return "<urlset><url><loc>https://chromatic.com/docs</loc></url></urlset>";
      if (url.endsWith("/second.xml"))
        return "<urlset><url><loc>https://chromatic.com/docs/configure</loc></url></urlset>";
      if (url.endsWith("/introduction.txt"))
        return "URL: https://chromatic.com/docs\n# Why Chromatic?";
      if (url.endsWith(".txt"))
        throw new Error(
          "Unexpected export fetch before all sitemap partitions were read",
        );
      return html;
    });
    assert.equal(result.pages.length, 2);
    assert.equal(status(result).sources[0]?.complete, true);
    assert.ok(result.pages.some((item) => item.id === "chromatic:index"));
  } finally {
    await rm(cache, { recursive: true });
  }
});

test("valid HTML code examples are retained, but truncated page updates retain last-good content", async () => {
  const cache = await mkdtemp(join(tmpdir(), "docs-mcp-test-"));
  try {
    const good = `> **Version 10.6**\n# Args\n\n\`\`\`html\n<html lang="en">valid example</html>\n\`\`\`\n${"Documentation context. ".repeat(100)}`;
    const fetcher = async (url: string) =>
      url.endsWith("/llms.txt") ? storybook : good;
    const first = await refresh(["storybook"], cache, fetcher);
    assert.equal(status(first).sources[1]?.complete, true);
    const second = await refresh(["storybook"], cache, async (url) =>
      url.endsWith("/llms.txt")
        ? storybook
        : "> **Version 10.6**\n# Args\nTruncated body.",
    );
    assert.equal(second.pages[0]?.sha256, first.pages[0]?.sha256);
    assert.match(second.reports[0]?.failed[0]?.error ?? "", /shrank/);
  } finally {
    await rm(cache, { recursive: true });
  }
});

test("HTTP retrieval retries transient failures and rejects untrusted redirects", async (t) => {
  let calls = 0;
  const mocked = t.mock.method(globalThis, "fetch", async () => {
    calls++;
    return calls === 1
      ? new Response("busy", { status: 503, headers: { "retry-after": "0" } })
      : new Response("# Official document");
  });
  assert.equal(
    await fetchText("https://chromatic.com/docs/cli"),
    "# Official document",
  );
  assert.equal(calls, 2);
  mocked.mock.mockImplementation(
    async () =>
      new Response(null, {
        status: 302,
        headers: { location: "https://untrusted.test/docs" },
      }),
  );
  await assert.rejects(
    fetchText("https://chromatic.com/docs/cli"),
    /Not an allowed/,
  );
});

test("sources needing refresh are those that are empty or have a page older than a day", () => {
  const now = Date.parse("2026-01-02T12:00:00.000Z");
  const fresh = {
    ...page("chromatic:a", "# A"),
    fetchedAt: "2026-01-02T00:00:00.000Z",
  };
  const old = {
    ...page("chromatic:b", "# B"),
    fetchedAt: "2026-01-01T00:00:00.000Z",
  };
  const storybookPage = {
    ...fresh,
    id: "storybook:c",
    source: "storybook" as const,
  };
  assert.deepEqual(
    sourcesNeedingRefresh(corpus([fresh, storybookPage]), now),
    [],
  );
  assert.deepEqual(
    sourcesNeedingRefresh(corpus([fresh, old, storybookPage]), now),
    ["chromatic"],
  );
  assert.deepEqual(sourcesNeedingRefresh(corpus([fresh]), now), ["storybook"]);
  assert.deepEqual(sourcesNeedingRefresh(corpus([]), now), [
    "chromatic",
    "storybook",
  ]);
});

test("retired-feature pages rank below current pages unless the query asks for them", () => {
  const index = new SearchIndex(
    corpus([
      page(
        "chromatic:sunsetting-preserve-missing",
        "# Sunsetting preserve-missing\n\nUse onlyChanged with TurboSnap instead.",
        "Sunsetting preserve-missing",
      ),
      page(
        "chromatic:turbosnap/setup",
        "# Setup\n\nTurboSnap uses onlyChanged and the dependency graph to choose stories. " +
          "Configure it in CI. ".repeat(40),
        "Setup",
      ),
    ]),
  );
  assert.equal(
    index.search("TurboSnap onlyChanged")[0]?.id,
    "chromatic:turbosnap/setup",
  );
  assert.equal(
    index.search("legacy TurboSnap onlyChanged")[0]?.id,
    "chromatic:sunsetting-preserve-missing",
  );
});
