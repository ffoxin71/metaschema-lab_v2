// Stores the rules of candidate files with ids (SPEC-hypha.md 7.1): in every
// rule, each name that exactly one node of the candidate has becomes that
// node's #id, as the rule editor does when a rule is typed.
//   node tools/ids-in-rules.js <candidate.json>…
// The files are written in place. A name that several nodes share is left as
// it is and named on the console; the rule checker reports it too.
"use strict";

const fs = require("fs");
const path = require("path");
const root = path.join(__dirname, "..");

globalThis.Lab = {};
for (const f of ["util", "ids", "model", "hypha"]) require(path.join(root, "js", f + ".js"));
const { model, hypha } = globalThis.Lab;

const files = process.argv.slice(2);
if (!files.length) {
  console.error("usage: node tools/ids-in-rules.js <candidate.json>…");
  process.exit(2);
}
for (const file of files) {
  const c = model.parse(fs.readFileSync(file, "utf8"));
  let changed = 0;
  for (const r of c.rules) {
    const out = hypha.toIds(r.text, c.nodes);
    if (out.text !== r.text) changed++;
    r.text = out.text;
    for (const name of out.ambiguous) console.log(file + ": rule " + r.name + ": several nodes are called " + name);
  }
  fs.writeFileSync(file, model.serialize(c));
  console.log(file + ": " + changed + " of " + c.rules.length + " rules changed");
}
