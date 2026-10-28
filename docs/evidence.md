# Exact excerpts, section links, and screenshots

`search_docs`, `read_doc`, and `get_guidance` return exact cached text with line bounds. The new `excerptSha256` identifies those exact excerpt bytes. `sectionUrl` is a heading link verified from rendered official HTML; `anchorCheckedAt` records when it was checked. If no unique matching heading exists, `sectionUrl` is null and `linkStatus` is `unverified`. Use the page URL in that case. Internal section IDs are never assumed to be website anchors.

Search excerpts can start or end within a larger passage. Read the relevant section before drawing a conclusion, and retain qualifications. A text hash proves identity, not whether the text supports an answer.

## Optional visual evidence

Call `capture_evidence` only when an image adds useful context, normally for one or two findings per answer. Supply the document ID, corpus revision, and the exact line range returned by `read_doc`:

```json
{
  "id": "chromatic:configure",
  "revision": "COPY_THE_CURRENT_REVISION_FROM_READ_DOC",
  "startLine": 1256,
  "endLine": 1256,
  "sectionId": "incompatible-option-combinations"
}
```

The line number above is illustrative. Always use the current response. Ranges contain at most 40 lines and 20–2400 visible characters.

The tool launches Playwright through its Node library in a fresh headless Chromium context. It does not connect to your Chrome session, use saved cookies, or sign in. Browser navigation is restricted to official documentation paths. Non-official network hosts and service workers are blocked. The browser closes after each capture.

The tool compares the selected source with visible live text. It handles Markdown links, tables, code fences, and whitespace without changing the quoted source. Storybook captures check the current version and select the requested framework and code language where the page exposes supported controls. The image includes the matched passage, nearby context, and a temporary yellow highlight. The original unhighlighted capture is retained beside it.

A successful response includes:

- An inline MCP PNG image, plus the same source metadata in JSON text and structured output.
- The exact cached excerpt, line bounds, source hash, and corpus revision.
- The live URL, capture timestamp, clip dimensions, and image hash.
- `highlightAdded: true`, which identifies the annotation as added by this tool.
- Local paths to the highlighted and original PNG files.

`liveMatch: exact_normalized_visible_text` applies to the selected visible passage. It does not verify every link destination, all content on the page, or the truth of the claim an agent makes from it. Cached source age remains separate from the live capture timestamp.

## Bounds and failures

Each server processes one capture at a time, with a 45-second deadline and explicit navigation and screenshot timeouts. A clip is at most 1200 × 850 CSS pixels. Each PNG is limited to 1.5 MB. The cache retains at most 40 image files, normally 20 annotated/original pairs.

Changed text or versions, missing anchors, duplicate matches, oversized passages, missing browser installations, and unsupported rendering controls return a stated limitation without a proof image. An invalid revision or range is a tool error. Text retrieval and existing citations remain available if capture is unavailable. The tool does not silently refresh the source or guess a different passage.

## Setup and checks

The browser library is a pinned package dependency. Install its browser once:

```sh
npm ci
npx playwright install chromium
npm run build
```

If browser files are stored elsewhere, set the same `PLAYWRIGHT_BROWSERS_PATH` for installation and the MCP server. This is the Playwright CLI's setup role; runtime captures use the Node library.

To add verified links to an existing cache without changing its text or fetch dates:

```sh
npm run refresh:links
```

Normal explicit refreshes also collect heading anchors. Pages without anchored headings keep page links. Anchor availability is not proof that every cached sentence is current.

Run the following checks before updating an installed runtime:

```sh
npm test
npm run test:capture
npm run smoke:evidence
npm run audit
```

`test:capture` uses isolated browser fixtures with no external network. `smoke:evidence` uses real official pages and real MCP calls. It checks text, table, and code captures, image digests, and rejection of an old revision. Inspect the returned images before claiming visual acceptance.

## Visibility checks

Capture checks the selected text before and after taking the image. It rejects zero-area text, clipping by a containing element, and other elements covering the sampled character positions. Pointer-transparent overlays are included in this check. Highlight ranges contain only the matched source text; copy buttons and other excluded controls are not highlighted as quotations.

These checks reduce misleading captures. They do not replace inspection of the returned image or prove that a claim follows from the passage. Unusual rendering or a page that changes during capture can still require a retry or text-only evidence.
