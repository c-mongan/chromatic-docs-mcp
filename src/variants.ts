import { sectionAnchors } from "./evidence-text.js";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { lock } from "proper-lockfile";
import {
  CACHE,
  atomicJson,
  errorMessage,
  fetchText,
  loadCorpus,
  type FetchText,
  type Corpus,
} from "./corpus.js";
import {
  rendererSchema,
  languageSchema,
  variantId,
  frameworkRenderer,
  isFrameworkPage,
  validatesVariant,
} from "./context.js";

export { validatesVariant } from "./context.js";

// Explicit refresh only. The same lock as the base refresh serializes all cache writers.
export async function refreshVariants(
  cache = CACHE,
  fetcher: FetchText = fetchText,
) {
  const release = await lock(cache, {
    lockfilePath: join(cache, "refresh.lock"),
    stale: 10_000,
    update: 2_000,
    retries: 0,
  });
  try {
    const corpus = await loadCorpus(cache);
    const report = corpus.reports.find((item) => item.source === "storybook");
    if (!report || report.discoveryErrors.length || report.failed.length)
      throw new Error(
        "Refresh the base Storybook catalogue successfully before variants.",
      );
    const bases = corpus.pages.filter(
      (page) => page.source === "storybook" && !page.id.includes("@"),
    );
    if (!bases.length) throw new Error("No base Storybook pages to refresh.");
    const pages = new Map(corpus.pages.map((page) => [page.id, page]));
    // Fixed-framework pages are not examples of another renderer just because the export accepts that query.
    for (const [id, page] of pages)
      if (
        id.includes("@") &&
        isFrameworkPage(page.url) &&
        (frameworkRenderer(page.url) !== page.renderer ||
          page.language === "ts")
      )
        pages.delete(id);
    const reports: NonNullable<Corpus["variantReports"]> = [];
    for (const renderer of rendererSchema.options)
      for (const language of languageSchema.options) {
        if (renderer === "react" && language === "ts") continue;
        const targets = bases.filter(
          (page) =>
            !isFrameworkPage(page.url) ||
            (language === "js" && frameworkRenderer(page.url) === renderer),
        );
        const result = {
          renderer,
          language,
          version: report.version,
          discovered: targets.length,
          refreshed: 0,
          failed: [] as { url: string; error: string }[],
          unavailable: [] as { url: string; reason: string }[],
          finishedAt: "",
        };
        const pending = [...targets];
        await Promise.all(
          Array.from({ length: 4 }, async () => {
            let base;
            while ((base = pending.shift())) {
              const id = variantId(base.id, renderer, language);
              const fetchedFrom = `${base.url}.md?renderer=${renderer}&language=${language}`;
              try {
                const text = await fetcher(fetchedFrom);
                if (
                  !validatesVariant(text, report.version, renderer, language)
                ) {
                  result.unavailable.push({
                    url: fetchedFrom,
                    reason:
                      "Export did not confirm the requested version, renderer, language, and document body.",
                  });
                  // Retain a last-good page, but report its age and the failed validation.
                  continue;
                }
                const previous = pages.get(id);
                if (
                  previous &&
                  previous.text.length > 500 &&
                  text.length < previous.text.length * 0.4
                )
                  throw new Error(
                    "Variant body shrank by more than 60%; last-good page retained.",
                  );
                pages.set(id, {
                  ...base,
                  id,
                  renderer,
                  language,
                  text,
                  fetchedFrom,
                  anchors: sectionAnchors(
                    await fetcher(
                      `${base.url}?renderer=${renderer}&language=${language}`,
                    ),
                  ),
                  anchorsCheckedAt: new Date().toISOString(),
                  url: `${base.url}?renderer=${renderer}&language=${language}`,
                  version: report.version,
                  fetchedAt: new Date().toISOString(),
                  sha256: createHash("sha256").update(text).digest("hex"),
                });
                result.refreshed++;
              } catch (error) {
                result.failed.push({
                  url: fetchedFrom,
                  error: errorMessage(error),
                });
              }
            }
          }),
        );
        result.finishedAt = new Date().toISOString();
        reports.push(result);
        // Checkpoint each variant so interrupted refreshes retain completed work.
        await atomicJson(join(cache, "corpus.json"), {
          ...corpus,
          pages: [...pages.values()],
          variantReports: [
            ...(corpus.variantReports ?? []).filter(
              (old) =>
                !reports.some(
                  (item) =>
                    item.renderer === old.renderer &&
                    item.language === old.language,
                ),
            ),
            ...reports,
          ],
        });
      }
    return loadCorpus(cache);
  } finally {
    await release();
  }
}
