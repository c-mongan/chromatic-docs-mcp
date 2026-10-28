import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import { SERVER_VERSION } from "./version.js";
import { CACHE, loadCorpus, status } from "./corpus.js";

const logSchema = z.object({
  at: z.string(),
  operation: z.string(),
  durationMs: z.number(),
  ok: z.boolean(),
  detail: z.string().optional(),
  count: z.number().optional(),
});

export async function diagnostics(cache = CACHE) {
  let log = "";
  try {
    log = await readFile(join(cache, "events.jsonl"), "utf8");
  } catch (error) {
    if (!(error instanceof Error && "code" in error && error.code === "ENOENT"))
      throw error;
  }
  const events = log.trim()
    ? log
        .trim()
        .split("\n")
        .map((line) => logSchema.parse(JSON.parse(line)))
    : [];
  const operations = [...new Set(events.map((item) => item.operation))].map(
    (operation) => {
      const items = events.filter((item) => item.operation === operation);
      const times = items.map((item) => item.durationMs).sort((a, b) => a - b);
      return {
        operation,
        calls: items.length,
        errors: items.filter((item) => !item.ok).length,
        p95Ms: Math.round(
          times[Math.max(0, Math.ceil(times.length * 0.95) - 1)]!,
        ),
      };
    },
  );
  return {
    ...status(await loadCorpus(cache)),
    serverVersion: SERVER_VERSION,
    observability: {
      destination:
        "Local stderr + bounded .cache/events.jsonl (1 MB plus one rotated file). No external telemetry.",
      metricsWindow: "Current event log only; not lifetime counters.",
      operations,
      recentEvents: events.slice(-20),
    },
  };
}
