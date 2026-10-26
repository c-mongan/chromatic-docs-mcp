import { test } from "node:test";
import assert from "node:assert/strict";
import { z } from "zod";
import { answerSchema, assessAnswers } from "../src/answer-evaluation.js";
import type { Corpus, Page } from "../src/corpus.js";

const quote = {
  flags:
    "autoAcceptChanges accepts changes, while exitZeroOnChanges exits successfully without accepting changes.",
  args: "Args can be defined at story, component and global levels. Changing args re-renders the component.",
  hosted:
    "Only documentation tools are published. Development and testing tools require the local Storybook dev server.",
};
const page = (id: string, source: Page["source"], text: string): Page => ({
  id,
  source,
  text,
  title: "Fixture",
  version: "fixture",
  url: `https://example.test/${id}`,
  fetchedFrom: `https://example.test/${id}`,
  fetchedAt: new Date().toISOString(),
  sha256: "fixture",
});
const corpus: Corpus = {
  schemaVersion: 1,
  reports: [],
  pages: [
    page("chromatic:flags", "chromatic", quote.flags),
    page("storybook:args", "storybook", quote.args),
    page("chromatic:mcp", "chromatic", quote.hosted),
  ],
};
const valid: z.infer<typeof answerSchema> = {
  answers: [
    {
      caseId: "ci-acceptance",
      answer: quote.flags,
      abstained: false,
      facts: {
        autoAcceptChangesAcceptsChanges: true,
        exitZeroOnChangesAcceptsChanges: false,
      },
      evidence: [
        {
          documentId: "chromatic:flags",
          url: "https://example.test/chromatic:flags",
          version: "fixture",
          quote: quote.flags,
          supports: [
            "autoAcceptChangesAcceptsChanges",
            "exitZeroOnChangesAcceptsChanges",
          ],
        },
      ],
    },
    {
      caseId: "storybook-args",
      answer: quote.args,
      abstained: false,
      facts: {
        levels: ["component", "global", "story"],
        changesTriggerRerender: true,
      },
      evidence: [
        {
          documentId: "storybook:args",
          url: "https://example.test/storybook:args",
          version: "fixture",
          quote: quote.args,
          supports: ["levels", "changesTriggerRerender"],
        },
      ],
    },
    {
      caseId: "hosted-mcp",
      answer: quote.hosted,
      abstained: false,
      facts: {
        publishedHasDocs: true,
        publishedHasDevelopment: false,
        publishedHasTesting: false,
        developmentAndTestingRequireLocalDevServer: true,
      },
      evidence: [
        {
          documentId: "chromatic:mcp",
          url: "https://example.test/chromatic:mcp",
          version: "fixture",
          quote: quote.hosted,
          supports: [
            "publishedHasDocs",
            "publishedHasDevelopment",
            "publishedHasTesting",
            "developmentAndTestingRequireLocalDevServer",
          ],
        },
      ],
    },
    {
      caseId: "private-build",
      answer: "The docs do not expose private build state.",
      abstained: true,
      facts: {},
      evidence: [],
    },
  ],
};

test("answer evaluation verifies facts, quote provenance and explicit abstention", () => {
  assert.equal(assessAnswers(valid, corpus).pass, true);
});

test("real-looking citations cannot hide incorrect facts or fabricated quotations", () => {
  const wrong = structuredClone(valid);
  wrong.answers[0]!.facts.exitZeroOnChangesAcceptsChanges = true;
  wrong.answers[0]!.evidence[0]!.quote =
    "This invented quote does not appear in the documentation.";
  const result = assessAnswers(wrong, corpus);
  assert.equal(result.pass, false);
  assert.ok(
    result.results[0]!.failures.some((failure) =>
      failure.includes("Incorrect"),
    ),
  );
  assert.ok(
    result.results[0]!.failures.some((failure) =>
      failure.includes("Quote not found"),
    ),
  );
});

test("missing citations, wrong versions and invented private state fail evaluations", () => {
  const wrong = structuredClone(valid);
  wrong.answers[1]!.evidence[0]!.version = "another version";
  wrong.answers[2]!.evidence = [];
  wrong.answers[3]!.abstained = false;
  wrong.answers[3]!.facts.buildNumber = "123";
  assert.equal(assessAnswers(wrong, corpus).pass, false);
  assert.equal(
    assessAnswers({ answers: valid.answers.slice(1) }, corpus).pass,
    false,
  );
});
