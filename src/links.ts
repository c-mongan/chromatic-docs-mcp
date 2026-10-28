import { join } from "node:path";
import { lock } from "proper-lockfile";
import {
  CACHE,
  loadCorpus,
  atomicJson,
  fetchText,
  errorMessage,
  type FetchText,
} from "./corpus.js";
import { sectionAnchors } from "./evidence-text.js";

// Refresh link metadata without changing cached text or claiming it was refreshed.
export async function refreshSectionLinks(
  cache = CACHE,
  fetcher: FetchText = fetchText,
) {
  const release = await lock(cache, {
    lockfilePath: join(cache, "refresh.lock"),
    stale: 10000,
    update: 2000,
    retries: 0,
  });
  try {
    const corpus = await loadCorpus(cache);
    const urls = [...new Set(corpus.pages.map((page) => page.url))];
    const results = new Map<
      string,
      { anchors: Record<string, string>; anchorsCheckedAt: string }
    >();
    const unavailable: { url: string; reason: string }[] = [];
    const failed: { url: string; error: string }[] = [];
    const pending = [...urls];
    await Promise.all(
      Array.from({ length: 4 }, async () => {
        let url;
        while ((url = pending.shift()))
          try {
            const anchors = sectionAnchors(await fetcher(url));
            if (!Object.keys(anchors).length)
              unavailable.push({
                url,
                reason:
                  "No anchored headings in the rendered document; use its page URL.",
              });
            results.set(url, {
              anchors,
              anchorsCheckedAt: new Date().toISOString(),
            });
          } catch (error) {
            failed.push({ url, error: errorMessage(error) });
          }
      }),
    );
    const pages = corpus.pages.map((page) => {
      const key = page.url;
      const links = results.get(key);
      // A failed check must not retain a stale verified-link claim.
      return {
        ...page,
        anchors: links?.anchors,
        anchorsCheckedAt: links?.anchorsCheckedAt,
      };
    });
    await atomicJson(join(cache, "corpus.json"), { ...corpus, pages });
    return {
      checked: results.size,
      failed,
      unavailable,
      scope:
        "Rendered heading anchors only. Cached document text and fetchedAt are unchanged.",
    };
  } finally {
    await release();
  }
}
