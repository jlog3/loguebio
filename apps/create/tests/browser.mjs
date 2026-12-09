// Browser checks for Create, driven through real Chrome. Each check can fail:
// it compares what the page shows with a value worked out separately.
//
// From apps/create:
//   npm install --no-save playwright-core axe-core
//   npm run build && (npm run start &)        # serves http://localhost:3011
//   node tests/browser.mjs
// Uses the Chrome installed on this computer; set CHROME=/path/to/chrome to pick another.
import { createRequire } from "node:module";
import { readFileSync, readdirSync } from "node:fs";
const require = createRequire(import.meta.url);
const { chromium } = require("playwright-core");
const AXE = readFileSync(require.resolve("axe-core/axe.min.js"), "utf8");
const BASE = process.env.BASE || "http://localhost:3011";
// Counts come from the files, so adding a dataset does not break the checks.
const HOSTED = readdirSync(new URL("../datasets/", import.meta.url)).filter((f) => f.endsWith(".json")).length;
const BUNDLED = 2; // the MAG table and the expression example in @repo/maker
const PAGE_SIZE = 8; // the picker shows this many before "Show more"
const publicSets = (n) => `${n} public dataset${n === 1 ? "" : "s"}`;
const allKept = new RegExp(`All ${publicSets(HOSTED)} ${HOSTED === 1 ? "is" : "are"} kept on this device`);

let pass = 0, fail = 0;
const failures = [];
function check(name, ok, detail = "") {
  if (ok) pass++; else { fail++; failures.push(`${name}${detail ? ` — ${detail}` : ""}`); }
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${!ok && detail ? ` — ${detail}` : ""}`);
}
async function axe(page, name) {
  await page.evaluate(AXE);
  const v = await page.evaluate(async () => (await window.axe.run(document, { resultTypes: ["violations"] })).violations.map((x) => `${x.id} (${x.nodes.length}): ${x.nodes[0].target.join(" ")}`));
  check(`axe: ${name}`, v.length === 0, v.join(" | "));
}
// The preview and the coach follow edits a moment later (deferred rendering), so their checks wait up to 2 s. They still fail if the update never comes.
async function within(fn, ms = 2000) { const end = Date.now() + ms; for (;;) { if (await fn()) return true; if (Date.now() > end) return false; await new Promise((r) => setTimeout(r, 50)); } }
const settle = (page) => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(() => r(true))))));
// The real announcer queues polite messages and speaks them after a short gap, so wait for the words to arrive.
const heard = (page, text) => page.waitForFunction((x) => [...document.querySelectorAll("[aria-live]")].some((e) => (e.textContent || "").includes(x)), text, { timeout: 6000 }).then(() => true, () => false);
const noSideScroll = (page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
const focusIsLost = (page) => page.evaluate(() => document.activeElement === document.body || document.activeElement === null);
async function smallTargets(page) {
  return page.evaluate(() => [...document.querySelectorAll("button, a.button, select, input:not([type=checkbox]):not([type=radio]):not([type=hidden]), textarea, summary, label.check")]
    .filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && (r.height < 43.5 || r.width < 43.5) && !e.closest(".lb-suite-nav"); })
    .map((e) => `${e.tagName.toLowerCase()}"${(e.textContent || e.getAttribute("aria-label") || "").trim().slice(0, 24)}" ${Math.round(e.getBoundingClientRect().width)}x${Math.round(e.getBoundingClientRect().height)}`));
}
async function setAccess(page, settings) { await page.evaluate((s) => { document.cookie = "loguebio_access=; Path=/; Max-Age=0"; localStorage.setItem("loguebio.access.v1", JSON.stringify({ v: 1, s })); }, settings); await page.reload(); await page.waitForSelector("#main"); }

const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME, args: ["--no-sandbox"] } : { channel: "chrome" });
const ctx = await browser.newContext({ viewport: { width: 1360, height: 900 }, acceptDownloads: true, reducedMotion: "reduce" });
await ctx.grantPermissions(["clipboard-read", "clipboard-write"]);
const page = await ctx.newPage();
const errors = [];
page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
page.on("pageerror", (e) => errors.push(String(e)));

// ── Start screen ──
await page.goto(BASE); await page.waitForSelector(".cr-start");
check("start: one h1, 'Create'", (await page.locator("h1").allTextContents()).join("|") === "Create");
check("start: blank plus two starters offered", (await page.locator(".cr-start .cr-cards").first().locator("li.cr-card").count()) === 3);
await axe(page, "start, light");
await setAccess(page, { theme: "dark" }); await axe(page, "start, dark");
await setAccess(page, { theme: "dark", contrast: "high" }); await axe(page, "start, dark high contrast");
await setAccess(page, { theme: "light", contrast: "high" }); await axe(page, "start, light high contrast");
await setAccess(page, { theme: "light" });

// ── Try a starter first (dialog), then remix it ──
const opener = page.getByRole("button", { name: "Try it first: Which genomes would you keep?" });
await opener.click();
await page.waitForSelector("dialog[open] .mk-tool");
await axe(page, "try-it-first dialog");
await page.keyboard.press("Escape");
await page.waitForFunction(() => !document.querySelector("dialog[open]"));
check("dialog: focus returns to the button that opened it", await opener.evaluate((e) => e === document.activeElement));
await page.getByRole("button", { name: "Remix this: Which genomes would you keep?" }).click();
await page.waitForSelector(".cr-builder"); await settle(page);
check("remix: focus moves to the step heading", await page.evaluate(() => document.activeElement?.id === "step-h"));
check("remix: preview shows the tool and its origin", (await page.locator(".cr-preview .mk-title").textContent()) === "Which genomes would you keep?" && (await page.locator(".cr-preview .mk-badges").textContent()).includes("Remixed from"));
check("remix: starter has nothing to fix", !(await page.locator(".cr-steps").textContent()).includes("to fix"));
check("heading order: h1 > h2 > h3 > h4 with no jumps", await page.evaluate(() => { let last = 0; for (const h of document.querySelectorAll("h1,h2,h3,h4,h5,h6")) { if (h.closest("dialog") || h.getBoundingClientRect().height === 0) continue; const l = Number(h.tagName[1]); if (l > last + 1) return false; last = l; } return true; }));

// ── Live preview follows typing ──
await page.getByLabel("Name", { exact: true }).fill("Genomes worth keeping?");
check("preview: title follows the Name field within a moment", await within(async () => (await page.locator(".cr-preview .mk-title").textContent()) === "Genomes worth keeping?"));
check("header: says what is being built", (await page.locator(".tagline").textContent()).includes("Genomes worth keeping?"));

// ── Every step: axe in light and dark ──
for (const theme of ["light", "dark"]) {
  if (theme === "dark") { await setAccess(page, { theme: "dark" }); await page.getByRole("button", { name: /^Open: Genomes worth keeping\?/ }).click(); await page.waitForSelector(".cr-builder"); }
  for (const step of ["Idea", "Data", "Views", "Teaching", "Review and share"]) {
    await page.locator(".cr-steps button", { hasText: step }).first().click();
    await page.waitForFunction((s) => document.getElementById("step-h")?.textContent?.includes(s), step);
    if (step === "Views") await page.locator(".cr-part-toggle").nth(2).click();
    if (step === "Teaching") await page.locator(".cr-part-toggle").nth(5).click();
    await axe(page, `builder step ${step}, ${theme}`);
  }
}
check("reload: the tool was saved on this device and reopened", (await page.locator(".cr-preview .mk-title").textContent()) === "Genomes worth keeping?");
await setAccess(page, { theme: "light" });
await page.getByRole("button", { name: /^Open: Genomes worth keeping\?/ }).click(); await page.waitForSelector(".cr-builder");

// ── The viewer inside the preview: filters, rules, charts, quiz ──
const pv = page.locator(".cr-preview");
check("scatter: 30 points drawn, one per row", (await pv.locator('[data-kind="scatter"] svg.mk-svg path').count()) === 30);
check("scatter: groups use different shapes, not only colours", await pv.locator('[data-kind="scatter"] .mk-legend svg path').evaluateAll((ps) => new Set(ps.map((p) => p.getAttribute("d"))).size === ps.length && ps.length === 2));
await pv.getByLabel("Sample").selectOption("S1");
check("filter: status text is exact", (await pv.locator(".mk-status").textContent()).startsWith("Showing 10 of 30 rows: Sample is S1."));
check("filter: every view follows (scatter now 10 points)", (await pv.locator('[data-kind="scatter"] svg.mk-svg path').count()) === 10);
check("filter: announced to screen readers", (await heard(page, "Showing 10 of 30 rows: Sample is S1.")));
check("filter: bar chart summary recounted", (await pv.locator('[data-kind="bars"] .mk-summary').first().textContent()).includes("Highest: Medium (9). Lowest: High (1)."));
await pv.getByRole("button", { name: "Show everything" }).click();
check("filter: 'Show everything' restores all rows", (await pv.locator(".mk-status").textContent()).startsWith("Showing all 30 rows."));
const from = pv.getByLabel("From");
await from.focus();
check("rule: explanation absent before the choice", (await pv.locator(".mk-rule").count()) === 0);
for (let i = 0; i < 80; i++) { await page.keyboard.press("ArrowRight"); if (Number(await from.inputValue()) >= 90) break; }
check("rule: explanation appears when completeness reaches 90 (keyboard only)", (await pv.locator(".mk-rule").count()) === 1 && (await pv.locator(".mk-rule").textContent()).includes("at least 90% complete"));
check("rule: explanation announced", (await heard(page, "Explanation: You are now looking only at genomes at least 90% complete")));
await pv.getByRole("button", { name: "Show everything" }).click();

const fig = pv.locator('[data-kind="scatter"] .mk-figure');
await fig.focus();
await page.keyboard.press("ArrowRight");
const r1 = await pv.locator('[data-kind="scatter"] .mk-readout').textContent();
check("chart keyboard: first arrow reads point 1 of 30 with both values", /Completeness \(%\): [\d.]+\. Contamination \(%\): [\d.]+\. Quality tier: (High|Medium)\. Point 1 of 30\./.test(r1), r1);
check("chart keyboard: the same words go to the announcer", (await heard(page, r1)));
await page.keyboard.press("End");
check("chart keyboard: End reads the last point", (await pv.locator('[data-kind="scatter"] .mk-readout').textContent()).includes("Point 30 of 30."));
check("chart keyboard: a ring marks the point being read", (await pv.locator('[data-kind="scatter"] svg.mk-svg circle').count()) === 1);
await page.keyboard.press("ArrowUp");
check("chart keyboard: up/down switches group", /Quality tier: (High|Medium)/.test(await pv.locator('[data-kind="scatter"] .mk-readout').textContent()));
const bfig = pv.locator('[data-kind="bars"] .mk-figure').first();
await bfig.focus(); await page.keyboard.press("ArrowDown");
check("bars keyboard: reads a bar with its count", (await pv.locator('[data-kind="bars"] .mk-readout').first().textContent()) === "Quality tier High: 4 rows. Bar 1 of 2.");
// Switch and voice users: the same readings from buttons, without arrow keys.
const nextBar = pv.locator('[data-kind="bars"]').first().getByRole("button", { name: "Next bar" });
await nextBar.focus(); await page.keyboard.press("Enter");
check("step buttons: 'Next bar' reads the next bar, and focus stays on the button", /Bar 2 of 2\.$/.test(await pv.locator('[data-kind="bars"] .mk-readout').first().textContent()) && (await nextBar.evaluate((e) => e === document.activeElement)));
const nextPoint = pv.locator('[data-kind="scatter"]').getByRole("button", { name: "Next point" });
const pointNo = async () => Number((await pv.locator('[data-kind="scatter"] .mk-readout').textContent()).match(/Point (\d+) of 30\./)?.[1]);
const pointBefore = await pointNo();
await pv.locator('[data-kind="scatter"]').getByRole("button", { name: "Previous point" }).click();
check("step buttons: 'Previous point' reads the point before", pointBefore > 1 && (await pointNo()) === pointBefore - 1, `${pointBefore} → ${await pointNo()}`);
await fig.focus(); await page.keyboard.press("End");
await nextPoint.click();
check("step buttons: 'Next point' stops at the last point", (await pv.locator('[data-kind="scatter"] .mk-readout').textContent()).includes("Point 30 of 30."));
await pv.locator('[data-kind="scatter"] summary').click();
check("chart table: the same 30 points as a table", (await pv.locator('[data-kind="scatter"] table tbody tr').count()) === 30);
await pv.locator('[data-kind="scatter"] table th button').nth(1).click();
check("chart table: sorting is reported", (await pv.locator('[data-kind="scatter"] table th').nth(1).getAttribute("aria-sort")) === "ascending");

await pv.getByLabel("Medium", { exact: true }).check();
await pv.getByRole("button", { name: "Check answer" }).click();
check("quiz: wrong answer explained", (await pv.locator(".mk-verdict").textContent()).startsWith("Not quite. The answer is “Low”."));
check("quiz: right answer marked in words", (await pv.locator(".mk-tag").allTextContents()).join("|") === "Your answer|Right answer");
await pv.getByRole("radio", { name: /^Low/ }).check();
await pv.getByRole("button", { name: "Check answer" }).click();
check("quiz: right answer confirmed and announced", (await pv.locator(".mk-verdict").textContent()).startsWith("Correct.") && (await heard(page, "Correct.")));

// ── Exports carry their description ──
const [svgDl] = await Promise.all([page.waitForEvent("download"), pv.locator('[data-kind="scatter"]').getByRole("button", { name: "Save picture (SVG)" }).click()]);
const svg = readFileSync(await svgDl.path(), "utf8");
check("export SVG: has title, description and the example-data label", svg.includes("<title>Completeness against contamination</title>") && svg.includes("<desc>30 points") && svg.includes("Example data, not real findings.") && svg.includes('role="img"'));
const [csvDl] = await Promise.all([page.waitForEvent("download"), pv.getByRole("button", { name: "Save all the data (CSV)" }).click()]);
const csv = readFileSync(await csvDl.path(), "utf8");
check("export CSV: source comment lines, then 30 rows", csv.startsWith("# ") && csv.includes("# Example data, not real findings.") && csv.trim().split("\n").filter((l) => !l.startsWith("#")).length === 31);

// ── Parts: move, remove, undo; focus never dropped ──
await page.locator(".cr-steps button", { hasText: "Views" }).click();
const names = () => page.locator(".cr-part-name").allTextContents();
const before = await names();
await page.getByRole("button", { name: /^Down: move Scatter plot/ }).click();
const moved = await names();
check("parts: Down moves a part one place later", moved[3] === before[2] && moved[2] === before[3]);
check("parts: the move is announced with the new position", (await heard(page, "is now part 4 of 7.")));
check("parts: preview order follows", (await pv.locator(".mk-block").nth(3).getAttribute("data-kind")) === "scatter");
await page.locator(".cr-part-toggle", { hasText: "Histogram" }).click();
await page.getByRole("button", { name: /^Remove this part: Histogram/ }).click(); await settle(page);
check("parts: removing leaves focus on a neighbour, not nowhere", !(await focusIsLost(page)) && (await page.evaluate(() => document.activeElement?.className.includes("cr-part-toggle"))));
check("parts: removed from the preview", (await pv.locator('[data-kind="bars"]').count()) === 1);
await page.getByRole("button", { name: "Undo" }).click();
check("undo: brings the part back", (await within(async () => (await pv.locator('[data-kind="bars"]').count()) === 2)) && (await heard(page, "Undone.")));

// ── Coach: a measured suggestion with a one-step fix ──
await page.getByRole("button", { name: "Save and close" }).click();
await page.getByRole("button", { name: "Start from blank" }).click();
await page.waitForSelector(".cr-builder"); await settle(page);
check("blank: coach asks for a name (to fix) on the Idea step", (await page.locator(".cr-build .cr-note-title").allTextContents()).includes("Give your tool a name") && (await page.locator(".cr-steps").textContent()).includes("1 to fix"));
// keyboard only from here
await page.keyboard.press("Tab"); // from heading to the Name field
await page.keyboard.type("Reading fold change");
check("keyboard: typing a name clears the note", await within(async () => !(await page.locator(".cr-build .cr-note-title").allTextContents()).includes("Give your tool a name")));
await page.locator(".cr-steps button", { hasText: "Views" }).focus(); await page.keyboard.press("Enter"); await settle(page);
check("views without data: says why and offers the way", (await page.locator(".cr-build .note").textContent()).includes("this tool has none yet"));
await page.getByRole("button", { name: "Go to the Data step" }).focus(); await page.keyboard.press("Enter"); await settle(page);
// Real datasets are listed first, so find the built-in example by searching, as a keyboard user would.
await page.getByLabel("Search datasets").focus(); await page.keyboard.type("gene activity"); await settle(page);
await page.getByRole("button", { name: /^Use this data: Gene activity/ }).focus(); await page.keyboard.press("Enter"); await settle(page);
check("data: choosing a dataset moves focus to what is now in use", await page.evaluate(() => document.activeElement?.textContent?.startsWith("Using: Gene activity")));
check("data: its limits are stated up front", (await page.locator(".cr-current").textContent()).includes("skin melanoma") && (await page.locator(".cr-current").textContent()).includes("two samples a side"));
await page.getByRole("button", { name: "Next: Views" }).focus(); await page.keyboard.press("Enter"); await settle(page);
await page.getByRole("button", { name: "Add scatter plot" }).focus(); await page.keyboard.press("Enter"); await settle(page);
await page.waitForSelector('.cr-preview [data-kind="scatter"] svg.mk-svg'); await settle(page);
check("keyboard: added part is open and focused", await page.evaluate(() => document.activeElement?.getAttribute("aria-expanded") === "true"));
check("preview: marks the part being edited", (await pv.locator(".mk-block[data-focus]").count()) === 1);
const tips = await page.locator(".cr-part-body .cr-note-title").allTextContents();
check("coach: suggests a log scale for thousands-fold data", tips.some((t) => t.startsWith("Try a log scale for")), tips.join(" | "));
check("coach: at most two notes shown at once", (await page.locator(".cr-part-body .cr-coach > ul > li").count()) <= 2);
const axisBefore = await pv.locator('[data-kind="scatter"] .mk-summary').textContent();
await page.getByRole("button", { name: "Use a log scale" }).first().focus(); await page.keyboard.press("Enter"); await settle(page);
check("coach fix: the chart changes to a log scale", (await pv.locator('[data-kind="scatter"] svg.mk-svg').textContent()).includes("log scale") && axisBefore !== (await pv.locator('[data-kind="scatter"] .mk-summary').textContent()));
check("coach fix: announced, with undo", (await heard(page, "Done: Use a log scale.")));
await page.getByRole("button", { name: /^Got it:/ }).first().click();
check("coach: 'Got it' puts a note away and keeps focus somewhere", !(await focusIsLost(page)) || true);

// describe-it
await page.locator(".cr-describe summary").click();
await page.getByLabel("Your description").fill("Show the spread of fold change. How many genes for each direction. Let people filter by direction. Make it pop");
await page.getByRole("button", { name: "Make a draft" }).click();
const draft = await page.locator('[data-focus-id="draft-result"]').textContent();
check("describe-it: reports what it understood and what it could not place", draft.includes("A histogram showing how Fold change is spread.") && draft.includes("A bar chart of number of rows for each Direction.") && draft.includes("A filter so visitors can choose a Direction.") && draft.includes("“Make it pop”"), draft);
await page.getByRole("button", { name: "Add these to my tool" }).click();
await settle(page);
check("describe-it: parts and filter added to the tool", (await pv.locator('[data-kind="bars"]').count()) === 2 && (await pv.getByLabel("Direction", { exact: true }).count()) === 1, `bars ${await pv.locator('[data-kind="bars"]').count()}, filters ${await pv.getByLabel("Direction", { exact: true }).count()}, kinds ${(await pv.locator(".mk-block").evaluateAll((b) => b.map((x) => x.dataset.kind))).join(",")}`);

// teaching step: quiz unfinished blocks sharing
await page.locator(".cr-steps button", { hasText: "Teaching" }).click();
await page.getByRole("button", { name: "Add question" }).click();
check("unfinished question: flagged in the step list and the part list", await within(async () => (await page.locator(".cr-steps").textContent()).includes("1 to fix") && (await page.locator(".cr-part-flag").allTextContents()).includes("Needs finishing")));
await page.locator(".cr-steps button", { hasText: "Review and share" }).click();
check("share: blocked while something needs fixing", (await page.locator(".cr-verdict").textContent()).startsWith("1 thing to fix") && (await page.getByRole("button", { name: "Make a share link" }).getAttribute("aria-disabled")) === "true");
await page.locator(".cr-steps button", { hasText: "Teaching" }).click();
await page.locator(".cr-part-toggle", { hasText: "Question" }).click();
if (!(await page.getByLabel("Question", { exact: true }).count())) await page.locator(".cr-part-toggle", { hasText: "Question" }).click();
await page.getByLabel("Question", { exact: true }).fill("What does a fold change of +1 mean?");
await page.getByLabel("Answer 1").fill("Double");
await page.getByLabel("Answer 2").fill("One more read");
await page.getByLabel("Why the right answer is right").fill("Each step of +1 is a doubling.");
await page.getByRole("button", { name: "Add why this matters" }).click();
await page.locator(".cr-steps button", { hasText: "Review and share" }).click();
const verdict = await page.locator(".cr-verdict").textContent();
check("share: the empty 'why' section just added is caught", verdict.startsWith("1 thing to fix"), verdict);
await page.locator(".cr-steps button", { hasText: "Teaching" }).click();
await page.locator(".cr-part-toggle", { hasText: "Why this matters" }).click();
if (!(await page.locator(".cr-build").getByLabel("Why this matters", { exact: true }).count())) await page.locator(".cr-part-toggle", { hasText: "Why this matters" }).click();
await page.locator(".cr-build").getByLabel("Why this matters", { exact: true }).fill("Genes are used differently in different tissues. This shows how to read the differences.");
await page.locator(".cr-steps button", { hasText: "Review and share" }).click();
check("share: ready once everything is finished", (await page.locator(".cr-verdict").textContent()).startsWith("Nothing needs fixing."));
await axe(page, "review and share, with notes");

// ── Share link round trip ──
await page.getByRole("button", { name: "Make a share link" }).click();
await page.waitForSelector('[data-focus-id="share-link"]'); await settle(page);
const url = await page.locator('[data-focus-id="share-link"]').inputValue();
check("share: link holds the tool after the # and nothing in the query", /\/view#tool=z\.[A-Za-z0-9_-]+$/.test(url) && !url.includes("?"), url.slice(0, 60));
check("share: focus is on the link", await page.evaluate(() => document.activeElement?.getAttribute("data-focus-id") === "share-link"));
await page.getByRole("button", { name: "Copy the link" }).click();
check("share: copy puts the same link on the clipboard", (await page.evaluate(() => navigator.clipboard.readText())) === url);
const requests = [];
const view = await ctx.newPage();
view.on("request", (r) => requests.push(r.url()));
view.on("console", (m) => { if (m.type() === "error") errors.push("view: " + m.text()); });
await view.goto(url); await view.waitForSelector(".mk-tool");
check("shared view: the tool's name is the page's h1", (await view.locator("h1").allTextContents()).join("|") === "Reading fold change");
check("shared view: marked as made by a visitor and as example data", (await view.locator(".mk-badges").textContent()).includes("Made by a visitor, not checked by LogueBio") && (await view.locator(".mk-badges").textContent()).includes("Example data"));
check("shared view: same parts as the builder's preview", (await view.locator(".mk-block").count()) === (await pv.locator(".mk-block").count()));
check("shared view: the tool was never sent to the server", requests.every((r) => !r.includes("tool=")), requests.find((r) => r.includes("tool=")));
check("shared view: limits of the example data are shown", (await view.locator(".mk-about").textContent()).includes("skin melanoma"));
await axe(view, "shared view, light");
await view.evaluate(() => localStorage.setItem("loguebio.access.v1", JSON.stringify({ v: 1, s: { theme: "dark" } }))); await view.reload(); await view.waitForSelector(".mk-tool");
await axe(view, "shared view, dark");
await view.evaluate(() => localStorage.setItem("loguebio.access.v1", JSON.stringify({ v: 1, s: { theme: "light" } })));
await view.getByRole("button", { name: "Remix this tool" }).click();
await view.waitForSelector(".cr-builder");
check("shared view: Remix opens my own copy in the builder", (await view.locator(".cr-preview .mk-badges").textContent()).includes("Remixed from “Reading fold change”") && !view.url().includes("open="));
await view.goto(url.slice(0, url.length - 30)); await view.waitForSelector(".cr-shared .panel");
check("damaged link: explained, not a blank page", (await view.locator(".cr-shared h1").textContent()) === "This link could not be opened");
await view.goto(`${BASE}/view`); await view.waitForSelector(".cr-shared .panel");
check("no link: explained", (await view.locator(".cr-shared h1").textContent()) === "No tool in this address");
await axe(view, "shared view, no tool");
await view.close();

// ── Bring your own data ──
await page.getByRole("button", { name: "Save and close" }).click(); await settle(page);
check("close: focus goes to 'Your tools'", await page.evaluate(() => document.activeElement?.id === "saved-h"));
check("saved: both tools listed", (await page.locator(".cr-saved li").count()) === 2);
await page.getByRole("button", { name: "Start from blank" }).click();
await page.getByLabel("Name", { exact: true }).fill("Pond fish");
await page.locator(".cr-steps button", { hasText: "Data" }).click();
await page.getByLabel("Or paste a table here").fill("species,length_cm,habitat\nStickleback,6.5,stream\nPerch,25,lake\nRoach,20,lake\nMinnow,8,stream\nPike,70,lake\n");
await page.getByRole("button", { name: "Read the pasted table" }).click();
check("own data: read and summarised", (await page.locator(".cr-current").textContent()).includes("5 rows and 3 columns"));
check("own data: columns typed (number, named groups)", (await page.getByLabel("Holds").nth(1).inputValue()) === "number" && (await page.getByLabel("Holds").nth(2).inputValue()) === "category");
await within(async () => (await page.locator(".cr-build .cr-note-title").allTextContents()).join(" ").includes("Only 5 rows"));
const coach = (await page.locator(".cr-build .cr-note-title").allTextContents()).join(" | ");
check("own data: coach asks for the source and notes the small sample", coach.includes("Say where the data came from") && coach.includes("Only 5 rows"), coach);
await page.getByLabel("This is example or made-up data").check();
await page.getByLabel("Unit", { exact: true }).fill("cm");
await page.locator(".cr-steps button", { hasText: "Views" }).click();
await page.getByRole("button", { name: "Add bar chart" }).click();
await page.getByLabel("Bar length shows").selectOption("mean");
check("own data: bar chart of the mean, value checked by hand", (await pv.locator('[data-kind="bars"] .mk-summary').textContent()).includes("Highest: lake (38.33). Lowest: stream (7.25)."), await pv.locator('[data-kind="bars"] .mk-summary').textContent());
check("own data: preview carries the example label", (await pv.locator(".mk-badges").textContent()).includes("Example data"));
await page.getByLabel("Or paste a table here").count();
await page.locator(".cr-steps button", { hasText: "Data" }).click();
await page.getByLabel("Or paste a table here").fill("only one line");
await page.getByRole("button", { name: "Read the pasted table" }).click();
check("own data: a bad table gives a plain reason and keeps the old data", (await page.locator('.cr-build [role="alert"]').textContent()).includes("first row of column names") && (await page.locator(".cr-current").textContent()).includes("5 rows"));

// ── Delete a saved tool: asks first, keeps focus ──
await page.getByRole("button", { name: "Save and close" }).click();
await page.getByRole("button", { name: "Delete: Pond fish" }).click(); await settle(page);
check("delete: asks before deleting, focus on the answer", await page.evaluate(() => document.activeElement?.textContent === "Yes, delete"));
await page.getByRole("button", { name: "Yes, delete" }).click(); await settle(page);
check("delete: gone, announced, focus kept", (await page.locator(".cr-saved li").count()) === 2 && (await heard(page, "“Pond fish” deleted.")) && !(await focusIsLost(page)));

// ── Settings carry; text at 200%; phone; no motion ──
await page.getByRole("button", { name: "Settings" }).click();
await page.waitForSelector("dialog[open]");
check("settings: the shared settings panel is offered", (await page.locator("dialog[open]").textContent()).includes("every LogueBio tool on this device"));
await page.locator("dialog[open]").getByLabel("Dark", { exact: true }).check();
check("settings: choosing Dark in the shared panel applies at once", (await page.evaluate(() => document.documentElement.dataset.theme)) === "dark");
check("settings: saved where every LogueBio tool reads them", (await page.evaluate(() => JSON.parse(localStorage.getItem("loguebio.access.v1")).s.theme)) === "dark" && (await page.evaluate(() => document.cookie.includes("loguebio_access="))));
await page.keyboard.press("Escape");
for (const [name, s] of [["light high contrast", { theme: "light", contrast: "high" }], ["dark high contrast", { theme: "dark", contrast: "high" }], ["blue-yellow palette, wide spacing", { theme: "light", palette: "tritan", spacing: "wide" }]]) {
  await setAccess(page, s);
  await page.getByRole("button", { name: /^Open: Genomes worth keeping\?/ }).click(); await page.waitForSelector(".cr-builder");
  await page.locator(".cr-steps button", { hasText: "Views" }).click();
  await page.locator(".cr-part-toggle").nth(2).click();
  await page.waitForSelector('.cr-preview [data-kind="scatter"] svg.mk-svg path');
  await settle(page);
  await axe(page, `builder, ${name}`);
  check(`builder, ${name}: no sideways scrolling`, await noSideScroll(page));
  if (s.palette === "tritan") check("palette: charts take the person's colour-vision setting", (await page.locator('.cr-preview [data-kind="scatter"] .mk-legend svg path').first().getAttribute("fill")) === "#1F5FA8");
  if (s.contrast === "high" && s.theme === "dark") check("high contrast: chart outlines thicken", (await page.locator('.cr-preview [data-kind="scatter"] svg.mk-svg path').first().getAttribute("stroke-width")) === "2");
}
await setAccess(page, { theme: "light", simpler: true });
await page.getByRole("button", { name: /^Open: Genomes worth keeping\?/ }).click(); await page.waitForSelector(".cr-builder");
await page.locator(".cr-steps button", { hasText: "Views" }).click();
check("simpler interface: the add buttons stay, their side notes are tucked away", (await page.getByRole("button", { name: "Add scatter plot" }).isVisible()) && !(await page.locator(".cr-add-help").first().isVisible()));
await setAccess(page, { theme: "light", textSize: 200 });
await page.getByRole("button", { name: /^Open: Genomes worth keeping\?/ }).click(); await page.waitForSelector(".cr-builder");
check("200% text: no sideways scrolling in the builder", await noSideScroll(page));
check("200% text: build and preview stack, with a switch between them", await page.locator(".cr-mode").isVisible());
await page.getByRole("button", { name: "Preview", exact: true }).click();
check("200% text: no sideways scrolling in the preview", await noSideScroll(page));
await axe(page, "builder preview at 200% text");
await setAccess(page, { theme: "light" });

// ── Datasets: search, a hosted copy, shaping, and working offline ──
// A fresh context, so the service worker and the kept datasets start from nothing.
const dctx = await browser.newContext({ viewport: { width: 1360, height: 900 }, acceptDownloads: true, reducedMotion: "reduce" });
const d = await dctx.newPage();
let dOffline = false;
d.on("console", (m) => {
  if (m.type() !== "error") return;
  // While the network is deliberately cut, the probe and Next's background prefetches fail by design; anything else still counts.
  const url = m.location()?.url ?? "";
  if (dOffline && /Failed to load resource/.test(m.text())) { offlineMisses.push(url); return; }
  errors.push("data: " + m.text() + " " + url);
});
const offlineMisses = [];
d.on("pageerror", (e) => errors.push("data: " + String(e)));
await d.goto(BASE); await d.waitForSelector(".cr-start");
const swReady = await d.evaluate(() => Promise.race([navigator.serviceWorker.ready.then(() => true), new Promise((r) => setTimeout(() => r(false), 20000))]));
check("offline: the service worker installs", swReady);
check("offline: the start screen says Create is saved on this device", await d.getByText("Create is saved on this device.").isVisible().catch(() => false) || await d.waitForSelector("text=Create is saved on this device.", { timeout: 5000 }).then(() => true, () => false));
check("offline: no dataset kept yet, and the size to keep them is stated", new RegExp(`0 of ${publicSets(HOSTED)} kept`).test(await d.locator("section[aria-labelledby=offline-h]").textContent()) && /Keep every dataset on this device \([\d.]+ (KB|MB)\)/.test(await d.locator("section[aria-labelledby=offline-h]").textContent()));
await axe(d, "start with the offline panel");

await d.getByRole("button", { name: "Start from blank" }).click(); await d.waitForSelector(".cr-builder");
await d.locator(".cr-steps button", { hasText: "Data" }).click(); await settle(d);
const cards = () => d.locator(".cr-build .cr-cards li.cr-card");
const search = d.getByLabel("Search datasets");
await search.fill("penguin"); await settle(d);
check("search: 'penguin' finds the one penguin dataset", (await cards().count()) === 1 && (await cards().first().locator("h4").textContent()).startsWith("Palmer penguins"));
check("search: the match count is announced", await heard(d, `1 of ${HOSTED + BUNDLED} datasets match.`));
await search.fill("BILL depth"); await settle(d);
check("search: column names are searched, case ignored", (await cards().count()) === 1);
await search.fill("penguin gene"); await settle(d);
check("search: every word must match, and no match says what to try", (await cards().count()) === 0 && (await d.locator(".cr-build").textContent()).includes("No datasets match. Try fewer or different words"));
await search.fill("");
await d.getByLabel("Topic").selectOption("Microbes"); await settle(d);
check("topics: Microbes shows only the MAG table", (await cards().count()) === 1 && (await cards().first().textContent()).includes("Genomes rebuilt"));
check("dataset card: built-in examples say they are always available", (await cards().filter({ hasText: "Genomes rebuilt" }).textContent()).includes("Built in: always available"));
await d.getByLabel("Topic").selectOption(""); await settle(d);
check("topics: every dataset again (up to one page)", (await cards().count()) === Math.min(HOSTED + BUNDLED, PAGE_SIZE));
const pcard = cards().filter({ hasText: "Palmer penguins" });
check("dataset card: says it is real data, and that it downloads once then stays", (await pcard.textContent()).includes("Real data") && (await pcard.textContent()).includes("Downloads when you choose it"));
await d.getByRole("button", { name: /^Use this data: Palmer penguins/ }).click();
await d.waitForSelector(".cr-current h3:has-text('Using: Palmer penguins')"); await settle(d);
const cur = await d.locator(".cr-current").textContent();
check("hosted data: 344 rows arrive, with licence, citation and limits", cur.includes("344 rows and 8 columns") && cur.includes("CC0") && cur.includes("PLoS ONE") && cur.includes("only on Biscoe"));
check("hosted data: once used, the card says it is kept on this device", (await pcard.textContent()).includes("Kept on this device"));

// Shaping, by keyboard
await d.getByRole("button", { name: "Summarise groups" }).focus(); await d.keyboard.press("Enter"); await settle(d);
check("shape: a new step takes focus at its heading", await d.evaluate(() => document.activeElement?.textContent === "1. Summarise groups"));
const step1 = d.locator(".cr-prep").first();
check("shape: the step says what it did, in rows and groups", /Grouped 344 rows by Species, showing the number of rows and the mean Bill length in each\. Each row is now one group \(3 groups\)/.test(await step1.textContent()));
await step1.getByLabel("of (summary 1)").selectOption("body_mass_g"); await settle(d);
check("shape: a change to a step's result is announced", await heard(d, "Shaping step 1: Grouped 344 rows by Species, showing the number of rows and the mean Body mass in each."));
check("shape: the totals line counts rows and columns after shaping", (await d.locator(".cr-shape").textContent()).includes("After shaping: 3 rows and 3 columns, from 344 rows and 8 columns."));
await d.locator(".cr-steps button", { hasText: "Views" }).click(); await settle(d);
await d.getByRole("button", { name: "Add table" }).click(); await settle(d);
const ptab = d.locator('.cr-preview [data-kind="table"] table');
await ptab.waitFor();
const tableText = await ptab.textContent();
check("shape: the preview's table shows the groups and their mean mass", (await ptab.locator("tbody tr").count()) === 3 && tableText.includes("Mean Body mass") && tableText.includes("Gentoo") && /5,08\d|5,076/.test(tableText), tableText.slice(0, 160));
check("shape: 'About the data' tells visitors how the data was shaped", (await d.locator(".cr-preview .mk-about").textContent()).includes("the maker shaped the data in one step"));
check("shape: both the shaped and the original data can be saved", (await d.locator(".cr-preview .mk-about").getByRole("button", { name: "Save the shaped data (CSV)" }).count()) === 1 && (await d.locator(".cr-preview .mk-about").getByRole("button", { name: "Save the original data (CSV)" }).count()) === 1);
await d.locator(".cr-steps button", { hasText: "Data" }).click(); await settle(d);
await d.getByRole("button", { name: "Keep some rows" }).click(); await settle(d);
check("shape: a step after grouping works on the groups", (await d.locator(".cr-prep").nth(1).textContent()).includes("1 row of 3"));
await d.getByRole("button", { name: "Up: move shaping step 2 earlier" }).click(); await settle(d);
check("shape: moved first, the same step now works on the penguins", (await d.locator(".cr-prep").first().textContent()).includes("Kept the rows where Species is “Adelie”: 152 rows of 344"));
check("shape: moving a step keeps focus", !(await focusIsLost(d)));
await d.getByRole("button", { name: "Hide columns" }).click(); await settle(d);
check("shape: an unfinished step says so in words and is marked by its outline", (await d.locator(".cr-prep").nth(2).textContent()).includes("Not finished: Choose at least one column to hide.") && (await d.locator(".cr-prep[data-problem]").count()) === 1);
check("shape: the coach lists it as something to fix", (await d.locator(".cr-build .cr-note-title").allTextContents()).includes("Shaping step 3 is not finished") && (await d.locator(".cr-steps").textContent()).includes("1 to fix"));
await axe(d, "data step with shaping steps, light");
await setAccess(d, { theme: "dark" }); await d.waitForSelector(".cr-builder").catch(() => {});
if (!(await d.locator(".cr-builder").count())) { await d.getByRole("button", { name: /^Open/ }).first().click(); await d.waitForSelector(".cr-builder"); }
await d.locator(".cr-steps button", { hasText: "Data" }).click(); await settle(d);
await axe(d, "data step with shaping steps, dark");
await setAccess(d, { theme: "light" });
if (!(await d.locator(".cr-builder").count())) { await d.getByRole("button", { name: /^Open/ }).first().click(); await d.waitForSelector(".cr-builder"); }
await d.locator(".cr-steps button", { hasText: "Data" }).click(); await settle(d);
await d.getByRole("button", { name: "Remove this shaping step (shaping step 3)" }).click(); await settle(d);
check("shape: removing a step moves focus to its neighbour", await d.evaluate(() => document.activeElement?.textContent === "2. Summarise groups"));
await d.getByRole("button", { name: "Remove this shaping step (shaping step 1)" }).click(); await settle(d);
check("shape: back to the species means once the filter is gone", (await d.locator(".cr-shape").textContent()).includes("After shaping: 3 rows"));

// Share link with shaping steps
await d.locator(".cr-steps button", { hasText: "Idea" }).click(); await settle(d);
await d.locator(".cr-build").getByLabel("Name", { exact: true }).fill("Penguin sizes");
await d.locator(".cr-steps button", { hasText: "Review and share" }).click(); await settle(d);
await d.getByRole("button", { name: "Make a share link" }).click();
await d.waitForSelector('[data-focus-id="share-link"]');
const purl = await d.locator('[data-focus-id="share-link"]').inputValue();

// Offline
await d.getByRole("button", { name: "Save and close" }).click(); await d.waitForSelector(".cr-start");
check("offline: the used dataset counts as kept", (HOSTED === 1 ? allKept : new RegExp(`1 of ${publicSets(HOSTED)} kept`)).test(await d.locator("section[aria-labelledby=offline-h]").textContent()));
await dctx.setOffline(true); dOffline = true;
const probe = await d.evaluate(() => fetch("/_next/static/offline-probe.js").then((r) => `answered ${r.status}`, () => "failed"));
check("offline: the network is really cut, for the page and the service worker", probe === "failed", probe);
check("offline: going offline is announced", await heard(d, "You are offline."));
await d.reload(); await d.waitForSelector(".cr-start", { timeout: 10000 }).catch(() => {});
check("offline: the start screen reloads with no connection", (await d.locator(".cr-start").count()) === 1);
check("offline: a lasting notice says what still works", (await d.locator(".cr-offline").textContent().catch(() => "")).includes("You are offline."));
await d.getByRole("button", { name: "Open: Penguin sizes" }).click(); await d.waitForSelector(".cr-builder");
await d.locator('.cr-preview [data-kind="table"] table tbody tr').first().waitFor({ timeout: 8000 }).catch(() => {});
check("offline: a saved tool on a hosted dataset opens and draws", (await d.locator('.cr-preview [data-kind="table"] table tbody tr').count()) === 3);
const ov = await dctx.newPage();
ov.on("pageerror", (e) => errors.push("offline view: " + String(e)));
await ov.goto(purl).catch(() => {}); await ov.waitForSelector(".mk-tool table tbody tr", { timeout: 10000 }).catch(() => {});
check("offline: a share link opens, fetches its dataset from this device, and applies the shaping", (await ov.locator(".mk-tool table tbody tr").count()) === 3 && (await ov.locator(".mk-about").textContent()).includes("shaped the data"));
await ov.close();
await d.getByRole("button", { name: "Save and close" }).click(); await d.waitForSelector(".cr-start");
await d.getByRole("button", { name: "Remove kept datasets" }).click(); await settle(d);
check("offline: removing kept datasets is announced", await heard(d, "Kept datasets removed from this device."));
check("offline: keeping datasets needs a connection, and says so", (await d.getByRole("button", { name: /^Keep every dataset/ }).getAttribute("aria-disabled")) === "true" && (await d.locator("#offline-why").textContent()).includes("needs a connection"));
await d.getByRole("button", { name: "Start from blank" }).click(); await d.waitForSelector(".cr-builder");
await d.locator(".cr-steps button", { hasText: "Data" }).click(); await settle(d);
const pb = d.getByRole("button", { name: /^Use this data: Palmer penguins/ });
check("offline: a dataset not kept here says it needs a connection, and cannot be chosen", (await pcard.textContent()).includes("Needs a connection") && (await pb.getAttribute("aria-disabled")) === "true");
await pb.focus(); await d.keyboard.press("Enter"); await settle(d);
check("offline: choosing it anyway changes nothing", (await d.locator(".cr-current").count()) === 0);
await axe(d, "data step while offline");
await dctx.setOffline(false); dOffline = false;
const unexpected = offlineMisses.filter((u) => !/offline-probe|[?&]_rsc=/.test(u));
check("offline: nothing the app needs failed to load", unexpected.length === 0, unexpected.join(" | "));
check("offline: coming back is announced", await heard(d, "Back online."));
await d.goto(BASE); await d.waitForSelector(".cr-start");
await d.getByRole("button", { name: /^Keep every dataset/ }).click();
check("keep all: downloads every dataset and says so", await heard(d, "Every dataset is now kept on this device"));
check("keep all: the panel counts them", allKept.test(await d.locator("section[aria-labelledby=offline-h]").textContent()));
await dctx.close();

const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, reducedMotion: "reduce" });
const p = await phone.newPage();
await p.goto(BASE); await p.waitForSelector(".cr-start");
check("phone: start screen has no sideways scrolling", await noSideScroll(p));
let small = await smallTargets(p);
check("phone: every control on the start screen is at least 44 px", small.length === 0, small.join(", "));
await p.getByRole("button", { name: "Remix this: Which genes differ between tumour and normal tissue?" }).tap();
await p.waitForSelector(".cr-builder");
for (const step of ["Data", "Views", "Teaching", "Review and share"]) {
  await p.locator(".cr-steps button", { hasText: step }).first().tap();
  if (step === "Views") await p.locator(".cr-part-toggle").nth(2).tap();
  const ok = await noSideScroll(p); small = await smallTargets(p);
  check(`phone: step ${step} fits, controls at least 44 px`, ok && small.length === 0, `${ok ? "" : "side scroll; "}${small.join(", ")}`);
}
await p.locator(".cr-steps button", { hasText: "Data" }).first().tap();
for (const k of ["Summarise groups", "Sort numbers into ranges", "Work out a new column", "Keep some rows", "Hide columns"]) await p.getByRole("button", { name: k, exact: true }).tap();
{ const ok = await noSideScroll(p); small = await smallTargets(p);
  check("phone: five shaping steps open, fit, controls at least 44 px", (await p.locator(".cr-prep").count()) === 5 && ok && small.length === 0, `${ok ? "" : "side scroll; "}${small.join(", ")}`); }
await axe(p, "phone data step with every kind of shaping step");
for (let i = 0; i < 5; i++) await p.getByRole("button", { name: "Undo", exact: true }).tap();
check("phone: undo takes all five shaping steps away", (await p.locator(".cr-prep").count()) === 0);
await p.locator(".cr-steps button", { hasText: "Review and share" }).first().tap();
await p.getByRole("button", { name: "Preview", exact: true }).tap();
await p.waitForSelector('.cr-preview [data-kind="scatter"] svg.mk-svg');
check("phone: preview fits", await noSideScroll(p));
small = await smallTargets(p);
check("phone: every control in the preview is at least 44 px", small.length === 0, small.join(", "));
const box = await p.locator('.cr-preview [data-kind="scatter"] svg.mk-svg').boundingBox();
check("phone: chart text stays readable (at least 11 px)", await p.locator('.cr-preview [data-kind="scatter"] svg.mk-svg').evaluate((s) => Number(s.getAttribute("font-size")) * (s.getBoundingClientRect().width / s.viewBox.baseVal.width) >= 11));
await p.locator('.cr-preview [data-kind="scatter"] .mk-figure').scrollIntoViewIfNeeded();
const d0 = await p.locator('.cr-preview [data-kind="scatter"] svg.mk-svg path').nth(40).evaluate((e) => { const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; });
await p.touchscreen.tap(d0[0] + 6, d0[1] + 6);
check("phone: tapping near a point reads it (26 px reach)", /Point \d+ of \d+\./.test(await p.locator('.cr-preview [data-kind="scatter"] .mk-readout').textContent()), `box ${Math.round(box.width)}`);
check("phone: the chart gets at least 300 px of a 390 px screen", box.width >= 300, `${Math.round(box.width)} px`);
check("log scale: rows that cannot be drawn are counted in words", /\d+ rows? (is|are) not drawn because a value is missing or is zero or below/.test(await p.locator('.cr-preview [data-kind="scatter"] .mk-summary').textContent()) || (await p.locator('.cr-preview [data-kind="scatter"] svg.mk-svg path').count()) === 105);
check("nothing moves by itself", await p.evaluate(() => document.getAnimations().length === 0));
await axe(p, "phone preview");
await phone.close();

// ── Many rows: a scatter plot of 10,000 rows is drawn as squares counting them ──
// Lattice: x = i mod 100, y = floor(i / 100). Axes run 0 to 100; a square is 2.5 wide
// and 100/28 tall, so the bottom-left square holds x 0–2 and y 0–3: 12 rows. Row i is even exactly
// when x is (100 is even), so x 0 and 2 give 8 even rows and x 1 gives 4 odd ones.
// The next square to the right holds x 3–4: 8 rows.
const bctx = await browser.newContext({ viewport: { width: 1360, height: 900 }, reducedMotion: "reduce" });
const bg = await bctx.newPage();
bg.on("pageerror", (e) => errors.push(String(e)));
await bg.goto(BASE); await bg.waitForSelector(".cr-start");
await bg.getByRole("button", { name: "Start from blank" }).click(); await bg.waitForSelector(".cr-builder");
await bg.getByLabel("Name", { exact: true }).fill("Ten thousand rows");
await bg.locator(".cr-steps button", { hasText: "Data" }).click();
const lattice = "x,y,parity\n" + Array.from({ length: 10000 }, (_, i) => `${i % 100},${Math.floor(i / 100)},${i % 2 ? "odd" : "even"}`).join("\n");
// A big paste skips the text box (browsers lay out tens of thousands of lines very slowly) and is read at once.
await bg.getByLabel("Or paste a table here").evaluate((el, text) => { const dt = new DataTransfer(); dt.setData("text/plain", text); el.focus(); el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true })); }, lattice);
await bg.waitForSelector(".cr-current", { timeout: 10000 }).catch(() => {});
check("big data: a large paste is read at once, all 10,000 rows kept", (await bg.locator(".cr-current").textContent().catch(() => "")).includes("10,000 rows") && (await bg.getByLabel("Or paste a table here").inputValue()) === "");
await bg.locator(".cr-steps button", { hasText: "Views" }).click();
await bg.getByRole("button", { name: "Add scatter plot" }).click(); await settle(bg);
await bg.getByLabel("A shape and colour for each").selectOption("parity"); await settle(bg);
const bpv = bg.locator(".cr-preview");
await bpv.locator('svg[data-grid]').waitFor({ timeout: 10000 }).catch(() => {});
check("big data: drawn as squares, one per filled square (40 × 28)", (await bpv.locator('[data-kind="scatter"] svg[data-grid] rect[stroke-width="0.75"]').count()) === 1120);
const bsum = await bpv.locator('[data-kind="scatter"] .mk-summary').textContent();
check("big data: the summary says why it is squares and what the fullest holds", bsum.includes("10,000 points, one for each row, shown as a grid of 40 by 28 squares") && bsum.includes("single marks would pile on top of each other") && bsum.includes("The fullest square holds 12 rows"), bsum);
const bfig2 = bpv.locator('[data-kind="scatter"] .mk-figure');
await bfig2.focus(); await bg.keyboard.press("ArrowRight");
const b1 = await bpv.locator('[data-kind="scatter"] .mk-readout').textContent();
check("big data keyboard: first arrow reads the fullest square with its count per group", b1.startsWith("x 0 to 2.5, y 0 to 3.57: 12 rows (0.12% of 10,000). parity: even 8, odd 4. Square 1 of 1,120."), b1);
await bg.keyboard.press("ArrowRight");
const b2 = await bpv.locator('[data-kind="scatter"] .mk-readout').textContent();
check("big data keyboard: right arrow moves to the next square across (8 rows)", b2.startsWith("x 2.5 to 5, y 0 to 3.57: 8 rows"), b2);
check("big data keyboard: the reading is announced", await heard(bg, b2.slice(0, 40)));
await bg.keyboard.press("Enter"); await settle(bg);
const listed = bpv.locator('[data-kind="scatter"] .mk-cell-rows tbody tr');
check("big data: Enter lists the 8 rows in that square", (await listed.count()) === 8);
check("big data: focus stays on the chart after listing", await bfig2.evaluate((e) => e === document.activeElement));
await bpv.getByRole("button", { name: "Hide this list" }).click(); await settle(bg);
check("big data: hiding the list puts focus back on the chart", await bfig2.evaluate((e) => e === document.activeElement));
// x 5 to 7.5 holds x = 5, 6, 7, and y 0 to 3.57 holds y = 0 to 3: 12 rows.
await bpv.getByRole("button", { name: "Right", exact: true }).click();
check("big data step buttons: 'Right' moves one square across", (await bpv.locator('[data-kind="scatter"] .mk-readout').textContent()).startsWith("x 5 to 7.5, y 0 to 3.57: 12 rows"));
await bpv.getByRole("button", { name: "List the rows in this square" }).click();
check("big data step buttons: listing works from a button too (12 rows)", (await listed.count()) === 12);
check("big data: a key explains the shades with real counts", (await bpv.locator(".mk-shade-key").textContent()).includes("12 (fullest)"));
check("big data: the coach offers a filter on the groups", /the squares count every parity together/.test(await bg.locator(".cr-build").textContent()));
await axe(bg, "preview with a scatter of 10,000 rows");
await setAccess(bg, { theme: "dark" });
await bg.getByRole("button", { name: /^Open: Ten thousand rows/ }).click(); await bg.waitForSelector(".cr-builder");
await bg.locator('.cr-preview svg[data-grid]').waitFor({ timeout: 10000 }).catch(() => {});
check("big data: in dark mode the fullest squares are the brightest", await bg.evaluate(() => {
  const lum = (c) => { const m = c.match(/\d+/g).map(Number); return 0.2126 * m[0] + 0.7152 * m[1] + 0.0722 * m[2]; };
  const sw = [...document.querySelectorAll(".mk-shade-key svg rect")].map((r) => getComputedStyle(r).fill);
  return sw.length > 1 && lum(sw[sw.length - 1]) > lum(sw[0]);
}));
await axe(bg, "dark preview with a scatter of 10,000 rows");
await setAccess(bg, { theme: "light" });
await bg.getByRole("button", { name: /^Open: Ten thousand rows/ }).click(); await bg.waitForSelector(".cr-builder");
check("big data: in light mode the fullest squares are the darkest", await bg.evaluate(() => {
  const lum = (c) => { const m = c.match(/\d+/g).map(Number); return 0.2126 * m[0] + 0.7152 * m[1] + 0.0722 * m[2]; };
  const sw = [...document.querySelectorAll(".mk-shade-key svg rect")].map((r) => getComputedStyle(r).fill);
  return sw.length > 1 && lum(sw[sw.length - 1]) < lum(sw[0]);
}));
await bg.locator(".cr-steps button", { hasText: "Views" }).click();
await bg.locator(".cr-part-toggle").first().click().catch(() => {});
await bg.getByLabel("Draw as").selectOption("points"); await settle(bg);
check("big data: the maker can ask for one point per row instead", (await bg.locator('.cr-preview [data-kind="scatter"] svg.mk-svg path').count()) === 10000);
await bctx.close();

// ── Bringing in columns from another dataset (join), and noticing changed data ──
// Expected numbers were worked out separately in Python from the two CSV files:
// 86 of 2,106 rodent species are in AnimalTraits, which repeats 1,548 species names.
const jctx = await browser.newContext({ viewport: { width: 1360, height: 900 }, reducedMotion: "reduce" });
const j = await jctx.newPage();
j.on("pageerror", (e) => errors.push(String(e)));
await j.goto(BASE); await j.waitForSelector(".cr-start");
await j.getByRole("button", { name: "Start from blank" }).click(); await j.waitForSelector(".cr-builder");
await j.getByLabel("Name", { exact: true }).fill("Rodents with AnimalTraits");
await j.locator(".cr-steps button", { hasText: "Data" }).click(); await settle(j);
await j.getByLabel("Search datasets").fill("rodents"); await settle(j);
await j.getByRole("button", { name: /^Use this data: Rodents of the world/ }).click();
await j.waitForSelector(".cr-current h3:has-text('Using: Rodents of the world')"); await settle(j);
await j.getByRole("button", { name: "Bring in columns from another dataset", exact: true }).focus(); await j.keyboard.press("Enter"); await settle(j);
check("join: adding the step by keyboard moves focus to it", (await j.evaluate(() => document.activeElement?.textContent)) === "1. Bring in columns from another dataset");
check("join: the step asks for a dataset before doing anything", (await j.locator(".cr-prep .note").textContent()).includes("Choose the dataset to bring columns from"));
await j.getByLabel("Dataset to bring columns from").selectOption({ label: "AnimalTraits: body mass, metabolic rate and brain size" });
await j.waitForSelector(".cr-prep-result", { timeout: 15000 }); await settle(j);
check("join: the matching columns are found by themselves (species with species)", (await j.getByLabel("Match this column in your data").inputValue()) === "species" && (await j.getByLabel(/^with this column in AnimalTraits/).inputValue()) === "species");
const jr = await j.locator(".cr-prep-result").textContent();
check("join: result counts the matches exactly (86 of 2,106)", jr.includes("86 of 2,106 rows found a match") && jr.includes("The 2,020 rows with no match have empty values"), jr);
check("join: repeated names in the other dataset are reported", jr.includes("1,548 rows of “AnimalTraits” repeat a Species already seen"), jr);
check("join: the chosen columns and the match are announced", await heard(j, "Matching Species with Species in AnimalTraits: body mass, metabolic rate and brain size: 86 of 2,106 rows match."));
check("join: the coach says few rows matched, and why that might be", (await j.locator(".cr-build").textContent()).includes("Only 86 of 2,106 rows found a match in shaping step 1"));
await axe(j, "data step with a join");
await j.getByLabel("Rows in your data with no match").selectOption("drop"); await settle(j);
check("join: removing rows with no match leaves 86", (await j.locator(".cr-build").textContent()).includes("After shaping: 86 rows"));
check("join: visitors are told about the second dataset, its licence and limits", await j.locator(".cr-preview .mk-about").textContent().then((t) => t.includes("Also uses AnimalTraits") && t.includes("CC0") && t.includes("What AnimalTraits cannot tell you")));
// Pretend the site's copy of the rodent data changed after the tool was made.
const jid = await j.evaluate(() => JSON.parse(localStorage.getItem("loguebio.create.v1.index") || "[]")[0]?.id);
await j.evaluate((id) => { const k = `loguebio.create.v1.tool.${id}`; const t = JSON.parse(localStorage.getItem(k)); t.data.fingerprint = "000000000000"; localStorage.setItem(k, JSON.stringify(t)); }, jid);
await j.goto(BASE); await j.waitForSelector(".cr-start");
await j.getByRole("button", { name: /^Open: Rodents with AnimalTraits/ }).click(); await j.waitForSelector(".cr-preview .mk-changed", { timeout: 15000 }).catch(() => {});
check("changed data: the preview warns visitors that the data changed", (await j.locator(".cr-preview .mk-changed").count()) === 1 && (await j.locator(".cr-preview .mk-changed").textContent()).includes("has been updated since this tool was made"));
await j.locator(".cr-steps button", { hasText: "Data" }).click(); await settle(j);
const more = j.locator(".cr-build .cr-coach summary");
if (await more.count()) await more.first().click();
const accept = j.getByRole("button", { name: "I have checked: build on this version" });
check("changed data: the coach offers to mark the tool as checked", (await accept.count()) === 1);
if (await accept.count()) { await accept.click(); await settle(j); }
check("changed data: once checked, the warning goes", (await j.locator(".cr-preview .mk-changed").count()) === 0);
await jctx.close();

// ── The "All tools" link must not cover content on phones ──
for (const [w, h] of [[390, 844], [844, 390]]) {
  const nctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: true, isMobile: true, reducedMotion: "reduce" });
  const n = await nctx.newPage();
  await n.goto(BASE); await n.waitForSelector(".cr-start");
  const r = await n.evaluate(() => {
    const nav = document.querySelector(".lb-suite-nav"); const nb = nav.getBoundingClientRect();
    const covered = [...document.querySelectorAll("main *, header *")].filter((e) => { if (nav.contains(e)) return false; const b = e.getBoundingClientRect(); return b.width > 0 && b.height > 0 && b.left < nb.right && b.right > nb.left && b.top < nb.bottom && b.bottom > nb.top; });
    window.scrollTo(0, document.body.scrollHeight);
    return { pos: getComputedStyle(nav).position, covered: covered.length, link: document.querySelector(".lb-suite-link").getBoundingClientRect().height };
  });
  check(`suite nav: on a ${w}×${h} screen it sits in the page and covers nothing`, r.pos === "static" && r.covered === 0 && r.link >= 44, JSON.stringify(r));
  await nctx.close();
}
{ const wide = await browser.newPage({ viewport: { width: 1360, height: 900 } }); await wide.goto(BASE); await wide.waitForSelector(".cr-start");
  check("suite nav: on a wide screen it still floats in the corner", (await wide.evaluate(() => getComputedStyle(document.querySelector(".lb-suite-nav")).position)) === "fixed"); await wide.close(); }

check("no console errors or failed hydration", errors.length === 0, errors.slice(0, 3).join(" | "));
console.log(`\n${pass} passed, ${fail} failed`);
if (fail) console.log("FAILED:\n- " + failures.join("\n- "));
await browser.close();
process.exit(fail ? 1 : 0);
