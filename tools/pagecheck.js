// Opens the lab page in a headless Chrome, opens each candidate given (as the
// Open button does), and prints the status line, the reports shown and any
// error of the page itself; with a folder, also writes a screenshot of each.
// Used to check a change of the page; the tests (test/run.js) do not load it.
//   npm install puppeteer-core     (once, anywhere on NODE_PATH)
//   CHROME=/path/to/chrome node tools/pagecheck.js <candidate.json>... [--shots <folder>]
// CHROME defaults to /usr/bin/google-chrome.
"use strict";

const path = require("path");
const fs = require("fs");
const puppeteer = require("puppeteer-core");
const root = path.join(__dirname, "..");

const args = process.argv.slice(2);
const at = args.indexOf("--shots");
const shots = at >= 0 ? args.splice(at, 2)[1] : null;
if (!args.length) {
  console.log("node tools/pagecheck.js <candidate.json>... [--shots <folder>]");
  process.exit(1);
}
(async () => {
  const browser = await puppeteer.launch({
    executablePath: process.env.CHROME || "/usr/bin/google-chrome",
    headless: "new",
    args: ["--no-sandbox", "--allow-file-access-from-files"],
  });
  const page = await browser.newPage();
  const problems = [];
  page.on("pageerror", (e) => problems.push("page error: " + e.message));
  page.on("console", (m) => {
    if (m.type() === "error" || m.type() === "warning") problems.push("console." + m.type() + ": " + m.text());
  });
  page.on("dialog", (d) => d.accept());
  await page.setViewport({ width: 1500, height: 950 });
  await page.goto("file://" + path.join(root, "index.html"));
  await new Promise((r) => setTimeout(r, 800));
  if (shots) fs.mkdirSync(shots, { recursive: true });
  for (const f of args) {
    const text = fs.readFileSync(f, "utf8");
    const name = path.basename(f);
    await page.evaluate((text, name) => {
      window.Lab.files.open = async () => ({ text, name, handle: null });
    }, text, name);
    await page.evaluate(() => Array.from(document.querySelectorAll("button")).find((b) => /^Open/.test(b.textContent)).click());
    await new Promise((r) => setTimeout(r, 2500));
    const status = await page.evaluate(() =>
      Array.from(document.querySelectorAll("*"))
        .map((e) => e.childNodes.length === 1 && e.textContent)
        .filter((t) => t && /rules ran|violated|nodes ·/.test(t))
        .slice(0, 3));
    const shown = await page.evaluate(() =>
      Array.from(document.querySelectorAll(".report, .error, .rule-error, .violation"))
        .map((e) => e.textContent.trim())
        .slice(0, 30));
    console.log("== " + name + " " + JSON.stringify(status));
    for (const s of shown) console.log("  " + s);
    if (shots) await page.screenshot({ path: path.join(shots, name.replace(/\.json$/, "") + ".png") });
  }
  console.log(problems.length ? problems.join("\n") : "no errors of the page");
  await browser.close();
})();
