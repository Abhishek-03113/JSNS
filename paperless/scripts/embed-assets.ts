/**
 * Writes src/generated/assets.ts: the pages, stylesheet, browser scripts (bundled per page) and SQL
 * migrations as plain string constants. Bundlers such as Vercel's then carry them with no
 * file reads or text-import support needed at runtime.
 *
 * Fonts for PDF reports go to src/generated/fonts.ts the same way.
 *
 *   bun run embed          write the files
 *   bun run embed --check  exit 1 if a file is out of date (used by the tests)
 */
import { readdirSync, readFileSync } from "node:fs";
import { basename, join, relative } from "node:path";
import type { BunPlugin } from "bun";
import { APP_NAME, GITHUB_URL, OPERATOR, PORTFOLIO_URL, SUPPORT_EMAIL } from "../src/brand.ts";

const root = join(import.meta.dir, "..");
const web = join(root, "src", "web");
const OUT = join(root, "src", "generated", "assets.ts");
const FONTS_OUT = join(root, "src", "generated", "fonts.ts");

/** Each page is <name>.html with its own script, bundled from <name>.ts. */
const PAGES = ["login", "builder", "forms", "connectors", "school"];
/** Text only, open to everyone. */
const LEGAL_PAGES = ["privacy", "terms", "delete-account"];
/** Wording a page shows by a key the server sends, so the page's own code doesn't name it. */
const SENT_BY_SERVER: Record<string, string[]> = { school: ["report."] };

async function bundle(entry: string, plugins: BunPlugin[] = []): Promise<string> {
  const out = await Bun.build({ entrypoints: [join(web, entry)], target: "browser", minify: true, plugins });
  if (!out.success) throw new Error(`Bundling ${entry} failed:\n` + out.logs.join("\n"));
  return out.outputs[0]!.text();
}

/** Keeps only the wording `isUsed` accepts. Every page would otherwise carry the words of the whole app. */
const wording = (isUsed: (key: string) => boolean): BunPlugin => ({
  name: "wording",
  setup(build) {
    build.onLoad({ filter: /[\\/]school[\\/]messages[\\/]\w+\.ts$/ }, async ({ path }) => {
      const area = basename(path, ".ts");
      const messages = (await import(path))[area] as Record<string, readonly string[]>;
      return { contents: `export const ${area} = ${JSON.stringify(Object.fromEntries(Object.entries(messages).filter(([key]) => isUsed(key))))};`, loader: "js" };
    });
  },
});

/**
 * A page's script with the wording it can show: keys written out in its code or HTML, and all keys under a
 * start such as "food." that the code completes while running.
 */
async function pageScript(page: string, html: string): Promise<string> {
  const code = (await bundle(`${page}.ts`, [wording(() => false)])) + html;
  const named = new Set<string>();
  const starts = [...(SENT_BY_SERVER[page] ?? [])];
  for (const [, text, end] of code.matchAll(/["'`]([a-zA-Z]+\.[\w.-]*)(\$\{|["'`])/g)) {
    if (end === "${" || text!.endsWith(".")) starts.push(text!);
    else named.add(text!);
  }
  return bundle(`${page}.ts`, [wording((key) => named.has(key) || starts.some((start) => key.startsWith(start)))]);
}

export async function renderAssets(): Promise<string> {
  const read = (p: string) => Bun.file(p).text();
  const hash = (body: string) => new Bun.CryptoHasher("sha256").update(body).digest("hex").slice(0, 12);
  const asset = (body: string, type: string) => ({ body, type, hash: hash(body) });
  const assets: Record<string, { body: string; type: string; hash: string }> = {
    "styles.css": asset(await bundle(join("styles", "index.css")), "text/css; charset=utf-8"),
    "favicon.svg": asset(await read(join(web, "favicon.svg")), "image/svg+xml"),
    "logo.svg": asset(await read(join(web, "logo.svg")), "image/svg+xml"),
  };
  // Every page shares head.html and ends with credit.html, or has it at {{CREDIT}}. Signed-in pages share header.html. {{art/name.svg}} puts a drawing in the page, where its words can change language. Pages take the app's name from src/brand.ts and point at /assets/<name>?v=<hash>, so assets can be cached forever and still update.
  const [head, header, credit] = await Promise.all(["head.html", "header.html", "credit.html"].map((name) => read(join(web, name))));
  const maker = credit!.trim().replace("{{PORTFOLIO_URL}}", PORTFOLIO_URL).replace("{{GITHUB_URL}}", GITHUB_URL);
  const withCredit = (html: string) => (html.includes("{{CREDIT}}") ? html.replace("{{CREDIT}}", maker) : html.replace("</body>", `${maker}\n</body>`));
  const withArt = (html: string) => html.replace(/\{\{(art\/[\w-]+\.svg)\}\}/g, (_, name: string) => readFileSync(join(web, name), "utf8").trim());
  const versioned = (html: string) =>
    html.replace(/\/assets\/([a-z0-9.-]+)(?=["'])/g, (m, name: string) => (assets[name] ? `/assets/${name}?v=${assets[name]!.hash}` : m));
  for (const page of PAGES) {
    const html = withCredit(withArt(await read(join(web, `${page}.html`)))).replace("{{HEAD}}", head!.trim()).replace("{{HEADER}}", header!.trim()).replaceAll("{{APP_NAME}}", APP_NAME).replace(/\n\s+/g, "\n");
    assets[`${page}.js`] = asset(await pageScript(page, html), "text/javascript; charset=utf-8");
    assets[`${page}.html`] = asset(versioned(html), "text/html; charset=utf-8");
  }
  for (const page of LEGAL_PAGES) {
    const html = withCredit(await read(join(web, `${page}.html`))).replace("{{HEAD}}", head!.trim()).replaceAll("{{APP_NAME}}", APP_NAME).replaceAll("{{OPERATOR}}", OPERATOR).replaceAll("{{SUPPORT_EMAIL}}", SUPPORT_EMAIL);
    assets[`${page}.html`] = asset(versioned(html.replace(/\n\s+/g, "\n")), "text/html; charset=utf-8");
  }
  const migrationsDir = join(root, "migrations");
  const migrations = [];
  for (const name of readdirSync(migrationsDir).filter((f) => f.endsWith(".sql")).sort()) {
    migrations.push({ name, sql: await read(join(migrationsDir, name)) });
  }
  return [
    "// Generated by scripts/embed-assets.ts from src/web/ and migrations/. Do not edit; run `bun run embed`.",
    "",
    "export const ASSETS: Record<string, { body: string; type: string; hash: string }> = " + JSON.stringify(assets, null, 2) + ";",
    "",
    "export const MIGRATIONS: { name: string; sql: string }[] = " + JSON.stringify(migrations, null, 2) + ";",
    "",
  ].join("\n");
}

export async function renderFonts(): Promise<string> {
  const font = async (weight: string) => Buffer.from(await Bun.file(join(root, "src", "documents", "fonts", `NotoSansDevanagari-${weight}.ttf`)).arrayBuffer()).toString("base64");
  return [
    "// Generated by scripts/embed-assets.ts from src/documents/fonts/. Do not edit; run `bun run embed`.",
    "",
    "export const FONTS = {",
    `  regular: Buffer.from("${await font("Regular")}", "base64"),`,
    `  bold: Buffer.from("${await font("Bold")}", "base64"),`,
    "};",
    "",
  ].join("\n");
}

if (import.meta.main) {
  for (const [path, next] of [
    [OUT, await renderAssets()],
    [FONTS_OUT, await renderFonts()],
  ] as const) {
    const current = await Bun.file(path).text().catch(() => "");
    if (current === next) continue;
    const name = relative(root, path);
    if (process.argv.includes("--check")) {
      console.error(`${name} is out of date. Run \`bun run embed\`.`);
      process.exit(1);
    }
    await Bun.write(path, next);
    console.log(`Wrote ${name}`);
  }
}
