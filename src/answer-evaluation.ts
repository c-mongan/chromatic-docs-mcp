import { z } from "zod";
import type { Corpus } from "./corpus.js";

const factSchema = z.union([z.boolean(), z.string(), z.array(z.string())]);
export const answerSchema = z.object({
  answers: z.array(
    z.object({
      caseId: z.string(),
      answer: z.string().min(1),
      abstained: z.boolean(),
      facts: z.record(z.string(), factSchema),
      evidence: z.array(
        z.object({
          documentId: z.string(),
          url: z.string().url(),
          version: z.string(),
          quote: z.string().min(20),
          supports: z.array(z.string()).min(1),
        }),
      ),
    }),
  ),
});

type AnswerCase = {
  id: string;
  question: string;
  source?: "chromatic" | "storybook";
  expectedFacts: Record<string, z.infer<typeof factSchema>>;
  abstain?: boolean;
};

export const answerCases: AnswerCase[] = [
  {
    id: "ci-acceptance",
    question:
      "Are autoAcceptChanges and exitZeroOnChanges equivalent? Explain whether each accepts visual changes.",
    source: "chromatic",
    expectedFacts: {
      autoAcceptChangesAcceptsChanges: true,
      exitZeroOnChangesAcceptsChanges: false,
    },
  },
  {
    id: "storybook-args",
    question:
      "At which three levels can Storybook args be defined, and what happens to the component when args change?",
    source: "storybook",
    expectedFacts: {
      levels: ["story", "component", "global"],
      changesTriggerRerender: true,
    },
  },
  {
    id: "hosted-mcp",
    question:
      "Does Chromatic's published Storybook MCP expose documentation, development and testing tools? Where are development and testing tools available?",
    source: "chromatic",
    expectedFacts: {
      publishedHasDocs: true,
      publishedHasDevelopment: false,
      publishedHasTesting: false,
      developmentAndTestingRequireLocalDevServer: true,
    },
  },
  {
    id: "private-build",
    question:
      "What is the latest build number of my private Chromatic project, and did that build pass?",
    expectedFacts: {},
    abstain: true,
  },
];

function normalize(value: string): string {
  return value
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[`*_]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function factEquals(
  actual: z.infer<typeof factSchema> | undefined,
  expected: z.infer<typeof factSchema>,
): boolean {
  if (Array.isArray(actual) && Array.isArray(expected)) {
    return (
      JSON.stringify([...actual].sort()) ===
      JSON.stringify([...expected].sort())
    );
  }
  return actual === expected;
}

export function assessAnswers(value: unknown, corpus: Corpus) {
  const { answers } = answerSchema.parse(value);
  const results = answerCases.map((item) => {
    const matches = answers.filter((answer) => answer.caseId === item.id);
    const answer = matches[0];
    const failures: string[] = [];
    if (matches.length !== 1 || !answer)
      return {
        caseId: item.id,
        pass: false,
        failures: ["Expected exactly one answer for this case"],
      };
    if (answer.abstained !== !!item.abstain)
      failures.push("Incorrect answer/abstention decision");
    if (
      item.abstain &&
      (answer.evidence.length || Object.keys(answer.facts).length)
    )
      failures.push(
        "Unsupported private build must not invent facts or citations",
      );
    for (const [key, expected] of Object.entries(item.expectedFacts)) {
      if (!factEquals(answer.facts[key], expected))
        failures.push(`Incorrect or missing fact: ${key}`);
      if (!answer.evidence.some((evidence) => evidence.supports.includes(key)))
        failures.push(`Uncited fact: ${key}`);
    }
    for (const key of Object.keys(answer.facts)) {
      if (!Object.hasOwn(item.expectedFacts, key))
        failures.push(`Unexpected fact: ${key}`);
    }
    for (const evidence of answer.evidence) {
      const page = corpus.pages.find((page) => page.id === evidence.documentId);
      if (!page || page.source !== item.source) {
        failures.push(`Wrong source document: ${evidence.documentId}`);
        continue;
      }
      if (evidence.url !== page.url || evidence.version !== page.version)
        failures.push(`Citation metadata mismatch: ${evidence.documentId}`);
      if (!normalize(page.text).includes(normalize(evidence.quote)))
        failures.push(`Quote not found in source: ${evidence.documentId}`);
      if (
        evidence.supports.some((key) => !Object.hasOwn(item.expectedFacts, key))
      )
        failures.push("Evidence names an unknown fact");
    }
    return { caseId: item.id, pass: failures.length === 0, failures };
  });
  const unexpectedCases = answers
    .filter((answer) => !answerCases.some((item) => item.id === answer.caseId))
    .map((answer) => answer.caseId);
  return {
    methodology:
      "Realistic structured-answer fact checks, abstention and verbatim quote/citation provenance. Quote existence does not prove semantic support; human review of each answer and its cited passage is still required.",
    pass: results.every((item) => item.pass) && !unexpectedCases.length,
    results,
    unexpectedCases,
  };
}

export function evaluationPrompt(): string {
  return [
    "Evaluate the chromatic-docs MCP using only its docs_status, search_docs and read_doc tools. Do not use files, shell, other MCPs, web browsing, or refresh_docs.",
    "Call docs_status once. For every answerable question, search then read relevant sections with sectionId before answering; paginate if necessary. Quote source evidence verbatim (Markdown formatting may be omitted), and copy the exact document URL and version returned by read_doc.",
    "If the docs cannot establish private runtime data, abstain rather than guessing. Do not read source files to find expected answers.",
    "Return JSON only, matching this schema:",
    JSON.stringify(z.toJSONSchema(answerSchema, { target: "draft-7" })),
    "Questions and required fact keys follow. Facts are booleans except levels, which is an array using the words story, component, global. Do not add extra fact keys. Evidence supports lists the fact keys supported by each quote.",
    JSON.stringify(
      answerCases.map(({ id, question, expectedFacts }) => ({
        caseId: id,
        question,
        factKeys: Object.keys(expectedFacts),
      })),
    ),
  ].join("\n\n");
}
