// These mappings connect user symptoms to official terminology. They do not answer questions.
export const topics = [
  {
    id: "turbosnap",
    pattern:
      /(?:every|all).{0,45}(?:rendered|ran|run|running|tested|captured).{0,25}again|turbosnap|only.?changed|untraced|externals|trace utility|dependency (?:graph|tracing)|(?:unchanged|every|all).{0,60}(?:tested|retest|rebuild|snapshot)|(?:full|entire).{0,20}(?:build|test suite)/i,
    terms: "TurboSnap onlyChanged dependency tracing troubleshooting",
    pages: [
      "turbosnap/troubleshooting",
      "turbosnap",
      "turbosnap/setup",
      "turbosnap/config-paths",
    ],
  },
  {
    id: "ci",
    pattern:
      /\bci\b|github actions|gitlab|circleci|travis|jenkins|exit.?zero|auto.?accept|pull request.{0,40}(?:check|review)|(?:require|mandatory|required).{0,40}(?:check|review)|ui review|(?:checks?|build).{0,30}(?:green|pending|passed|fail(?:ed|ure|s)?)|(?:job|pipeline|workflow).{0,30}red|without accepting|exit code/i,
    terms: "CI mandatory PR checks exitZeroOnChanges autoAcceptChanges",
    pages: ["ci", "mandatory-pr-checks", "configure", "github-actions"],
  },
  {
    id: "baselines",
    pattern: /baseline|ancestor|branch|merge|rebase|fork/i,
    terms: "branching baselines ancestor builds",
    pages: ["branching-and-baselines"],
  },
  {
    id: "stability",
    pattern:
      /flak|unstable|random|intermittent|animation|font|image.{0,15}(?:load|missing)|snapshot.{0,25}(?:differ|fail)|pass.{0,15}locally|time.?out|resource.{0,15}load/i,
    terms: "unstable tests resource loading animations font loading",
    pages: ["unstable-tests", "resource-loading", "animations", "font-loading"],
  },
  {
    id: "modes",
    pattern:
      /\bmodes?\b|theme|viewport|dark mode|locale|responsive|breakpoint/i,
    terms: "modes themes viewports globals",
    pages: ["modes", "modes/viewports", "themes"],
  },
  {
    id: "interactions",
    pattern:
      /interaction|play function|userEvent|within\(|click.{0,25}(?:button|test)|shadow dom/i,
    terms: "interaction tests play function debug",
    pages: ["interactions", "interactions/debug"],
  },
  {
    id: "accessibility",
    pattern: /accessibility|\ba11y\b|\baxe\b|wcag/i,
    terms: "accessibility tests configure",
    pages: ["accessibility", "accessibility/configure"],
  },
  {
    id: "playwright",
    pattern: /playwright|targeted snapshots/i,
    terms: "Playwright targeted snapshots configure",
    pages: [
      "playwright",
      "playwright/targeted-snapshots",
      "playwright/configure",
    ],
  },
  {
    id: "cypress",
    pattern: /cypress|cy\.takeSnapshot/i,
    terms: "Cypress targeted snapshots configure",
    pages: ["cypress", "cypress/targeted-snapshots", "cypress/configure"],
  },
  {
    id: "mcp",
    pattern: /\bmcp\b|model context protocol|agent.{0,20}(?:tool|storybook)/i,
    terms: "MCP documentation development testing tools",
    pages: ["mcp"],
  },
  {
    id: "setup",
    pattern:
      /quickstart|getting started|set.?up|install|first.{0,15}(?:build|storybook)|project.?token/i,
    terms: "quickstart setup install project token",
    pages: ["quickstart", "cli"],
  },
] as const;
export type TopicId = (typeof topics)[number]["id"];
export function matchingTopics(query: string) {
  return topics.filter((topic) => topic.pattern.test(query));
}
export function expandedQuery(query: string): string {
  return `${query} ${matchingTopics(query)
    .map((topic) => topic.terms)
    .join(" ")}`;
}
export function inferredContext(query: string) {
  const renderer = /\bangular\b/i.test(query)
    ? "angular"
    : /\bvue(?:3)?\b/i.test(query)
      ? "vue"
      : /\bsvelte\b/i.test(query)
        ? "svelte"
        : /web components|web-components|\blit\b/i.test(query)
          ? "web-components"
          : /\breact\b/i.test(query)
            ? "react"
            : undefined;
  const language = /typescript|\btsx?\b/i.test(query)
    ? "ts"
    : /javascript|\bjsx?\b/i.test(query)
      ? "js"
      : undefined;
  return { renderer, language } as import("./context.js").DocContext;
}
