// Writes the blank candidate of js/starter.js as a file into candidates/, so
// that the two stay the same.   node tools/write-candidates.js
"use strict";

const fs = require("fs");
const path = require("path");
const root = path.join(__dirname, "..");

globalThis.Lab = {};
require(path.join(root, "js/util.js"));
require(path.join(root, "js/ids.js"));
require(path.join(root, "js/model.js"));
require(path.join(root, "js/starter.js"));
const { model, starter } = globalThis.Lab;

// The example is the floor candidate itself (tools/embed-example.js puts it
// into js/starter.js), so only blank.json is written here.
const files = { "blank.json": starter.blank() };
for (const name of Object.keys(files)) {
  fs.writeFileSync(path.join(root, "candidates", name), model.serialize(files[name]));
  console.log("wrote candidates/" + name);
}
