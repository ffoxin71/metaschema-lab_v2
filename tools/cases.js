// The cases used to test a change: one mistake (or one allowed case) at a
// time, on the two floor candidates. They were used on 15 to 17 December to
// show that a change to the floor or to Hypha changes only what it should.
//
//   node tools/cases.js write <folder>   writes each case as a candidate file
//                                        (d00.json … for documents, g00.json …
//                                        for dogs), for tools/compare.js and
//                                        Mycelium's tools/parity.sh
//   node tools/cases.js reports          prints what the rule checker reports
//                                        for each case; run it before and after
//                                        a change and compare the two outputs
"use strict";

const path = require("path");
const fs = require("fs");
const root = path.join(__dirname, "..");
globalThis.Lab = {};
for (const f of ["util", "ids", "model", "hypha", "run", "starter", "scope"]) require(path.join(root, "js", f + ".js"));
const M = Lab.model;

// --- the document example (candidates/2026-12-12_floor_with_example.json) ---
const docText = fs.readFileSync(path.join(root, "candidates/2026-12-12_floor_with_example.json"), "utf8");
function fresh() {
  const c = M.parse(docText);
  const id = (s) => {
    const h = c.nodes.filter((n) => n.string === s);
    if (h.length !== 1) throw new Error(s + ": " + h.length + " nodes");
    return h[0].id;
  };
  const decl = (owner, a) =>
    c.links.find((l) => l.element1 === id(owner) && l.descriptor === id("has_attribute") && l.element2 === id(a)).id;
  const value = (subject, d) => c.links.find((l) => l.element1 === id(subject) && l.descriptor === d);
  const rule = (name) => c.rules.find((r) => r.name === name).id;
  return { c, id, decl, value, rule };
}
const setValue = (t, l, s) => {
  t.c.nodes.find((n) => n.id === l.element2).string = s;
};
const documentCases = [
  ["a paper without a title (refinement: paper needs one)", (t) => M.remove(t.c, t.value("Soliton paper", t.decl("document", "title")).id)],
  ["a book without a title (allowed: only papers need one)", (t) => { const b = M.addNode(t.c, "Some book"); M.addLink(t.c, b, t.id("instance_of"), t.id("book")); M.addLink(t.c, b, t.decl("document", "author"), t.id("Alice")); }],
  ["a second title (max 1 of document)", (t) => M.addLink(t.c, t.id("Soliton paper"), t.decl("paper", "title"), M.addNode(t.c, "Solitons, again"))],
  ["a title given through paper's declaration (allowed)", (t) => { const l = t.value("Soliton paper", t.decl("document", "title")); l.descriptor = t.decl("paper", "title"); }],
  ["a date out of range", (t) => setValue(t, t.value("Soliton paper", t.decl("document", "published")), "2026")],
  ["a date that is not a number", (t) => setValue(t, t.value("Soliton paper", t.decl("document", "published")), "March 2026")],
  ["a position that is not a number (an attribute of a link)", (t) => { const byAlice = t.c.links.find((l) => l.element2 === t.id("Alice") && l.descriptor === t.decl("document", "author")); const p = t.c.links.find((l) => l.element1 === byAlice.id); setValue(t, p, "first"); }],
  ["two positions on one author link", (t) => { const byAlice = t.c.links.find((l) => l.element2 === t.id("Alice") && l.descriptor === t.decl("document", "author")); M.addLink(t.c, byAlice.id, t.c.links.find((l) => l.element1 === byAlice.id).descriptor, M.addNode(t.c, "3")); }],
  ["a second remark on the rule (max 1)", (t) => { const d = t.decl("object", "remark"); M.addLink(t.c, t.rule("a title is not empty"), d, M.addNode(t.c, "Another remark.")); }],
  ["a remark on a link (allowed)", (t) => { const byBob = t.c.links.find((l) => l.element2 === t.id("Bob") && l.descriptor === t.decl("document", "author")); M.addLink(t.c, byBob.id, t.decl("object", "remark"), M.addNode(t.c, "Bob wrote the appendix.")); }],
  ["a class with two superclasses (allowed)", (t) => { const k = M.addNode(t.c, "textbook"); M.addLink(t.c, k, t.id("instance_of"), t.id("class")); M.addLink(t.c, k, t.id("subclass_of"), t.id("book")); M.addLink(t.c, k, t.id("subclass_of"), t.id("paper")); }],
  ["an instance of a class with two superclasses, without title", (t) => { const k = M.addNode(t.c, "textbook"); M.addLink(t.c, k, t.id("instance_of"), t.id("class")); M.addLink(t.c, k, t.id("subclass_of"), t.id("book")); M.addLink(t.c, k, t.id("subclass_of"), t.id("paper")); const x = M.addNode(t.c, "Some textbook"); M.addLink(t.c, x, t.id("instance_of"), k); M.addLink(t.c, x, t.decl("document", "author"), t.id("Bob")); }],
  ["two different attributes named title on book (a warning)", (t) => { const a = M.addNode(t.c, "title"); M.addLink(t.c, a, t.id("instance_of"), t.id("class")); M.addLink(t.c, a, t.id("subclass_of"), t.id("text")); M.addLink(t.c, t.id("book"), t.id("has_attribute"), a); }],
  ["declarations no object can meet together (a warning)", (t) => { M.addLink(t.c, t.decl("paper", "title"), t.id("min"), M.addNode(t.c, "2")); }],
  ["an author that is not an author", (t) => M.addLink(t.c, t.id("Soliton paper"), t.decl("document", "author"), t.id("book"))],
  ["an instance of the abstract class document", (t) => M.addLink(t.c, M.addNode(t.c, "Some document"), t.id("instance_of"), t.id("document"))],
  ["a loop of subclass_of links", (t) => M.addLink(t.c, t.id("document"), t.id("subclass_of"), t.id("paper"))],
  ["a class not a subclass of object", (t) => M.addLink(t.c, M.addNode(t.c, "orphan"), t.id("instance_of"), t.id("class"))],
  ["a value for an attribute the classes do not have", (t) => M.addLink(t.c, t.id("Alice"), t.decl("paper", "pages"), M.addNode(t.c, "3"))],
  ["an attribute without a type", (t) => M.addLink(t.c, t.id("book"), t.id("has_attribute"), M.addNode(t.c, "editor"))],
  ["a descriptor that is not a link_concept", (t) => M.addLink(t.c, t.id("Alice"), t.id("person"), t.id("Bob"))],
  ["a node with no class", (t) => M.addNode(t.c, "stray")],
  ["an empty title", (t) => setValue(t, t.value("Soliton paper", t.decl("document", "title")), "")],
];

// --- the dog example (candidates/2026-12-12_floor_dogs.json) ---
const dogText = fs.readFileSync(path.join(root, "candidates/2026-12-12_floor_dogs.json"), "utf8");
const dogCases = {
 "clean":(c,id,d,I,S)=>{},
 "collie latin":(c,id,d)=>M.addLink(c,id("collie"),d("species","latin name"),M.addNode(c,"C")),
 "Lassie abstract":(c,id,d)=>M.addLink(c,id("Lassie"),d("class","abstract"),M.addNode(c,"no")),
 "second remark":(c,id,d)=>M.addLink(c,c.links.find(l=>l.element1===id("Lassie")).id,d("object","remark"),M.addNode(c,"x")),
 "dog no latin":(c,id,d)=>M.remove(c,c.links.find(l=>l.element1===id("dog")&&l.descriptor===d("species","latin name")).id),
 "no dog subclass link":(c,id,d,I,S)=>{const l=c.links.find(l=>l.element1===id("dog")&&l.descriptor===id(S)&&l.element2===id("object"));if(l)M.remove(c,l.id);},
 "puppy no class link":(c,id,d,I,S)=>{const p=M.addNode(c,"puppy");M.addLink(c,p,id(S),id("collie"));M.addLink(c,M.addNode(c,"Rex"),id(I),p)},
 "Rex is instance of Lassie":(c,id,d,I)=>M.addLink(c,M.addNode(c,"Rex"),id(I),id("Lassie")),
 "dog abstract (Lassie through collie)":(c,id,d)=>M.addLink(c,id("dog"),d("class","abstract"),M.addNode(c,"yes")),
 "collie abstract (Lassie direct)":(c,id,d)=>M.addLink(c,id("collie"),d("class","abstract"),M.addNode(c,"yes")),
 "link with a bad descriptor":(c,id,d)=>M.addLink(c,id("Lassie"),id("Lassie"),id("dog")),
 "subclass loop":(c,id,d,I,S)=>M.addLink(c,id("dog"),id(S),id("collie")),
 "subclass of a non-class, two levels":(c,id,d,I,S)=>{const p=M.addNode(c,"puppy");M.addLink(c,p,id(I),id("class"));M.addLink(c,p,id(S),id("collie"));M.addLink(c,id("collie"),id(S),id("Lassie"))},
 "attribute without type":(c,id,d)=>{const a=M.addNode(c,"nickname");M.addLink(c,a,id("instance_of")||id("is_instance"),id("class"));M.addLink(c,id("species"),id("has_attribute"),a)},
 "value of the wrong kind (date)":(c,id,d,I,S)=>{const a=M.addNode(c,"born");M.addLink(c,a,id(S),id("date"));M.addLink(c,a,id(I),id("class"));const D=M.addLink(c,id("dog"),id("has_attribute"),a);M.addLink(c,id("Lassie"),D,M.addNode(c,"yesterday"))},
};
function freshDog(change) {
  const c = M.parse(dogText);
  const id = (s) => {
    const n = c.nodes.find((x) => x.string === s);
    return n && n.id;
  };
  const d = (o, a) => c.links.find((l) => l.element1 === id(o) && l.descriptor === id("has_attribute") && l.element2 === id(a)).id;
  change(c, id, d, "instance_of", "subclass_of");
  return c;
}

// Every case, as [file name, case name, candidate].
function all() {
  const out = [];
  documentCases.forEach(([name, change], i) => {
    const t = fresh();
    change(t);
    out.push(["d" + String(i).padStart(2, "0") + ".json", name, t.c]);
  });
  Object.entries(dogCases).forEach(([name, change], i) => {
    out.push(["g" + String(i).padStart(2, "0") + ".json", name, freshDog(change)]);
  });
  return out;
}

const [what, folder] = process.argv.slice(2);
if (what === "write" && folder) {
  fs.mkdirSync(folder, { recursive: true });
  const cases = all();
  for (const [file, , c] of cases) fs.writeFileSync(path.join(folder, file), M.serialize(c));
  console.log(cases.length + " cases written to " + folder);
} else if (what === "reports") {
  for (const [file, name, c] of all()) {
    const res = Lab.run.evaluate(c, null);
    const lines = [];
    c.rules.forEach((r, i) => {
      for (const e of res.rules[i].errors) lines.push("  mistake [" + r.name + "] " + e);
      for (const x of res.rules[i].reports) lines.push("  " + x.severity + " [" + r.name + "] " + x.message);
    });
    console.log(file + " " + name + ":" + (lines.length ? "" : " nothing"));
    for (const l of lines.sort()) console.log(l);
  }
} else {
  console.log("node tools/cases.js write <folder> | reports");
  process.exit(1);
}
