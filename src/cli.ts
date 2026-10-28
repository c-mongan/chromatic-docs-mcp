import { createServer } from "node:http";
import { refresh, status, errorMessage } from "./corpus.js";
import { refreshVariants } from "./variants.js";
import { refreshSectionLinks } from "./links.js";
import { diagnostics } from "./diagnostics.js";

const command = process.argv[2];
if (command === "refresh") {
  let corpus = await refresh();
  if (
    status(corpus).sources.find((item) => item.source === "storybook")
      ?.refreshHealthy
  )
    corpus = await refreshVariants();
  const result = status(corpus);
  console.log(JSON.stringify(result, null, 2));
  if (
    result.sources.some((source) => !source.complete) ||
    result.variants.some(
      (item) => item.failed.length || item.unavailable.length,
    )
  )
    process.exitCode = 1;
} else if (command === "links") {
  const result = await refreshSectionLinks();
  console.log(JSON.stringify(result, null, 2));
  if (result.failed.length) process.exitCode = 1;
} else if (command === "status") {
  console.log(JSON.stringify(await diagnostics(), null, 2));
} else if (command === "dashboard") {
  const server = createServer(async (req, res) => {
    if (
      !["127.0.0.1:4319", "localhost:4319"].includes(req.headers.host ?? "") ||
      req.method !== "GET"
    ) {
      res.writeHead(403).end("Loopback GET access only");
      return;
    }
    try {
      if (req.url === "/status.json") {
        res.writeHead(200, {
          "Content-Type": "application/json",
          "Cache-Control": "no-store",
        });
        res.end(JSON.stringify(await diagnostics()));
      } else if (req.url === "/") {
        res.writeHead(200, {
          "Content-Type": "text/html; charset=utf-8",
          "Content-Security-Policy":
            "default-src 'none'; script-src 'unsafe-inline'; connect-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'none'",
          "Cache-Control": "no-store",
        });
        res.end(`<!doctype html><html lang="en"><meta charset="utf-8">
<title>Documentation MCP diagnostics</title>
<style>body{font:16px system-ui;max-width:1000px;margin:40px auto;padding:20px}pre{white-space:pre-wrap;overflow-wrap:anywhere}strong{font-size:20px}</style>
<h1>Chromatic + Storybook docs MCP</h1>
<p>Read-only local diagnostics. No external telemetry. Reload to refresh.</p>
<strong id="summary">Loading coverage...</strong><pre id="details"></pre>
<script>fetch('/status.json').then(r=>{if(!r.ok)throw Error('HTTP '+r.status);return r.json()}).then(s=>{
document.querySelector('#summary').textContent=s.sources.map(x=>x.source+': '+x.cached+' pages, '+(x.complete?'complete':'INCOMPLETE')).join(' | ');
document.querySelector('#details').textContent=JSON.stringify(s,null,2);
}).catch(e=>document.querySelector('#summary').textContent='Diagnostics failed: '+e.message)</script></html>`);
      } else {
        res.writeHead(404).end("Not found");
      }
    } catch (error) {
      console.error(errorMessage(error));
      res.writeHead(500).end("Cannot load diagnostics; see server stderr");
    }
  });
  server.listen(4319, "127.0.0.1", () =>
    console.log("Diagnostics: http://127.0.0.1:4319"),
  );
  server.on("error", (error) => {
    console.error(errorMessage(error));
    process.exitCode = 1;
  });
} else {
  throw new Error("Usage: cli.js refresh | links | status | dashboard");
}
