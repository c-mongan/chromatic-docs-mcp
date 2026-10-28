# Refresh and validation

Use Node.js 22 or later. Install dependencies with `npm ci`, then run `npm test` to build and test the server.

## Cache selection

Set `DOCS_MCP_CACHE` to an absolute path to use a separate cache. Refresh, retrieval evaluation, smoke testing, and the access audit use this path. The smoke test and access audit pass the same path to their MCP child processes.

```sh
export DOCS_MCP_CACHE="/absolute/path/to/documentation-cache"
npm run refresh
npm run eval
npm run smoke
npm run audit
```

The access audit reads every cached document and section through MCP. It compares the returned text with the cache and checks fresh upstream discovery. It does not prove that every part of the rendered websites was extracted.

For an answer evaluation, run `npm run eval:answers -- prompt`. Use its questions and JSON schema to collect answers through the MCP tools. Then run `npm run eval:answers -- /absolute/path/to/answers.json`. The evaluator checks structured facts and citation provenance. A person must still check that each quote supports its claim.

## Refresh locks

`proper-lockfile` creates the `refresh.lock` directory in the selected cache. It renews the lock every two seconds. A competing refresh fails while the lock is active. After a process stops without releasing its lock, retry after at least ten seconds without a heartbeat. The next refresh can recover the expired lock. If lock ownership is compromised, the process stops rather than continuing to write the cache.

Older versions used a regular file named `refresh.lock`, with no owner or heartbeat. The new server does not remove that file automatically: an older refresh could still be running. To migrate an abandoned legacy lock, stop all refresh processes that use that cache, confirm that `refresh.lock` is a regular file, and remove that file only. Do not remove `corpus.json` or an active lock directory.

## Logging failures

If the local event log cannot be created, rotated, or appended, the server writes a warning and the event to stderr. The failure does not discard a successful search, read, or refresh, or replace the original tool error. Diagnostics can still report an error if the existing event log cannot be read.

## Regression checks

`npm test` includes real child-process checks for active-lock renewal, crash recovery, smoke/audit cache selection, and MCP responses when log writes fail. Live network access is not required for these tests.

## Framework variants and guide reviews

The explicit CLI/MCP refresh now updates base pages, then variant pages. Both phases use the same cache lock. Variant refresh checkpoints each completed renderer/language group. A failure retains the last-good text and appears in the variant report. Fixed-framework setup pages are not duplicated under unrelated renderers.

Source metadata validates the export's version, renderer, and language header. All five supported renderers have TypeScript and JavaScript variants where upstream provides them. This does not prove that every code sample in every page is complete or runnable.

The server checks the cache file stamp before rebuilding its search index. Atomic cache replacement invalidates that index; normal reads do not parse the entire corpus again. Guide hash review is separate from source refresh. Changed hashes require source review and do not become approved merely because a download succeeded.
