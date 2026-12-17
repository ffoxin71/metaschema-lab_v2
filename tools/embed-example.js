// Puts the floor with its document example into js/starter.js, as the
// example of the "New…" menu and of the first start:
//   node tools/embed-example.js
// Run it after changing candidates/2026-12-12_floor_with_example.json.
"use strict";

const fs = require("fs");
const path = require("path");
const root = path.join(__dirname, "..");
const source = path.join(root, "candidates/2026-12-12_floor_with_example.json");
const target = path.join(root, "js/starter.js");

const text = fs.readFileSync(source, "utf8").trim();
JSON.parse(text); // must be a candidate file
const begin = "  // BEGIN floor example (written by tools/embed-example.js; do not edit by hand)\n";
const end = "  // END floor example\n";
const s = fs.readFileSync(target, "utf8");
const i = s.indexOf(begin);
const j = s.indexOf(end);
if (i < 0 || j < i) throw new Error("js/starter.js has no BEGIN/END floor example markers");
const body = "  const FLOOR_EXAMPLE = " + text.split("\n").join("\n  ") + ";\n";
fs.writeFileSync(target, s.slice(0, i + begin.length) + body + s.slice(j));
console.log("js/starter.js: the example is now " + path.relative(root, source));
