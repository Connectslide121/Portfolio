// Packs the whole game (code, three.js, fonts) into one HTML file with no requests:
// ../public/kiln-run/index.html, which the portfolio's build publishes at /kiln-run/.
import { build } from "esbuild";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const here = (p) => fileURLToPath(new URL(p, import.meta.url));

const js = await build({
  entryPoints: [here("src/main.js")],
  bundle: true,
  minify: true,
  write: false,
  format: "iife",
  target: "es2020",
  legalComments: "none",
});

const font = (family, weight, file) =>
  `@font-face{font-family:"${family}";font-weight:${weight};src:url(data:font/woff2;base64,${readFileSync(
    here(`node_modules/@fontsource/${file}`)
  ).toString("base64")}) format("woff2")}`;
const fonts = [
  font("Caprasimo", 400, "caprasimo/files/caprasimo-latin-400-normal.woff2"),
  font("Familjen Grotesk", 500, "familjen-grotesk/files/familjen-grotesk-latin-500-normal.woff2"),
].join("\n");

const code = js.outputFiles[0].text.replace(/<\/script/gi, "<\\/script");
const html = readFileSync(here("src/index.html"), "utf8")
  .replace("/*FONTS*/", () => fonts)
  .replace("/*GAME*/", () => code);

mkdirSync(here("../public/kiln-run"), { recursive: true });
writeFileSync(here("../public/kiln-run/index.html"), html);
console.log(`public/kiln-run/index.html: ${Math.round(html.length / 1024)} KB`);
