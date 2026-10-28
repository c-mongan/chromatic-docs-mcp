import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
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
      {
        id: "storybook:args",
        source: "storybook",
        title: "Args",
        url: "https://storybook.js.org/docs/args",
        fetchedFrom: "https://storybook.js.org/docs/args.md",
        version: "fixture",
        fetchedAt: new Date().toISOString(),
        sha256: "fixture",
        text: "# Args\n\nComponent inputs.",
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
    assert.equal(client.getServerVersion()?.version, "0.2.0");
    const tools = await client.listTools();
    assert.deepEqual(tools.tools.map((tool) => tool.name).sort(), [
      "capture_evidence",
      "docs_status",
      "get_guidance",
      "list_docs",
      "read_doc",
      "refresh_docs",
      "search_docs",
    ]);
    assert.ok(tools.tools.every((tool) => tool.outputSchema));
    const guidance = await client.callTool({
      name: "get_guidance",
      arguments: { question: "Did my private build pass?" },
    });
    assert.equal(guidance.isError, undefined);
    assert.equal(
      (guidance.structuredContent as Record<string, unknown>)?.status,
      "unsupported",
    );
    const listed = await client.callTool({
      name: "list_docs",
      arguments: { limit: 1 },
    });
    assert.ok(Array.isArray(listed.content));
    const catalogue = JSON.parse(listed.content[0].text);
    assert.deepEqual(listed.structuredContent, catalogue);
    assert.equal(catalogue.total, 2);
    assert.equal(catalogue.nextOffset, 1);
    assert.equal(catalogue.documents[0].id, "chromatic:configure");
    assert.equal(catalogue.documents[0].text, undefined);
    const finalPage = await client.callTool({
      name: "list_docs",
      arguments: { offset: 1, limit: 1, revision: catalogue.revision },
    });
    assert.ok(Array.isArray(finalPage.content));
    const finalCatalogue = JSON.parse(finalPage.content[0].text);
    assert.equal(finalCatalogue.nextOffset, null);
    assert.equal(finalCatalogue.documents[0].id, "storybook:args");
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
        revision: catalogue.revision,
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
    fixture.pages[0]!.sha256 = createHash("sha256")
      .update(fixture.pages[0]!.text)
      .digest("hex");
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
    const staleSnapshot = await client.callTool({
      name: "read_doc",
      arguments: { id: "chromatic:configure", revision: catalogue.revision },
    });
    assert.equal(staleSnapshot.isError, true);
    assert.match(JSON.stringify(staleSnapshot), /changed during pagination/);
  } finally {
    await client.close();
    await rm(cache, { recursive: true });
  }
});
