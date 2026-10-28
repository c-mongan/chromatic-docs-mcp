import { load } from "cheerio";
import { marked } from "marked";
import { createHash } from "node:crypto";
import type { Page } from "./corpus.js";

export function plainText(markdown: string, omitTableHead = false): string {
  const $ = load(marked.parse(markdown, { async: false }));
  $("script,style,img").remove();
  if (omitTableHead) $("thead").remove();
  $("p,div,pre,li,tr,th,td,h1,h2,h3,h4,h5,h6,br").append(" ");
  return $("body").text().replace(/\s+/gu, " ").trim();
}
export function sectionAnchors(html: string): Record<string, string> {
  const $ = load(html);
  const result: Record<string, string> = {};
  $("main h1,main h2,main h3,main h4,main h5,main h6").each((_, el) => {
    const heading = $(el);
    const id =
      heading.attr("id") ?? heading.find("a[href^='#']").attr("href")?.slice(1);
    if (id && id.length <= 300)
      result[id] = heading.text().replace(/\s+/gu, " ").trim();
  });
  return result;
}
// Each search snapshot owns this resolver. Refreshing the snapshot discards its caches.
export function createCitationResolver() {
  const normalizedTitles = new Map<string, string>();
  const indexes = new WeakMap<Record<string, string>, Map<string, string[]>>();
  const normalize = (title: string) => {
    let value = normalizedTitles.get(title);
    if (value === undefined) {
      value = plainText(title).toLowerCase();
      normalizedTitles.set(title, value);
    }
    return value;
  };
  return (
    page: Page,
    section: { id: string; title: string } | undefined,
    excerpt: string,
  ) => {
    let index = page.anchors ? indexes.get(page.anchors) : undefined;
    if (!index) {
      index = new Map<string, string[]>();
      for (const [id, title] of Object.entries(page.anchors ?? {})) {
        const key = normalize(title);
        const ids = index.get(key) ?? [];
        ids.push(id);
        index.set(key, ids);
      }
      if (page.anchors) indexes.set(page.anchors, index);
    }
    const anchors = index.get(section ? normalize(section.title) : "") ?? [];
    const chosen =
      page.anchorsCheckedAt && anchors.length === 1 ? anchors[0] : undefined;
    const url = new URL(page.url);
    url.hash = chosen ?? "";
    return {
      sectionUrl: chosen ? url.href : null,
      linkStatus: chosen ? "verified" : "unverified",
      anchorCheckedAt: chosen ? (page.anchorsCheckedAt ?? null) : null,
      excerptSha256: createHash("sha256").update(excerpt).digest("hex"),
    };
  };
}
export function sectionCitation(
  page: Page,
  section: { id: string; title: string } | undefined,
  excerpt: string,
) {
  return createCitationResolver()(page, section, excerpt);
}

export function plainExcerpt(
  document: string,
  startLine: number,
  endLine: number,
): string {
  const lines = document.split("\n"),
    selected = lines.slice(startLine - 1, endLine).join("\n");
  let fence: { marker: string; length: number; line: string } | undefined;
  for (const line of lines.slice(0, startLine - 1)) {
    const match = line.match(/^ {0,3}(`{3,}|~{3,})(.*)$/);
    if (!match) continue;
    if (!fence)
      fence = { marker: match[1]![0]!, length: match[1]!.length, line };
    else if (
      match[1]![0] === fence.marker &&
      match[1]!.length >= fence.length &&
      !match[2]!.trim()
    )
      fence = undefined;
  }
  if (fence) return plainText(`${fence.line}\n${selected}`);
  if (/^\s*\|/.test(lines[startLine - 1] ?? "")) {
    let first = startLine - 1;
    while (first > 0 && /^\s*\|/.test(lines[first - 1]!)) first--;
    if (first < startLine - 1 && /^[\s|:-]+$/.test(lines[first + 1] ?? ""))
      return plainText(
        `${lines[first]}\n${lines[first + 1]}\n${selected}`,
        true,
      );
  }
  return plainText(selected);
}
