// The lab's side of the comparison with Mycelium (the repository's
// tools/parity.sh, which runs Mycelium's tools/parity/parity.cpp with the
// same arguments and compares the two outputs):
//   node tools/dump.js <what> <candidate.json>
// what:
//   check        what check all finds, rule by rule
//   scope        for every element: the derived facts about it, and why each
//                rule is in its scope (bottom-up)
//   scope-goal   the same, goal-directed
//   one          for every element: check one element
//   names        every rule shown with names, and stored again with ids
// Elements, and the rules of each element, are written in the order of their
// ids; a rule is named by its id (Mycelium reads rules in the order of their
// ids, the lab keeps the file's order).
"use strict";

const path = require("path");
const fs = require("fs");
const root = path.join(__dirname, "..");
globalThis.Lab = {};
for (const f of ["util", "ids", "model", "hypha", "run", "starter", "scope"]) require(path.join(root, "js", f + ".js"));
const [what, file] = process.argv.slice(2);
const c = Lab.model.parse(fs.readFileSync(file, "utf8"));
const ids = c.nodes.map((n) => n.id).concat(c.links.map((l) => l.id), c.rules.map((r) => r.id)).sort();
const out = [];
const nameOf = (id) => c.rules.find((r) => r.id === id).name;

if (what === "check") {
  const res = Lab.run.evaluate(c, null);
  c.rules.forEach((rule, i) => {
    const r = res.rules[i];
    out.push("RULE " + rule.name + " elements=" + r.elements + " errors=" + r.errors.length + " constraints=" + r.constraints);
    for (const e of r.errors) out.push("  ERR " + rule.name + " " + e);
    for (const x of r.reports) out.push("  " + rule.name + " " + x.severity + " " + x.message);
  });
  out.sort(); // the order of reports is not compared
} else if (what === "scope" || what === "scope-goal") {
  const goal = what === "scope-goal";
  for (const id of ids) {
    const ab = Lab.scope.about(c, id, { goal: goal });
    out.push("ELEMENT " + id + " facts=" + ab.facts.length + (ab.truncated ? " truncated" : ""));
    for (const x of ab.facts) out.push("  F " + x.s + " | " + x.rel + " | " + x.relId + " | " + x.o);
    const sc = Lab.scope.collect(c, id, { why: true, goal: goal });
    const byId = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
    for (const [r, st] of sc.why.slice().sort((a, b) => byId(a[0], b[0]))) {
      out.push("  WHY " + r);
      if (!st) {
        out.push("    none");
        continue;
      }
      const show = (s, d) => {
        const pad = " ".repeat(4 + 2 * d);
        if (s.kind === "test") {
          out.push(pad + "T " + s.text);
          return;
        }
        out.push(pad + s.s + " | " + s.rel + " | " + s.relId + " | " + s.o + " | w=" + (s.written ? 1 : 0) + " src=" + (s.source < 0 ? "-" : c.rules[s.source].id) +
          " line=" + s.line + " cut=" + (s.cut ? 1 : 0));
        for (const ch of s.children || []) show(ch, d + 1);
      };
      show(st, 0);
    }
  }
} else if (what === "one") {
  for (const id of ids) {
    const o = Lab.run.checkOne(c, id);
    out.push("ELEMENT " + id);
    for (const r of o.rules.slice().sort((a, b) => (a.rule < b.rule ? -1 : a.rule > b.rule ? 1 : 0))) {
      out.push("  RULE " + nameOf(r.rule) + " general=" + (r.general ? 1 : 0) + " constraints=" + r.constraints + " skipped=" + r.skipped);
      // the reports of a rule sorted: their order is not compared
      const found = r.errors.map((e) => "    ERR " + e).concat(r.reports.map((x) => "    " + x.severity + " " + x.message));
      for (const f of found.sort()) out.push(f);
    }
  }
} else if (what === "names") {
  // rules stored with ids, shown with names (SPEC-hypha.md 7.1): each rule
  // shown with names, and stored again from what is shown
  for (const r of c.rules.slice().sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))) {
    const shown = Lab.hypha.toNames(r.text, c.nodes);
    const stored = Lab.hypha.toIds(shown, c.nodes);
    out.push("RULE " + r.id + " same=" + (stored.text === r.text ? 1 : 0) + " ambiguous:" + stored.ambiguous.map((a) => " " + a).join(""));
    out.push(shown);
    out.push(stored.text);
  }
} else {
  console.log("node tools/dump.js check|scope|scope-goal|one|names <candidate.json>");
  process.exit(1);
}
console.log(out.join("\n"));
