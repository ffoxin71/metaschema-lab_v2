// Comparisons inside the lab, to test a change of Hypha or of the checker
// (used on 17 December). For every candidate given:
//   - goal-directed evaluation against bottom-up (SPEC-hypha.md 10.2): for
//     every element its scope, read rounds and derived facts; every
//     constraint report; and a few queries;
//   - check all against element by element (SPEC-hypha.md 12): every rule's
//     mistakes, reports (as sets), constraint count and element count.
// Prints each difference and a summary; exits with 1 if there is one.
//   node tools/compare.js <candidate.json>...
// e.g. node tools/compare.js candidates/*.json candidates/old/*.json /tmp/cases/*.json
"use strict";

const path = require("path");
const fs = require("fs");
const root = path.join(__dirname, "..");
globalThis.Lab = {};
for (const f of ["util", "ids", "model", "hypha", "run", "starter", "scope"]) require(path.join(root, "js", f + ".js"));
const M = Lab.model;

const files = process.argv.slice(2);
if (!files.length) {
  console.log("node tools/compare.js <candidate.json>...");
  process.exit(1);
}
let elements = 0;
let runs = 0;
let different = 0;
const differ = (what) => {
  different++;
  if (different <= 20) console.log("DIFFERENT " + what);
};
const queries = ["X instance_of C", "X subclass_of C", "X can_have D", "V value_of D", "C declares D", "C has_attribute A",
  "R in_scope_of X", "X instance_of class", "X chain(instance_of) Y"];
for (const f of files) {
  const name = path.basename(f);
  const c = M.parse(fs.readFileSync(f, "utf8"));
  const src = c.rules.map((r, i) => ({ i: i, text: r.text }));

  // scope and facts, element by element
  for (const e of c.nodes.concat(c.links, c.rules)) {
    elements++;
    const a = Lab.scope.collect(c, e.id);
    const b = Lab.scope.collect(c, e.id, { goal: true });
    const k = (o) => JSON.stringify([o.ready, o.problem, o.rules, o.read, o.rounds, o.errors]);
    if (k(a) !== k(b)) differ(name + " scope of " + e.id);
    if (JSON.stringify(Lab.scope.about(c, e.id)) !== JSON.stringify(Lab.scope.about(c, e.id, { goal: true }))) {
      differ(name + " facts about " + e.id);
    }
  }
  // every report, and the queries
  const cards = (res) => c.rules.map((r, i) => {
    const k = res.cards.get(i);
    return JSON.stringify([k.errors, k.reports.map((x) => x.severity + " " + x.message).sort()]);
  }).join("\n");
  runs++;
  if (cards(Lab.hypha.evaluate(c, src, null)) !== cards(Lab.hypha.evaluate(c, src, null, undefined, { goal: true }))) {
    differ(name + " reports goal-directed");
  }
  const rows = (res) => (res.query && res.query.rows ? res.query.rows.map((r) => JSON.stringify(r)).sort().join("\n") : JSON.stringify(res.query));
  for (const q of queries) {
    runs++;
    if (rows(Lab.hypha.evaluate(c, src, q)) !== rows(Lab.hypha.evaluate(c, src, q, undefined, { goal: true }))) {
      differ(name + " query " + q);
    }
  }
  // check all against element by element
  runs++;
  const norm = (o) => JSON.stringify([o.elements, o.rules.map((r) => [r.errors, r.reports.map((x) => x.severity + " " + x.message).sort(), r.elements, r.constraints])]);
  if (norm(Lab.run.evaluate(c, null)) !== norm(Lab.run.evaluate(c, null, { byElement: true }))) differ(name + " check all");
}
console.log(files.length + " candidates, " + elements + " elements, " + runs + " runs: " + (different ? different + " differences" : "no difference"));
process.exit(different ? 1 : 0);
