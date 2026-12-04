import {
  CACHE,
  SearchIndex,
  atomicJson,
  loadCorpus,
  status,
} from "./corpus.js";
import { join } from "node:path";

const cases = [
  {
    query: "TurboSnap onlyChanged dependency graph",
    source: "chromatic",
    expected: ["turbosnap", "turbosnap/setup", "turbosnap/dependency-tracing"],
  },
  {
    query: "branching baselines ancestor builds",
    source: "chromatic",
    expected: ["branching-and-baselines"],
  },
  {
    query: "exitZeroOnChanges CLI configuration default",
    source: "chromatic",
    expected: ["configure", "cli"],
  },
  {
    query: "externals untraced onlyChanged options",
    source: "chromatic",
    expected: ["configure", "turbosnap/setup"],
  },
  {
    query: "GitHub Actions CI workflow",
    source: "chromatic",
    expected: ["github-actions"],
  },
  {
    query: "Playwright targeted snapshots",
    source: "chromatic",
    expected: ["playwright/targeted-snapshots"],
  },
  {
    query: "delay pauseAnimation animations",
    source: "chromatic",
    expected: ["animations", "delay"],
  },
  {
    query: "SSO SCIM provisioning",
    source: "chromatic",
    expected: ["access/sso"],
  },
  {
    query: "publish Storybook MCP server",
    source: "chromatic",
    expected: ["mcp"],
  },
  {
    query: "interaction tests play function",
    source: "storybook",
    expected: [
      "writing-tests/interaction-testing",
      "writing-stories/play-function",
    ],
  },
  {
    query: "args story component global",
    source: "storybook",
    expected: ["writing-stories/args"],
  },
  {
    query: "decorators wrap stories context",
    source: "storybook",
    expected: ["writing-stories/decorators"],
  },
  {
    query: "autodocs tags documentation",
    source: "storybook",
    expected: ["writing-docs/autodocs"],
  },
  {
    query: "mock network requests MSW",
    source: "storybook",
    expected: [
      "writing-stories/mocking-data-and-modules/mocking-network-requests",
    ],
  },
  {
    query: "accessibility tests axe",
    source: "storybook",
    expected: ["writing-tests/accessibility-testing"],
  },
  {
    query: "MCP docs tools server",
    source: "storybook",
    expected: ["ai/reference/mcp-server", "ai/connect"],
  },
] as const;

const corpus = await loadCorpus();
if (!corpus.pages.length)
  throw new Error("No corpus: run npm run refresh before evaluations");
const start = performance.now();
const index = new SearchIndex(corpus);
const results = cases.map((item) => {
  const before = performance.now();
  const matches = index.search(item.query, item.source);
  const rank =
    matches.findIndex((match) =>
      item.expected.some((id) => match.id === `${item.source}:${id}`),
    ) + 1;
  return {
    ...item,
    rank,
    pass: rank > 0 && rank <= 3,
    durationMs: performance.now() - before,
    retrieved: matches.map((match) => match.id),
  };
});
const negative = index.search("qzxvplmokn987654321");
const config = corpus.pages.find((page) => page.id === "chromatic:configure");
const report = {
  at: new Date().toISOString(),
  methodology:
    "Deterministic retrieval evaluation: 16 declared topic queries, expected-document recall@3, MRR@5, negative query and rendered-reference completeness. Not an LLM answer-quality evaluation.",
  coverage: status(corpus),
  recallAt3: results.filter((result) => result.pass).length / results.length,
  mrrAt5:
    results.reduce(
      (sum, result) => sum + (result.rank ? 1 / result.rank : 0),
      0,
    ) / results.length,
  negativeQueryPass: negative.length === 0,
  generatedConfigPass:
    !!config &&
    ["exitZeroOnChanges", "onlyChanged", "untraced", "autoAcceptChanges"].every(
      (option) => config.text.includes(option),
    ),
  durationMs: performance.now() - start,
  results,
};
await atomicJson(join(CACHE, "evaluation.json"), report);
console.log(JSON.stringify(report, null, 2));
if (
  report.recallAt3 < 0.9 ||
  !report.negativeQueryPass ||
  !report.generatedConfigPass ||
  report.coverage.sources.some((source) => !source.complete)
)
  process.exitCode = 1;
