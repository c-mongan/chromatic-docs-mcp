import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { CACHE, ROOT, atomicJson } from "./corpus.js";

const client = new Client({ name: "docs-evidence-end-to-end", version: "1.0" });
const env: Record<string, string> = { DOCS_MCP_CACHE: CACHE };
if (process.env.PLAYWRIGHT_BROWSERS_PATH)
  env.PLAYWRIGHT_BROWSERS_PATH = process.env.PLAYWRIGHT_BROWSERS_PATH;
const transport = new StdioClientTransport({
  command: process.execPath,
  args: [join(ROOT, "bin/chromatic-docs-mcp.mjs")],
  env,
  stderr: "pipe",
});
let stderr = "";
transport.stderr?.on("data", (chunk) => {
  stderr = (stderr + chunk.toString()).slice(-3000);
});
const evidence = [];
try {
  await client.connect(transport);
  const tools = (await client.listTools()).tools;
  assert.ok(
    tools.find((tool) => tool.name === "capture_evidence")?.outputSchema,
  );
  for (const target of [
    {
      id: "chromatic:configure",
      sectionId: "incompatible-option-combinations",
      phrase: "Both options prevent your CI",
    },
    {
      id: "storybook:writing-stories/args@vue:js",
      sectionId: "args-object",
      phrase: "The `args` object can be defined",
    },
    {
      id: "chromatic:playwright/targeted-snapshots",
      sectionId: undefined,
      phrase: "await takeSnapshot(page, testInfo);",
    },
    {
      id: "storybook:writing-stories/args@vue:js",
      sectionId: "story-args",
      phrase: "components: { Button },",
    },
  ]) {
    const result = await client.callTool({
      name: "read_doc",
      arguments: { id: target.id, sectionId: target.sectionId, lineCount: 100 },
    });
    assert.ok(!result.isError, JSON.stringify(result));
    const doc = result.structuredContent as {
      text: string;
      startLine: number;
      revision: string;
    };
    const offset = doc.text
      .split("\n")
      .findIndex((line) => line.includes(target.phrase));
    assert.ok(offset >= 0, `Missing selected passage in ${target.id}`);
    const line = doc.startLine + offset;
    const exact = await client.callTool({
      name: "read_doc",
      arguments: {
        id: target.id,
        startLine: line,
        lineCount: 1,
        revision: doc.revision,
      },
    });
    assert.ok(!exact.isError);
    const passage = exact.structuredContent as {
      text: string;
      excerptSha256: string;
      sectionUrl: string | null;
      linkStatus: string;
    };
    assert.equal(
      passage.excerptSha256,
      createHash("sha256").update(passage.text).digest("hex"),
    );
    assert.equal(passage.linkStatus, "verified", target.id);
    const captured = await client.callTool(
      {
        name: "capture_evidence",
        arguments: {
          id: target.id,
          revision: doc.revision,
          startLine: line,
          endLine: line,
          sectionId: target.sectionId,
        },
      },
      undefined,
      { timeout: 60000 },
    );
    assert.ok(!captured.isError, JSON.stringify(captured));
    const meta = captured.structuredContent as Record<string, unknown>;
    assert.equal(meta.status, "captured", JSON.stringify(meta));
    const images = (
      captured.content as { type: string; data?: string; mimeType?: string }[]
    ).filter((item) => item.type === "image");
    assert.equal(images.length, 1);
    assert.equal(images[0]!.mimeType, "image/png");
    const png = Buffer.from(images[0]!.data!, "base64");
    assert.equal(
      createHash("sha256").update(png).digest("hex"),
      meta.imageSha256,
    );
    assert.ok(png.length <= 1500000);
    assert.equal(meta.excerpt, passage.text);
    assert.equal(meta.revision, doc.revision);
    evidence.push(meta);
  }
  const invalid = await client.callTool({
    name: "capture_evidence",
    arguments: {
      id: "chromatic:configure",
      revision: "0".repeat(64),
      startLine: 5,
      endLine: 5,
    },
  });
  assert.equal(invalid.isError, true);
  assert.ok(
    !(invalid.content as { type: string }[]).some(
      (item) => item.type === "image",
    ),
  );
  const summary = {
    at: new Date().toISOString(),
    pass: true,
    protocol:
      "Real MCP stdio; exact read_doc excerpt, verified heading link, live browser capture and inline PNG digest checked.",
    tools: tools.map((tool) => tool.name),
    captures: evidence,
    staleRevisionRejected: true,
  };
  await atomicJson(join(CACHE, "evidence-smoke.json"), summary);
  console.log(JSON.stringify(summary, null, 2));
} catch (error) {
  console.error(error);
  console.error(stderr);
  process.exitCode = 1;
} finally {
  await client.close();
}
