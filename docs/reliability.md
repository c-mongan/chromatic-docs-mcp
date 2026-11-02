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

## Automatic refresh

When the server starts, it checks the cache. If a source has no pages, or any page is older than 24 hours, the server refreshes that source in the background. Tools keep answering from the last-good cache while the refresh runs, and the result is logged as `auto_refresh` in the event log. If another refresh holds the lock, the server skips this one and writes the reason to stderr. `refresh_docs` and `npm run refresh` still work as before.

## Refresh locks

`proper-lockfile` creates the `refresh.lock` directory in the selected cache. It renews the lock every two seconds. A competing refresh fails while the lock is active. After a process stops without releasing its lock, retry after at least ten seconds without a heartbeat. The next refresh can recover the expired lock. If lock ownership is compromised, the process stops rather than continuing to write the cache.

Older versions used a regular file named `refresh.lock`, with no owner or heartbeat. The new server does not remove that file automatically: an older refresh could still be running. To migrate an abandoned legacy lock, stop all refresh processes that use that cache, confirm that `refresh.lock` is a regular file, and remove that file only. Do not remove `corpus.json` or an active lock directory.

## Logging failures

If the local event log cannot be created, rotated, or appended, the server writes a warning and the event to stderr. The failure does not discard a successful search, read, or refresh, or replace the original tool error. Diagnostics can still report an error if the existing event log cannot be read.

## Regression checks

`npm test` includes real child-process checks for active-lock renewal, crash recovery, smoke/audit cache selection, and MCP responses when log writes fail. Live network access is not required for these tests.
