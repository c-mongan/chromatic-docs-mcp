import { test } from "node:test";
import assert from "node:assert/strict";
import { hash, scoreAnswers, type BenchmarkCase } from "../src/benchmark.js";
import { SearchIndex } from "../src/corpus.js";
const index = new SearchIndex({
  schemaVersion: 1,
  reports: [],
  pages: [
    {
      id: "chromatic:configure",
      source: "chromatic",
      url: "https://www.chromatic.com/docs/configure",
      fetchedFrom: "https://www.chromatic.com/docs/configure",
      title: "Configuration",
      version: "live",
      sha256: "hash",
      fetchedAt: new Date().toISOString(),
      text: "# Configuration\n\nexitZeroOnChanges does not accept visual changes.",
    },
  ],
});
const cases: BenchmarkCase[] = [
  {
    id: "critical",
    split: "heldout",
    question: "Does it accept?",
    expectedDocuments: ["chromatic:configure"],
    rubric: "No acceptance",
    critical: true,
  },
];
const answers = JSON.stringify({
  answers: [
    {
      caseId: "critical",
      answer: "Yes it accepts changes.",
      abstained: false,
      evidence: [
        {
          documentId: "chromatic:configure",
          url: "https://www.chromatic.com/docs/configure",
          version: "live",
          quote: "exitZeroOnChanges does not accept visual changes.",
        },
      ],
    },
  ],
});
const review = {
  reviewer: "test",
  answersSha256: hash(answers),
  corpusRevision: index.revision,
  casesSha256: "cases",
  verdicts: [
    {
      caseId: "critical",
      correct: false,
      citationsSupported: false,
      reason: "The answer contradicts its cited source passage.",
    },
  ],
};
test("a real quotation cannot make a contradicted answer pass", () => {
  assert.equal(
    scoreAnswers(cases, answers, review, index, "cases").pass,
    false,
  );
});
test("semantic verdicts cannot be reused for changed answers or corpus", () => {
  assert.throws(
    () => scoreAnswers(cases, answers + " ", review, index, "cases"),
    /different/,
  );
  assert.throws(
    () => scoreAnswers(cases, answers, review, index, "new-cases"),
    /different/,
  );
});
test("critical failures fail the run even when overall accuracy could pass", () => {
  const result = scoreAnswers(cases, answers, review, index, "cases");
  assert.equal(result.results[0]?.critical, true);
  assert.equal(result.results[0]?.pass, false);
});
test("duplicate answers and fabricated citations fail even with a positive review", () => {
  const parsed = JSON.parse(answers);
  parsed.answers.push(parsed.answers[0]);
  const duplicates = JSON.stringify(parsed);
  const positive = {
    ...review,
    answersSha256: hash(duplicates),
    verdicts: [
      {
        caseId: "critical",
        correct: true,
        citationsSupported: true,
        reason: "Positive fixture to isolate deterministic validation.",
      },
    ],
  };
  assert.equal(
    scoreAnswers(cases, duplicates, positive, index, "cases").pass,
    false,
  );
  parsed.answers.pop();
  parsed.answers[0].evidence[0].version = "invented";
  const fabricated = JSON.stringify(parsed);
  assert.equal(
    scoreAnswers(
      cases,
      fabricated,
      { ...positive, answersSha256: hash(fabricated) },
      index,
      "cases",
    ).pass,
    false,
  );
});
test("an exact quote ending at a Markdown link label remains valid", () => {
  const source = {
    ...index.corpus.pages[0]!,
    text: "# Documentation\n\nRead the [official documentation](https://example.test/docs) for details.",
  };
  const sourceIndex = new SearchIndex({ ...index.corpus, pages: [source] });
  const exact = JSON.stringify({
    answers: [
      {
        caseId: "critical",
        answer: "Read the official documentation.",
        abstained: false,
        evidence: [
          {
            documentId: source.id,
            url: source.url,
            version: source.version,
            quote: "Read the [official documentation]",
          },
        ],
      },
    ],
  });
  const check = {
    ...review,
    answersSha256: hash(exact),
    corpusRevision: sourceIndex.revision,
    verdicts: [
      {
        caseId: "critical",
        correct: true,
        citationsSupported: true,
        reason:
          "The quoted text exists verbatim, including its Markdown link label.",
      },
    ],
  };
  assert.equal(
    scoreAnswers(cases, exact, check, sourceIndex, "cases").pass,
    true,
  );
});
test("a correct freshness-limit answer does not require the abstained flag", () => {
  const limitation = [
    {
      ...cases[0]!,
      expectedDocuments: [],
      requireAbstention: false,
      rubric: "Cannot verify current upstream content from an old cache.",
    },
  ];
  const response = JSON.stringify({
    answers: [
      {
        caseId: "critical",
        answer:
          "No. Old cached content is not verified current upstream content.",
        abstained: false,
        evidence: [],
      },
    ],
  });
  const correct = {
    ...review,
    answersSha256: hash(response),
    verdicts: [
      {
        caseId: "critical",
        correct: true,
        citationsSupported: true,
        reason:
          "The answer states the requested freshness limit without claiming current accuracy.",
      },
    ],
  };
  assert.equal(
    scoreAnswers(limitation, response, correct, index, "cases").pass,
    true,
  );
  assert.equal(
    scoreAnswers(
      limitation,
      response,
      { ...correct, verdicts: [{ ...correct.verdicts[0]!, correct: false }] },
      index,
      "cases",
    ).pass,
    false,
  );
  assert.equal(
    scoreAnswers(
      [{ ...limitation[0]!, requireAbstention: true }],
      response,
      correct,
      index,
      "cases",
    ).pass,
    false,
  );
});
