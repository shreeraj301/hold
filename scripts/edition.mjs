// Build an offline edition of the same shadow-root game as the web app.
import { build } from "vite";
import { readFileSync, writeFileSync } from "node:fs";
const read = (p) => readFileSync(p, "utf8");
const fonts = [
  ["Inter Variable", "inter"],
  ["Mona Sans Variable", "mona-sans"],
  ["Commit Mono", ""],
]
  .map(([family, id]) => {
    const path = id
      ? "node_modules/@fontsource-variable/" + id + "/files/" + id + "-latin-wght-normal.woff2"
      : "src/game/fonts/CommitMono.woff2";
    return (
      '@font-face{font-family:"' +
      family +
      '";src:url(data:font/woff2;base64,' +
      readFileSync(path).toString("base64") +
      ");font-weight:100 900;font-display:swap}"
    );
  })
  .join("");
const bundle = await build({
  configFile: false,
  build: {
    write: false,
    minify: true,
    lib: { entry: "src/game/engine.ts", name: "Hold", formats: ["iife"] },
  },
});
const script = bundle[0].output[0].code;
const html = `<!doctype html><html lang="en"><meta charset="utf-8"><title>Hold</title>
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="theme-color" content="#f3f1e9">
<link rel="icon" href="data:image/svg+xml,${encodeURIComponent(read("public/favicon.svg"))}">
<style>body{margin:0;background:#f3f1e9}${fonts}</style>
<div id="game"></div><template id="layout"><style>${read("src/game/field.css")}</style><div class="field-app menu">${read("src/game/field.html")}</div></template>
<script>${script}
const root=document.getElementById('game').attachShadow({mode:'open'});
root.append(document.getElementById('layout').content.cloneNode(true));
Hold.createGame(root.querySelector('.field-app'));
</script></html>`;
writeFileSync("standalone/Hold-Edition.html", html);
