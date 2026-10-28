import { z } from "zod";

export const rendererSchema = z.enum([
  "react",
  "vue",
  "angular",
  "svelte",
  "web-components",
]);
export const languageSchema = z.enum(["ts", "js"]);
export type Renderer = z.infer<typeof rendererSchema>;
export type Language = z.infer<typeof languageSchema>;
export const contextSchema = z.object({
  renderer: rendererSchema.optional(),
  language: languageSchema.optional(),
});
export type DocContext = z.infer<typeof contextSchema>;
export const rendererLabels: Record<Renderer, string> = {
  react: "React",
  vue: "Vue",
  angular: "Angular",
  svelte: "Svelte",
  "web-components": "Web Components",
};
export const variantReportSchema = z.object({
  renderer: rendererSchema,
  language: languageSchema,
  version: z.string(),
  discovered: z.number(),
  refreshed: z.number(),
  failed: z.array(z.object({ url: z.string(), error: z.string() })),
  unavailable: z.array(z.object({ url: z.string(), reason: z.string() })),
  finishedAt: z.string(),
});

export function frameworkRenderer(url: string): Renderer | undefined {
  const name = new URL(url).pathname.match(
    /\/get-started\/frameworks\/([^/]+)/,
  )?.[1];
  if (!name) return undefined;
  if (/^(react|nextjs)/.test(name)) return "react";
  if (/^vue/.test(name)) return "vue";
  if (/^angular/.test(name)) return "angular";
  if (/^svelte/.test(name)) return "svelte";
  if (/^web-components/.test(name)) return "web-components";
  return undefined;
}
export function isFrameworkPage(url: string): boolean {
  return /\/get-started\/frameworks\//.test(new URL(url).pathname);
}
export function validatesVariant(
  text: string,
  version: string,
  renderer: Renderer,
  language: Language,
): boolean {
  const header = text.split("\n")[0] ?? "";
  return (
    header.includes(`**${version.replace(/\s+\(.+\)$/, "")}**`) &&
    header.includes(`**${rendererLabels[renderer]}**`) &&
    header.includes(`**${language === "ts" ? "TypeScript" : "JavaScript"}**`) &&
    /^# .+/m.test(text)
  );
}

export function pageContext(page: {
  source: string;
  fetchedFrom: string;
  renderer?: Renderer;
  language?: Language;
}): DocContext {
  if (page.source !== "storybook") return {};
  const query = new URL(page.fetchedFrom).searchParams;
  return {
    renderer: isFrameworkPage(page.fetchedFrom)
      ? frameworkRenderer(page.fetchedFrom)
      : (page.renderer ?? rendererSchema.safeParse(query.get("renderer")).data),
    language:
      page.language ?? languageSchema.safeParse(query.get("language")).data,
  };
}
export function matchesContext(
  page: Parameters<typeof pageContext>[0],
  context: DocContext,
): boolean {
  // Chromatic product docs apply across renderers; Storybook examples must match.
  if (page.source !== "storybook" || (!context.renderer && !context.language))
    return true;
  const actual = pageContext(page);
  return (
    (!context.renderer || context.renderer === actual.renderer) &&
    (!context.language || context.language === actual.language)
  );
}
export function variantId(
  baseId: string,
  renderer: Renderer,
  language: Language,
): string {
  return renderer === "react" && language === "ts"
    ? baseId
    : `${baseId}@${renderer}:${language}`;
}
