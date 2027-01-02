/* Connected apps: the Claude connector and API tokens. */
import { APP_NAME } from "../brand.ts";
import { api } from "./lib/api.ts";
import { errorText } from "./lib/errors.ts";
import { shortDate, words } from "./lib/language.ts";
import { startLanguage, startShell } from "./lib/shell.ts";
import { button, iconButton } from "./ui/button.ts";
import { confirmDialog } from "./ui/dialog.ts";
import { $, box, el, show } from "./ui/dom.ts";
import { copy } from "./ui/links.ts";
import { failure, skeletonWord } from "./ui/loading.ts";
import { run } from "./ui/save.ts";
import { toast } from "./ui/toast.ts";

interface Token {
  id: string;
  name: string;
  prefix: string;
  lastUsedAt: string | null;
}
interface Connection {
  id: string;
  name: string;
  connectedAt: string;
  lastUsedAt: string | null;
}
const CONNECTOR_URL = `${location.origin}/mcp`;

/** Off unless the server has them. */
let hasConnector = false;
let hasTokens = false;
let connections: Connection[] | null = null;
let tokens: Token[] | null = null;
/** The token just made, shown this once. */
let secret: string | null = null;

/** One thing with access, and the button that takes it away. */
function accessRow(input: { name: string; prefix?: string; detail: string; action: string; confirm: string; path: string; removed: string }): HTMLElement {
  const remove = button(input.action, async (self) => {
    if (!(await confirmDialog({ title: input.name, text: input.confirm, confirm: input.action }))) return;
    await run(self, async () => {
      await api("DELETE", input.path);
      toast(input.removed, "done");
      await load();
    });
  }, { variant: "quiet", describe: `${input.action}, ${input.name}` });
  return box("item-row", input.prefix ? el("code", "mono", input.prefix) : null, el("span", "grow", input.name), el("span", "muted num", input.detail), remove);
}

function exampleRequest(): string {
  const items = [{ q: "Which sentence is in the simple present tense?", options: ["A) She is playing", "B) They walk to school"], answer: 1 }];
  return [
    `curl -X POST ${location.origin}/api/forms \\`,
    `  -H "Authorization: Bearer ${secret ?? "fbk_your_token"}" \\`,
    `  -H "Content-Type: application/json" \\`,
    `  -d '${JSON.stringify({ payload: { title: "Std 6 Tense Quiz", points: 1, items } })}'`,
  ].join("\n");
}

function draw() {
  const t = words();
  const copyButton = (text: string) => iconButton("copy", t("action.copy"), () => void copy(text));
  show($("mcp"), el("span", "link-label", "URL"), el("code", "link-url", CONNECTOR_URL), hasConnector && copyButton(CONNECTOR_URL));
  $("mcp").classList.toggle("is-off", !hasConnector);
  $("claude-off").hidden = hasConnector;
  $("how-to").textContent = t(hasConnector ? "apps.howTo" : "apps.offText", { app: APP_NAME });
  $("api").hidden = !hasTokens;
  $<HTMLInputElement>("token-name").placeholder = t("apps.tokenName");
  $("curl").textContent = exampleRequest();
  $("secret").hidden = !secret;
  if (secret) show($("secret-row"), el("code", "link-url", secret), copyButton(secret));

  if (connections) {
    const rows = connections.map(({ id, name, lastUsedAt, connectedAt }) =>
      accessRow({
        name,
        detail: lastUsedAt ? t("apps.used", { date: shortDate(lastUsedAt) }) : t("apps.connected", { date: shortDate(connectedAt) }),
        action: t("apps.disconnect"),
        confirm: t("apps.disconnectConfirm"),
        path: `/api/connections/${id}`,
        removed: t("apps.disconnected", { name }),
      }),
    );
    show($("connections"), ...(rows.length ? rows : [el("p", "muted", t("apps.none"))]));
  }
  if (tokens) {
    const rows = tokens.map(({ id, name, prefix, lastUsedAt }) =>
      accessRow({
        name,
        prefix: `${prefix}…`,
        detail: lastUsedAt ? t("apps.used", { date: shortDate(lastUsedAt) }) : t("apps.neverUsed"),
        action: t("apps.revoke"),
        confirm: t("apps.revokeConfirm"),
        path: `/api/tokens/${id}`,
        removed: t("apps.revoked"),
      }),
    );
    show($("tokens"), ...rows);
  }
}

async function load() {
  try {
    const [apps, keys] = await Promise.all([hasConnector ? api<{ connections: Connection[] }>("GET", "/api/connections") : null, hasTokens ? api<{ tokens: Token[] }>("GET", "/api/tokens") : null]);
    connections = apps?.connections ?? null;
    tokens = keys?.tokens ?? null;
    draw();
  } catch (error) {
    show($(hasTokens ? "tokens" : "connections"), failure(error, () => void load()));
  }
}

$("token-form").onsubmit = (event) => {
  event.preventDefault();
  const name = $<HTMLInputElement>("token-name");
  void run($<HTMLButtonElement>("token-create"), async () => {
    const created = await api<{ token: string }>("POST", "/api/tokens", { name: name.value.trim() || "API token" });
    secret = created.token;
    name.value = "";
    await load();
  });
};

$("tokens").append(skeletonWord());
startLanguage(draw);
startShell()
  .then(({ features }) => {
    hasConnector = features.connector;
    hasTokens = features.apiTokens;
    return load();
  })
  .catch((error) => toast(errorText(error)));
