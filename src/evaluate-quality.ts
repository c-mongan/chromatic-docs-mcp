import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { CACHE, ROOT, SearchIndex, loadCorpus, atomicJson } from "./corpus.js";
import { z } from "zod";
import { rendererSchema, languageSchema } from "./context.js";
const schema = z.array(
  z.object({
    query: z.string(),
    expected: z.array(z.string()).min(1),
    renderer: rendererSchema.optional(),
    language: languageSchema.optional(),
  }),
);
const cases = schema.parse(
  JSON.parse(
    await readFile(join(ROOT, "evaluation/quality-cases.json"), "utf8"),
  ),
);
const index = new SearchIndex(await loadCorpus());
const results = cases.map((item) => {
  const start = performance.now();
  const found = index.search(item.query, undefined, 3, {
    renderer: item.renderer,
    language: item.language,
  });
  return {
    query: item.query,
    pass: found.some((hit) => item.expected.includes(hit.id.split("@")[0]!)),
    retrieved: found.map((hit) => hit.id),
    ms: performance.now() - start,
  };
});
const report = {
  methodology:
    "Project-authored diagnostic phrasing regression cases. Used for development; not a blind benchmark.",
  revision: index.revision,
  pass: results.filter((r) => r.pass).length / results.length >= 0.9,
  passed: results.filter((r) => r.pass).length,
  total: results.length,
  results,
};
await atomicJson(join(CACHE, "quality-retrieval.json"), report);
console.log(JSON.stringify(report, null, 2));
if (!report.pass) process.exitCode = 1;
