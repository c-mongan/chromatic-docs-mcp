# Chromatic & Storybook Docs MCP

An unofficial, local [MCP](https://modelcontextprotocol.io) server that lets Claude, Copilot, Cursor and other MCP clients answer questions from the current public **Chromatic** and **Storybook** documentation. Every answer cites the source page.

> Unofficial community project. Not affiliated with or endorsed by Chromatic. Documentation content belongs to its owners. This server downloads it from the public docs sites at runtime and keeps it in a local cache. No docs are stored in this repository.

## Why

AI assistants often answer Chromatic and Storybook questions from stale training data, for example old TurboSnap options or pre-Storybook-11 APIs. This server gives them the live docs instead:

- **Fresh:** on startup it refreshes any page older than 24 hours in the background, and keeps answering from the last good copy while it does.
- **Cited:** results include the page URL, docs version and line ranges, so the assistant can link to its source.
- **Complete:** an assistant can browse the whole catalogue and read every page in full, not just search snippets.
- **Local:** it only contacts `chromatic.com` and `storybook.js.org`, and it sends no telemetry.

## Coverage

| Source | What's indexed |
|---|---|
| Chromatic | The public `/docs` site, discovered via `llms.txt` and the docs sitemap (about 240 pages) |
| Storybook | The current major version's docs, Storybook 11 at the time of writing (about 170 pages) |

Blogs, changelogs, private projects and older Storybook versions are out of scope.

## Tools

| Tool | What it does |
|---|---|
| `search_docs` | Ranked, heading-aware passages with document IDs, section IDs, URLs, versions and freshness |
| `read_doc` | Read a whole page or one section, paginated, keeping code blocks and links |
| `list_docs` | Browse the full catalogue without a search query |
| `docs_status` | Sources, page counts, stale pages, refresh failures and local latency metrics |
| `refresh_docs` | Re-download the docs into the local cache (allowlisted domains only) |

## Install

Requires Node.js 22 or later.

```sh
git clone https://github.com/c-mongan/chromatic-docs-mcp.git
cd chromatic-docs-mcp
npm ci
npm test          # builds and runs the test suite
npm run refresh   # downloads the docs (about a minute)
```

### Claude Code

```sh
claude mcp add chromatic-docs -- node /absolute/path/to/chromatic-docs-mcp/dist/src/server.js
```

### Claude Desktop, Cursor and other clients

Add this to your client's MCP config:

```json
{
  "mcpServers": {
    "chromatic-docs": {
      "command": "node",
      "args": ["/absolute/path/to/chromatic-docs-mcp/dist/src/server.js"]
    }
  }
}
```

### VS Code

VS Code uses a top-level `servers` key in `.vscode/mcp.json`:

```json
{
  "servers": {
    "chromatic-docs": {
      "type": "stdio",
      "command": "node",
      "args": ["/absolute/path/to/chromatic-docs-mcp/dist/src/server.js"]
    }
  }
}
```

Then ask things like *"How do I set up TurboSnap in a monorepo?"* or *"What does `exitZeroOnChanges` do in the Chromatic CLI?"*

## Quality checks

| Command | What it checks |
|---|---|
| `npm test` | Unit and child-process tests: refresh locks, crash recovery, cache selection, MCP responses |
| `npm run eval` | Retrieval benchmark of 16 topic queries (recall@3, MRR@5). It scored 16/16 against the live docs on 3 Dec 2026. |
| `npm run eval:answers -- prompt` | Grounded-answer evaluation: prints the questions and answer schema; then run `npm run eval:answers -- /absolute/path/to/answers.json` to check facts and citations ([details](docs/reliability.md)) |
| `npm run smoke` | Starts the server and runs live `search_docs`, `read_doc` and `docs_status` calls over MCP |
| `npm run audit` | Reads every cached page and section through MCP and compares it with the cache |
| `npm run dashboard` | Read-only local diagnostics page |

[docs/reliability.md](docs/reliability.md) covers cache selection (`DOCS_MCP_CACHE`), refresh locks and how logging failures are handled.

## License

MIT. See [LICENSE](LICENSE). The license covers this code only, not the documentation it downloads.
