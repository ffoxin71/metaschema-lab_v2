// A large example, to measure: the document example with n copies of
// "Soliton paper", each with its own values (title, pages, date) and the same
// authors. Used on 17 December: n = 50, 250, 1000 (642 to 10,142 elements).
//   node tools/grow.js <n> <out.json> [candidate]
"use strict";

const path = require("path");
const fs = require("fs");
const root = path.join(__dirname, "..");
globalThis.Lab = {};
for (const f of ["util", "ids", "model"]) require(path.join(root, "js", f + ".js"));
const M = Lab.model;

const n = Number(process.argv[2]);
const out = process.argv[3];
const source = process.argv[4] || path.join(root, "candidates/2026-12-12_floor_with_example.json");
if (!(n >= 0) || !out) {
  console.log("node tools/grow.js <n> <out.json> [candidate]");
  process.exit(1);
}
const c = M.parse(fs.readFileSync(source, "utf8"));
const paper = c.nodes.find((x) => x.string === "Soliton paper").id;
const own = c.links.filter((l) => l.element1 === paper);
const incoming = (id) => c.links.filter((l) => l.element2 === id).length;
for (let i = 0; i < n; i++) {
  const p = M.addNode(c, "paper " + i);
  for (const l of own) {
    const v = c.nodes.find((x) => x.id === l.element2);
    // a value node of its own (used once, nothing goes out of it) is copied; anything else is shared
    const isValue = v && incoming(v.id) === 1 && !c.links.some((k) => k.element1 === v.id);
    M.addLink(c, p, l.descriptor, isValue ? M.addNode(c, v.string) : l.element2);
  }
}
fs.writeFileSync(out, M.serialize(c));
console.log(out + ": " + (c.nodes.length + c.links.length + c.rules.length) + " elements");
