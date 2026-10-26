import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { atomicJson, type Corpus } from "../src/corpus.js";

test("real stdio MCP handshake, tool calls, validation, errors and diagnostics", async () => {
  const cache = await mkdtemp(join(tmpdir(), "docs-mcp-protocol-"));
  const fixture: Corpus = {
    schemaVersion: 1,
    reports: [],
    pages: [
      {
        id: "chromatic:configure",
        source: "chromatic",
        title: "Configuration reference",
        url: "https://www.chromatic.com/docs/configure",
        fetchedFrom: "https://www.chromatic.com/docs/configure",
        version: "live",
        fetchedAt: new Date().toISOString(),
        sha256: "fixture",
        text: "# Configuration reference\n\nonlyChanged enables TurboSnap.\n\n```js\nconst onlyChanged = true;\n```",
      },
    ],
  };
  await atomicJson(join(cache, "corpus.json"), fixture);
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [fileURLToPath(new URL("../src/server.js", import.meta.url))],
    env: { DOCS_MCP_CACHE: cache },
    stderr: "pipe",
  });
  let stderr = "";
  transport.stderr?.on("data", (data: Buffer) => {
    stderr += data.toString();
  });
  const client = new Client({ name: "docs-mcp-test", version: "1.0" });
  try {
    await client.connect(transport);
    const tools = await client.listTools();
    assert.deepEqual(tools.tools.map((tool) => tool.name).sort(), [
      "docs_status",
      "read_doc",
      "refresh_docs",
      "search_docs",
    ]);
    assert.equal(
      tools.tools.find((tool) => tool.name === "search_docs")?.annotations
        ?.readOnlyHint,
      true,
    );
    const search = await client.callTool({
      name: "search_docs",
      arguments: { query: "onlyChanged" },
    });
    assert.equal(search.isError, undefined);
    assert.match(JSON.stringify(search), /chromatic:configure/);
    const read = await client.callTool({
      name: "read_doc",
      arguments: { id: "chromatic:configure" },
    });
    assert.match(JSON.stringify(read), /const onlyChanged/);
    const section = await client.callTool({
      name: "read_doc",
      arguments: {
        id: "chromatic:configure",
        sectionId: "configuration-reference",
        lineCount: 2,
      },
    });
    assert.equal(section.isError, undefined);
    assert.ok(Array.isArray(section.content));
    const sectionContent = section.content[0];
    assert.equal(sectionContent?.type, "text");
    assert.equal(typeof sectionContent?.text, "string");
    const sectionData = JSON.parse(sectionContent.text);
    assert.equal(sectionData.section.id, "configuration-reference");
    assert.ok(Array.isArray(sectionData.sections));
    const wrongSection = await client.callTool({
      name: "read_doc",
      arguments: { id: "chromatic:configure", sectionId: "missing" },
    });
    assert.equal(wrongSection.isError, true);
    const missing = await client.callTool({
      name: "read_doc",
      arguments: { id: "missing" },
    });
    assert.equal(missing.isError, true);
    const invalid = await client.callTool({
      name: "read_doc",
      arguments: { id: "chromatic:configure", startLine: 0 },
    });
    assert.equal(invalid.isError, true);
    const status = await client.callTool({
      name: "docs_status",
      arguments: {},
    });
    assert.match(JSON.stringify(status), /observability/);
    assert.match(stderr, /"operation":"search_docs"/);
    assert.doesNotMatch(stderr, /"query"/);
    // Clients must notice external refreshes without restarting the MCP process.
    fixture.pages[0]!.text += "\nUpdated external cache.";
    fixture.reports = [
      {
        source: "chromatic",
        version: "live",
        discovered: 1,
        refreshed: 1,
        startedAt: new Date().toISOString(),
        finishedAt: new Date().toISOString(),
        failed: [],
        discoveryErrors: [],
      },
    ];
    await atomicJson(join(cache, "corpus.json"), fixture);
    const updated = await client.callTool({
      name: "read_doc",
      arguments: { id: "chromatic:configure" },
    });
    assert.match(JSON.stringify(updated), /Updated external cache/);
  } finally {
    await client.close();
    await rm(cache, { recursive: true });
  }
});
