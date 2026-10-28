import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn, execFile } from "node:child_process";
import { once } from "node:events";
import { promisify } from "node:util";
import {
  mkdtemp,
  mkdir,
  readFile,
  rm,
  utimes,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import { createHash } from "node:crypto";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { atomicJson, refresh, status, type Corpus } from "../src/corpus.js";

const execute = promisify(execFile);
const serverPath = fileURLToPath(new URL("../src/server.js", import.meta.url));
const storybook =
  "Current version: Version 10.6 (10.6)\n- /docs/writing-stories/args\n";
const fetcher = async (url: string) =>
  url.endsWith("/llms.txt")
    ? storybook
    : "> **Version 10.6** — **React** / **TypeScript**\n# Args\nArguments control component rendering.";
function fixture(): Corpus {
  return {
    schemaVersion: 1,
    reports: [],
    pages: (["chromatic", "storybook"] as const).map((source) => {
      const text =
        "# Regression fixture\nexitZeroOnChanges CLI configuration default args story component global";
      return {
        id: `${source}:regression-fixture`,
        source,
        title: "Regression fixture",
        url: `https://${source === "chromatic" ? "www.chromatic.com" : "storybook.js.org"}/docs/fixture`,
        fetchedFrom: "https://storybook.js.org/docs/fixture",
        version: source === "chromatic" ? "live" : "Version 10.6 (10.6)",
        fetchedAt: new Date().toISOString(),
        sha256: createHash("sha256").update(text).digest("hex"),
        text,
      };
    }),
  };
}

test(
  "refresh recovers an expired lock after its writer is killed, but rejects a live writer",
  { timeout: 20000 },
  async () => {
    const cache = await mkdtemp(join(tmpdir(), "docs-lock-regression-"));
    const moduleUrl = new URL("../src/corpus.js", import.meta.url).href;
    const child = spawn(
      process.execPath,
      [
        "--input-type=module",
        "-e",
        `import {refresh} from ${JSON.stringify(moduleUrl)}; await refresh(['storybook'],process.env.DOCS_MCP_CACHE,async()=>{process.send('locked'); await new Promise(()=>setInterval(()=>{},1000));});`,
      ],
      {
        env: { ...process.env, DOCS_MCP_CACHE: cache },
        stdio: ["ignore", "ignore", "pipe", "ipc"],
      },
    );
    child.stderr?.resume();
    try {
      await once(child, "message");
      await delay(11_000); // Longer than the lease; the active writer must renew it.
      await assert.rejects(
        refresh(["storybook"], cache, fetcher),
        /Refresh lock unavailable/,
      );
      const exited = once(child, "exit");
      child.kill("SIGKILL");
      await exited;
      // Simulate the recovery window after a crash without making this test sleep.
      const expired = new Date(Date.now() - 60_000);
      await utimes(join(cache, "refresh.lock"), expired, expired);
      const recovered = await refresh(["storybook"], cache, fetcher);
      assert.equal(status(recovered).sources[1]?.complete, true);
      assert.equal(recovered.pages[0]?.id, "storybook:writing-stories/args");
      // Successful completion must release ownership for the next refresh.
      assert.equal(
        status(await refresh(["storybook"], cache, fetcher)).sources[1]
          ?.complete,
        true,
      );
    } finally {
      if (child.exitCode === null && child.signalCode === null) {
        const exited = once(child, "exit");
        child.kill("SIGKILL");
        await exited;
      }
      await rm(cache, { recursive: true, force: true });
    }
  },
);

test("smoke uses the selected custom cache in its child server", async () => {
  const cache = await mkdtemp(join(tmpdir(), "docs-smoke-regression-"));
  try {
    await atomicJson(join(cache, "corpus.json"), fixture());
    await execute(
      process.execPath,
      [fileURLToPath(new URL("../src/smoke.js", import.meta.url))],
      { env: { ...process.env, DOCS_MCP_CACHE: cache }, timeout: 15000 },
    );
    const report = JSON.parse(
      await readFile(join(cache, "smoke.json"), "utf8"),
    );
    assert.deepEqual(
      report.results.map((item: { id: string }) => item.id),
      ["chromatic:regression-fixture", "storybook:regression-fixture"],
    );
  } finally {
    await rm(cache, { recursive: true, force: true });
  }
});

test("MCP preserves successful results and original errors when the event log cannot be written", async () => {
  const cache = await mkdtemp(join(tmpdir(), "docs-logging-regression-"));
  await atomicJson(join(cache, "corpus.json"), fixture());
  await mkdir(join(cache, "events.jsonl"));
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [serverPath],
    env: { DOCS_MCP_CACHE: cache },
    stderr: "pipe",
  });
  let stderr = "";
  transport.stderr?.on("data", (chunk: Buffer) => {
    stderr += chunk.toString();
  });
  const client = new Client({ name: "logging-regression", version: "1" });
  try {
    await client.connect(transport);
    const search = await client.callTool({
      name: "search_docs",
      arguments: { query: "args" },
    });
    assert.equal(search.isError, undefined);
    assert.match(JSON.stringify(search), /regression-fixture/);
    const missing = await client.callTool({
      name: "read_doc",
      arguments: { id: "missing" },
    });
    assert.equal(missing.isError, true);
    assert.match(JSON.stringify(missing), /Unknown document id/);
    assert.doesNotMatch(JSON.stringify(missing), /EISDIR/);
    assert.match(stderr, /Event log write failed/);
  } finally {
    await client.close();
    await rm(cache, { recursive: true, force: true });
  }
});

test("a completed refresh is successful even when its event log cannot be written", async () => {
  const cache = await mkdtemp(join(tmpdir(), "docs-refresh-log-regression-"));
  try {
    await mkdir(join(cache, "events.jsonl"));
    const result = await refresh(["storybook"], cache, fetcher);
    assert.equal(status(result).sources[1]?.complete, true);
    assert.equal(
      JSON.parse(await readFile(join(cache, "corpus.json"), "utf8")).pages
        .length,
      1,
    );
  } finally {
    await rm(cache, { recursive: true, force: true });
  }
});

test("access audit reads the same custom cache as its parent", async () => {
  const cache = await mkdtemp(join(tmpdir(), "docs-audit-regression-"));
  try {
    const corpus = fixture();
    corpus.reports = corpus.pages.map((page) => ({
      source: page.source,
      version: page.version,
      discovered: 1,
      refreshed: 1,
      failed: [],
      discoveryErrors: [],
      startedAt: page.fetchedAt,
      finishedAt: page.fetchedAt,
    }));
    await atomicJson(join(cache, "corpus.json"), corpus);
    const hook = join(cache, "discovery-fixture.mjs");
    // Only external discovery is replaced. Catalogue and reads use the real MCP process.
    const replies = {
      "https://www.chromatic.com/docs/llms.txt":
        "- [Fixture](https://www.chromatic.com/docs/llms/fixture.txt)",
      "https://www.chromatic.com/docs/sitemap-index.xml":
        "<sitemapindex><sitemap><loc>https://www.chromatic.com/docs/sitemap-0.xml</loc></sitemap></sitemapindex>",
      "https://www.chromatic.com/docs/sitemap-0.xml":
        "<urlset><url><loc>https://www.chromatic.com/docs/fixture</loc></url></urlset>",
      "https://storybook.js.org/llms.txt":
        "Current version: Version 10.6 (10.6)\n- /docs/fixture\n",
    };
    await writeFile(
      hook,
      `const replies = ${JSON.stringify(replies)}; globalThis.fetch = async (url) => { if (!(String(url) in replies)) throw Error('Unexpected request: '+url); return new Response(replies[String(url)]); };`,
    );
    await execute(
      process.execPath,
      [
        "--import",
        hook,
        fileURLToPath(new URL("../src/audit.js", import.meta.url)),
      ],
      { env: { ...process.env, DOCS_MCP_CACHE: cache }, timeout: 15000 },
    );
    const report = JSON.parse(
      await readFile(join(cache, "access-audit.json"), "utf8"),
    );
    assert.equal(report.pass, true);
    assert.equal(report.pagesChecked, 2);
    assert.equal(report.sectionsChecked, 2);
  } finally {
    await rm(cache, { recursive: true, force: true });
  }
});
