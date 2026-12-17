// Gives every element of a candidate file a fixed id, without opening the
// page:   node tools/fix-ids.js <file>
//
// Does what opening the file in the lab does: every id that is not yet a
// UUID (n1, l1, is_instance, …) gets a new UUIDv7, everywhere it is used (the
// rows, the link fields, the layout, scopeNodes, and #id in the text of
// rules), a rule without an id gets one, and the file is written back in the
// current format. Also an id in a file of the current format that is not a
// UUID is fixed this way. Run it once and keep the result: running it on the
// old file again would make other ids.
"use strict";

const fs = require("fs");
const path = require("path");
const root = path.join(__dirname, "..");

globalThis.Lab = {};
require(path.join(root, "js/util.js"));
require(path.join(root, "js/ids.js"));
require(path.join(root, "js/model.js"));
const { model } = globalThis.Lab;

const file = process.argv[2];
if (!file) {
  console.error("usage: node tools/fix-ids.js <candidate file>");
  process.exit(2);
}
const before = fs.readFileSync(file, "utf8");
const c = model.parse(before);
const after = model.serialize(c);
if (after === before) {
  console.log(file + ": nothing to change");
} else {
  fs.writeFileSync(file, after);
  let text = file + ": written in format " + model.FORMAT;
  if (c.fixedIds > 0) text += "; " + c.fixedIds + " nodes, links and rules got fixed ids";
  if (c.switchedOff > 0) text += "; " + c.switchedOff + " switched-off rules run now";
  console.log(text);
}
