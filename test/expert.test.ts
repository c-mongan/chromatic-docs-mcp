import { test } from "node:test";
import assert from "node:assert/strict";
import { SearchIndex, status, type Corpus, type Page } from "../src/corpus.js";
import { variantId } from "../src/context.js";
const page = (id: string, text: string, extra: Partial<Page> = {}): Page => ({
  id,
  text,
  title: text.split("\n")[0]!.slice(2),
  source: "chromatic",
  version: "live",
  url: `https://www.chromatic.com/docs/${id.split(":")[1]}`,
  fetchedFrom: "https://www.chromatic.com/docs",
  fetchedAt: "2020-01-01T00:00:00.000Z",
  sha256: "fixture",
  ...extra,
});
const corpus = (pages: Page[]): Corpus => ({
  schemaVersion: 1,
  pages,
  reports: [],
});
test("ordinary unchanged-components question retrieves TurboSnap and exact flags still work", () => {
  const index = new SearchIndex(
    corpus([
      page(
        "chromatic:turbosnap/troubleshooting",
        "# Troubleshooting TurboSnap\n\nTurboSnap traces the dependency graph. onlyChanged selects affected stories.",
      ),
      page(
        "chromatic:monorepos",
        "# Monorepos\n\nAll components in every project are tested.",
      ),
      page(
        "chromatic:configure",
        "# Configuration\n\nexitZeroOnChanges does not accept changes.",
      ),
    ]),
  );
  assert.equal(
    index.search("Why did my unchanged components all get tested again?")[0]
      ?.id,
    "chromatic:turbosnap/troubleshooting",
  );
  assert.equal(index.search("exitZeroOnChanges")[0]?.id, "chromatic:configure");
  assert.deepEqual(index.search("qzxvplmokn987654321"), []);
});
test("variants preserve base IDs and never substitute other frameworks", () => {
  assert.equal(variantId("storybook:args", "react", "ts"), "storybook:args");
  const base = page("storybook:args", "# Args\n\nReact TypeScript example", {
    source: "storybook",
    url: "https://storybook.js.org/docs/args",
    fetchedFrom:
      "https://storybook.js.org/docs/args.md?renderer=react&language=ts",
    renderer: "react",
    language: "ts",
  });
  const vue = {
    ...base,
    id: variantId(base.id, "vue", "js"),
    renderer: "vue" as const,
    language: "js" as const,
    text: "# Args\n\nVue JavaScript example",
  };
  const index = new SearchIndex(corpus([base, vue]));
  assert.equal(
    index.list("storybook", 0, 25, undefined, { renderer: "vue" }).documents[0]
      ?.id,
    vue.id,
  );
  assert.deepEqual(
    index.search("args", "storybook", 5, { renderer: "angular" }),
    [],
  );
  assert.equal(
    index.search("args", "storybook", 5, { renderer: "vue", language: "js" })[0]
      ?.id,
    vue.id,
  );
  assert.equal(index.search("args", "storybook").length, 1);
});
test("age is separate from discovery coverage and refresh success", () => {
  const data = corpus([page("chromatic:configure", "# Configuration")]);
  data.reports = [
    {
      source: "chromatic",
      version: "live",
      discovered: 1,
      refreshed: 1,
      failed: [],
      discoveryErrors: [],
      startedAt: "2020-01-01T00:00:00.000Z",
      finishedAt: "2020-01-01T00:00:01.000Z",
    },
  ];
  const health = status(data).sources[0]!;
  assert.equal(health.coverageComplete, true);
  assert.equal(health.refreshHealthy, true);
  assert.equal(health.fresh, false);
  assert.equal(health.complete, false);
});

import { validatesVariant, refreshVariants } from "../src/variants.js";
import { atomicJson, loadCorpus } from "../src/corpus.js";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { rendererLabels, type Renderer } from "../src/context.js";
test("variant refresh validates upstream labels, keeps base IDs and last-good pages", async () => {
  const cache = await mkdtemp(join(tmpdir(), "expert-variants-"));
  try {
    const data = corpus([
      page("storybook:args", "# Args\n\nOriginal", {
        source: "storybook",
        url: "https://storybook.js.org/docs/args",
        fetchedFrom:
          "https://storybook.js.org/docs/args.md?renderer=react&language=ts",
        version: "Version 10.6 (10.6)",
      }),
    ]);
    data.reports = [
      {
        source: "storybook",
        version: "Version 10.6 (10.6)",
        discovered: 1,
        refreshed: 1,
        failed: [],
        discoveryErrors: [],
        startedAt: new Date().toISOString(),
        finishedAt: new Date().toISOString(),
      },
    ];
    await atomicJson(join(cache, "corpus.json"), data);
    const fetcher = async (url: string) => {
      const params = new URL(url).searchParams;
      return `> **Version 10.6** — **${rendererLabels[params.get("renderer") as Renderer]}** / **${params.get("language") === "ts" ? "TypeScript" : "JavaScript"}**\n# Args\n\nExample.`;
    };
    const first = await refreshVariants(cache, fetcher);
    assert.equal(first.pages.length, 10);
    assert.equal(first.pages[0]?.id, "storybook:args");
    assert.equal(first.variantReports?.length, 9);
    const second = await refreshVariants(cache, async () => {
      throw new Error("offline");
    });
    assert.equal(second.pages.length, 10);
    assert.equal(second.variantReports?.[0]?.failed.length, 1);
    assert.equal((await loadCorpus(cache)).pages.length, 10);
    assert.equal(
      validatesVariant(
        await fetcher(
          "https://storybook.js.org/docs/args.md?renderer=react&language=ts",
        ),
        "Version 10.6 (10.6)",
        "vue",
        "ts",
      ),
      false,
    );
  } finally {
    await rm(cache, { recursive: true });
  }
});

import { getGuidance, guideReview } from "../src/guidance.js";
test("guidance cites source ranges, detects changed sources and rejects private state", () => {
  const data = corpus([
    page(
      "chromatic:turbosnap",
      "# TurboSnap\n\nTurboSnap uses dependency tracing.",
    ),
  ]);
  const index = new SearchIndex(data);
  const answer = getGuidance(
    index,
    "Why did all components get tested?",
    {},
    {
      reviewedAt: "2026-10-27",
      sources: { "chromatic:turbosnap": "old-hash" },
    },
  );
  assert.equal(answer.status, "needs_review");
  assert.equal(answer.documentation[0]?.sha256, "fixture");
  assert.equal(answer.documentation[0]?.stale, true);
  assert.ok(answer.recommendations[0]?.verify.length);
  assert.equal(
    guideReview(data.pages, ["chromatic:turbosnap"], {
      reviewedAt: "today",
      sources: { "chromatic:turbosnap": "fixture" },
    })[0]?.status,
    "reviewed",
  );
  const unsupported = getGuidance(
    index,
    "What is the latest build number of my private Chromatic project?",
  );
  assert.equal(unsupported.status, "unsupported");
  assert.deepEqual(unsupported.documentation, []);
  assert.deepEqual(unsupported.recommendations, []);
});
test("guidance reports unsupported historical versions and missing frameworks", () => {
  const index = new SearchIndex(corpus([]));
  const result = getGuidance(index, "Vue story setup", {
    version: "8.6",
    renderer: "angular",
  });
  assert.equal(result.status, "missing_coverage");
  assert.equal(result.context.renderer, "angular");
  assert.ok(
    result.missingInformation.some((item) => item.includes("Historical")),
  );
  assert.deepEqual(result.documentation, []);
});
test("fixed Angular framework pages cannot masquerade as Vue examples", () => {
  const angular = page(
    "storybook:get-started/frameworks/angular",
    "# Angular\n\nApplication providers",
    {
      source: "storybook",
      url: "https://storybook.js.org/docs/get-started/frameworks/angular",
      fetchedFrom:
        "https://storybook.js.org/docs/get-started/frameworks/angular.md?renderer=react&language=ts",
      renderer: "react",
      language: "ts",
    },
  );
  const index = new SearchIndex(corpus([angular]));
  assert.deepEqual(
    index.search("providers", "storybook", 5, { renderer: "vue" }),
    [],
  );
  assert.equal(
    index.search("providers", "storybook", 5, { renderer: "angular" })[0]
      ?.renderer,
    "angular",
  );
  assert.equal(
    index.list("storybook", 0, 25, undefined, { renderer: "angular" })
      .documents[0]?.renderer,
    "angular",
  );
});
test("revision changes when source context changes without changed text", () => {
  const original = page("storybook:args", "# Args", { source: "storybook" });
  const before = new SearchIndex(corpus([original]));
  const after = new SearchIndex(corpus([{ ...original, renderer: "vue" }]));
  assert.notEqual(before.revision, after.revision);
  assert.throws(
    () => after.read(original.id, 1, 20, undefined, before.revision),
    /changed/,
  );
});
test("guidance detects a historical version in natural wording", () => {
  const index = new SearchIndex(
    corpus([
      page("storybook:args", "# Args", {
        source: "storybook",
        version: "Version 10.6 (10.6)",
      }),
    ]),
  );
  assert.equal(
    getGuidance(index, "Show setup for Storybook 6.5").status,
    "missing_coverage",
  );
});

test("diagnostic requests get conditional help while private facts remain unsupported", () => {
  const index = new SearchIndex(
    corpus([
      page("chromatic:ci", "# CI\n\nCheck the build error and exit code."),
      page(
        "chromatic:configure",
        "# Configuration\n\nCheck your build settings.",
      ),
    ]),
  );
  for (const question of [
    "Why did my build fail?",
    "Help me debug my private build failure.",
    "How can I troubleshoot my build failure?",
  ]) {
    const r = getGuidance(index, question);
    assert.notEqual(r.status, "unsupported", question);
    assert.ok(r.documentation.length);
    assert.ok(r.recommendations.length);
    assert.ok(r.missingInformation.some((s) => /cannot|unknown/i.test(s)));
  }
  for (const question of [
    "Did my private build pass?",
    "What is my latest build number?",
    "How many snapshots has my account used today?",
  ])
    assert.equal(getGuidance(index, question).status, "unsupported", question);
});
