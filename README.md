# Chromatic + Storybook documentation MCP

Give a local AI agent current official documentation, framework-specific examples, and cited troubleshooting guidance. The server uses local search. It needs no model API key, vector database, or Chromatic project token.

```text
Question + framework → search or guidance → read source sections → cited answer
                                ↑
                  explicit documentation refresh
```

This server supplies product knowledge. It does not inspect your project, read private builds, approve changes, or guarantee that an agent will use evidence correctly.

## Install and launch

Use Node.js 22 or later and an account that can clone this repository.

```sh
git clone https://github.com/c-mongan/chromatic-docs-mcp.git
cd chromatic-docs-mcp
npm ci
npm run build
npm run refresh
npm run smoke
```

The first refresh downloads Chromatic documentation and current Storybook examples for React, Vue, Angular, Svelte, and Web Components, in TypeScript and JavaScript where available. It can take several minutes. Set a client tool timeout of 900 seconds if you refresh through MCP. Searches and reads then work offline.

The stable launch command is:

```sh
node /absolute/path/chromatic-docs-mcp/bin/chromatic-docs-mcp.mjs
```

Use an absolute Node executable path if your desktop client does not inherit your shell's PATH. The launcher works from any current directory. It sends protocol data to stdout and diagnostics to stderr. It never installs dependencies or refreshes automatically.

The cache defaults to `.cache` inside the checkout. Set `DOCS_MCP_CACHE` to an absolute directory to use another location. Use the same path for refresh, clients, and evaluations. Cache files include public documentation and local operation metrics, not project tokens. Do not share a writable cache with untrusted processes.

## Connect an agent

These are templates. Replace the absolute paths. No client configuration is changed by installation.

### Generic stdio / Claude Code

Clients that accept an `mcpServers` configuration can use:

```json
{
  "mcpServers": {
    "chromatic_expert": {
      "command": "node",
      "args": ["/absolute/path/chromatic-docs-mcp/bin/chromatic-docs-mcp.mjs"],
      "env": {
        "DOCS_MCP_CACHE": "/absolute/path/chromatic-docs-cache"
      }
    }
  }
}
```

For a temporary Claude Code session, save this as a local JSON file and use `claude --mcp-config /absolute/path/mcp.json`. See the [Claude Code MCP documentation](https://code.claude.com/docs/en/mcp) for installation scopes and permissions.

### Codex

Add this to the chosen Codex MCP configuration:

```toml
[mcp_servers.chromatic_expert]
command = "node"
args = ["/absolute/path/chromatic-docs-mcp/bin/chromatic-docs-mcp.mjs"]
startup_timeout_sec = 20
tool_timeout_sec = 900

[mcp_servers.chromatic_expert.env]
DOCS_MCP_CACHE = "/absolute/path/chromatic-docs-cache"
```

See the [Codex MCP documentation](https://developers.openai.com/codex/mcp) for configuration locations. Web-only agents that require a hosted endpoint are outside this release.

## Tools and use

| Tool | Purpose |
| --- | --- |
| `docs_status` | Inspect source coverage, freshness, versions, variant refresh reports, and local metrics. |
| `list_docs` | Browse the complete cache. Filter by source, renderer, or language. Follow `nextOffset`. |
| `search_docs` | Find source sections from a question, symptom, or exact option name. |
| `read_doc` | Read exact source text. Use `sectionId`, `revision`, and `nextLine`. |
| `get_guidance` | Get source excerpts, diagnostic recommendations, verification steps, and missing context. |
| `capture_evidence` | Optionally capture a bounded, highlighted passage from an official page. |
| `refresh_docs` | Explicitly update the public documentation cache; retain last-good pages on failure. |

All seven tools return JSON text and the same object as MCP `structuredContent`, with an output schema. Existing tool names, inputs, and document IDs remain valid. Optional `renderer` values are `react`, `vue`, `angular`, `svelte`, and `web-components`; `language` is `ts` or `js`.

1. Call `docs_status`. Separate an old page from a missing page or failed refresh.
2. Use `get_guidance` for a task or symptom. Supply the framework and installed version when known.
3. Search and read the relevant sections before making factual claims. Search excerpts are not complete documents. Use `sectionUrl` when `linkStatus` is `verified`; otherwise use the page URL. `excerptSha256` identifies the exact returned excerpt.
4. Cite the URL and documented version. Identify recommendations and uncertain causes as such.
5. If sources are stale, explicitly refresh or state the limitation. Never invent private build state.

Example input:

```json
{
  "question": "Why did my unchanged components all get tested again?",
  "renderer": "vue",
  "language": "ts",
  "version": "10.6"
}
```

`get_guidance` covers setup, CI, baselines, TurboSnap, unstable snapshots, modes, interactions, accessibility, Playwright, Cypress, and MCP. Its `documentation` contains official excerpts. Its `recommendations` contain maintained project guidance with source URLs, hashes, and review state. The tool does not execute its suggested steps.

Current documentation does not establish compatibility with an unindexed historical version. Unsupported variants produce a coverage warning rather than a replacement example. Without a renderer or language request, search uses the original catalogue; returned metadata identifies the example context. Fixed-framework setup pages retain their actual framework.

## Freshness and maintenance

Pages become stale after 24 hours. `coverageComplete`, `refreshHealthy`, `fresh`, and `versionAligned` are separate fields. The existing `complete` field remains the combined health check. Variant reports identify transport failures and exports that did not confirm the requested context. A valid last-good page remains readable after a failed refresh.

The cache format retains `schemaVersion: 1` and adds optional context and variant reports. Old caches remain readable. Run an explicit refresh to populate new variants. Do not use an older server to refresh an expanded cache. No background scheduler is installed.

`docs/guides.lock.json` records the hashes of source pages used to review the maintained guides. A changed or missing hash sets `reviewRequired`; refresh never approves a guide. To maintain a guide, read its changed source sections, revise the recommendations if needed, and update only the reviewed hashes and review date. This is a source-change alarm, not proof that every sentence of a source was reviewed.

## Verification

```sh
npm test
npm run lint
npm run eval
npm run smoke
npm run audit
npm run eval:benchmark -- retrieval development
npm run eval:benchmark -- prompt heldout
```

The full access audit checks every cached page and section through real MCP calls. It proves textual access and current discovery coverage, not completeness of rendered images, videos, or hidden site content.

The 60-question benchmark contains 40 development cases and 20 held-out cases. Do not tune search or guides on held-out results. Questions and rubrics were authored for this project; they are not an external certification. The original 16 retrieval cases and four structured-answer cases remain available.

For an answer run, send the generated prompt to a client connected only to this server. Save its JSON response. A reviewer must read each answer and its cited passages, then provide `correct`, `citationsSupported`, and a reason for every case. Bind that review to the exact answer bytes, corpus revision, and cases file SHA256. Run:

```sh
npm run eval:benchmark -- score heldout /absolute/path/answers.json /absolute/path/semantic-review.json
```

The score requires at least 90% answer correctness and all critical cases to pass. Retrieval requires at least 90% relevant-document recall in the top three results. Quote existence alone cannot pass the semantic review. See [evaluation procedure](docs/evaluation.md) and [refresh reliability](docs/reliability.md).

### Known source limit

The official Vue/JavaScript args export currently contains an empty `template` string in one render-function example. The cache preserves the source as returned. Do not present a reconstructed template as a quotation. Prefer a complete example or state the missing source detail. The server does not certify that every upstream code sample runs.

## Optional highlighted screenshots

For visual citations, use `capture_evidence` with an exact document revision and line range from `read_doc`. It checks the live passage, then returns a highlighted PNG, an exact excerpt, and source metadata. It preserves an unhighlighted original. Source mismatches and ambiguous passages do not produce a proof image.

Install Chromium once with `npx playwright install chromium`. Set `PLAYWRIGHT_BROWSERS_PATH` in the MCP environment if you use a custom browser directory. Normal text tools work without a browser installation. The server uses the Playwright Node library for captures; it does not use your personal browser profile.

Run `npm run refresh:links` to add section links to an existing cache without refreshing its text. Read [evidence capture](docs/evidence.md) for bounds, examples, failure states, and end-to-end checks.

## Quality regression checks

`npm run eval:quality` checks 20 additional diagnostic phrasings. These are development regression cases, not an independent or blind evaluation. General troubleshooting requests receive conditional guidance while private build outcomes remain unknown. Requests for actual private status or usage still require an authorized project data source.

`docs_status.serverVersion` identifies the running implementation. Version 0.2.0 adds stricter capture visibility checks and snapshot-scoped search/citation caches. Refreshing the source snapshot discards those caches.
