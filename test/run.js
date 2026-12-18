// Tests of the parts that have no user interface: the model, the file format
// and the rule engine. Run with:   node test/run.js
"use strict";

const path = require("path");
const assert = require("assert");
const root = path.join(__dirname, "..");

globalThis.Lab = {};
require(path.join(root, "js/util.js"));
require(path.join(root, "js/ids.js"));
require(path.join(root, "js/model.js"));
require(path.join(root, "js/hypha.js"));
require(path.join(root, "js/run.js"));
require(path.join(root, "js/starter.js"));
require(path.join(root, "js/scope.js"));

const { model: M, run: db, starter, hypha: logic } = globalThis.Lab;
const fs = require("fs");
let passed = 0;

function test(name, fn) {
  fn();
  passed++;
  console.log("ok   " + name);
}

(async function () {

  // The id of the one node with this string.
  function idOf(c, string) {
    const hits = c.nodes.filter((n) => n.string === string);
    assert.strictEqual(hits.length, 1, "one node " + string);
    return hits[0].id;
  }
  const isUuid = Lab.ids.isUuid;
  // The example of the New… menu until 17 December: a small candidate of
  // instances and classes, kept as the fixture for the tests of the tool
  // itself (queries, scope, files, labels).
  const oldExample = () => {
    const c = M.parse(fs.readFileSync(path.join(root, "candidates/old/example-instances.json"), "utf8"));
    delete c.fixedIds; // what parse() reports about reading, not part of the candidate
    delete c.switchedOff;
    return c;
  };
  // The scope node ids a candidate's configuration names, as the starter's.
  const F = (function () {
    const cfg = starter.blank().scopeNodes;
    return { in_scope_of: cfg.inScopeOf, read_for: cfg.readFor, general_rules: cfg.generalRules };
  })();

  test("new ids are fixed: a UUIDv7 each, never one in use", function () {
    const c = M.empty();
    const a = M.addNode(c, "a");
    const b = M.addNode(c, "b");
    const l = M.addLink(c, a, a, b);
    assert.ok([a, b, l].every(isUuid), "UUIDs");
    assert.ok([a, b, l].every((id) => id[14] === "7"), "version 7");
    assert.strictEqual(new Set([a, b, l]).size, 3);
    assert.throws(() => M.addNode(c, "c", l), /already in use/);
    assert.throws(() => M.addLink(c, "", "", "", a), /already in use/);
    c.rules.push({ id: M.newId(c), name: "r", text: "" });
    assert.throws(() => M.addNode(c, "c", c.rules[0].id), /already in use/, "rule ids are taken too");
  });

  test("no id is written in the lab's code: the scope node ids come from the candidate's configuration", function () {
    const c = M.empty();
    assert.deepStrictEqual(c.scopeNodes, { inScopeOf: "", readFor: "", generalRules: "" }, "a new candidate has none set");
    const n = M.addNode(c, "in_scope_of");
    assert.ok(isUuid(n), "a node gets a new id, whatever its string");
    c.scopeNodes.inScopeOf = n;
    const back = M.parse(M.serialize(c));
    assert.deepStrictEqual(back.scopeNodes, { inScopeOf: n, readFor: "", generalRules: "" }, "kept in the file");
    for (const f of ["js/ids.js", "js/model.js", "js/scope.js", "js/run.js", "js/hypha.js", "js/main.js", "js/rules.js",
      "js/selection.js", "js/tables.js", "js/graph.js", "js/files.js", "js/util.js"]) {
      const text = fs.readFileSync(path.join(root, f), "utf8");
      assert.ok(!/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i.test(text), f + " names no id");
    }
  });

  test("a link may name anything, also ids that do not exist", function () {
    const c = M.empty();
    const l = M.addLink(c, "", "nowhere", "l1");
    assert.deepStrictEqual(c.links[0], { id: l, element1: "", descriptor: "nowhere", element2: "l1" });
  });

  test("rules are elements: they share the id space, links can name them", function () {
    const c = oldExample();
    const idx = M.index(c);
    const vocab = c.rules.find((r) => r.name === "vocabulary");
    assert.strictEqual(idx.get(vocab.id).shape, "rule");
    assert.strictEqual(M.label(idx, vocab.id), "vocabulary", "a rule is labelled by its name");
    assert.ok(M.exists(c, vocab.id));
    assert.strictEqual(M.resolveRef(c, "no loops"), c.rules.find((r) => r.name === "no loops").id,
      "a typed rule name means the rule, if no node has that string");
    const general = c.links.find((l) => l.element2 === vocab.id);
    assert.strictEqual(M.label(idx, general.id), "general_rules has_rule vocabulary");
  });

  test("labels shorten long ids to their last 8 characters, as Mycelium", function () {
    const c = M.empty();
    const n = M.addNode(c, "");
    const idx = M.index(c);
    assert.strictEqual(M.label(idx, n), "…" + n.slice(-8));
    assert.strictEqual(M.label(idx, "01a2f000-0000-7000-8000-00000000dead"), "?…0000dead");
    assert.strictEqual(M.label(idx, "short"), "?short");
  });

  test("removing a row leaves the links that named it alone", function () {
    const c = M.empty();
    const a = M.addNode(c, "a");
    M.addLink(c, a, a, a);
    M.remove(c, a);
    assert.strictEqual(c.nodes.length, 0);
    assert.strictEqual(c.links[0].element1, a);
  });

  test("labels read links as descriptor(element1, element2)", function () {
    const c = oldExample();
    const idx = M.index(c);
    const paper = idOf(c, "Soliton paper");
    assert.strictEqual(M.label(idx, paper), "Soliton paper");
    const l5 = c.links.find((l) => l.element1 === paper).id;
    assert.strictEqual(M.label(idx, l5), "Soliton paper is_instance pdf-file");
    assert.strictEqual(M.label(idx, "gone"), "?gone");
    const self = M.addLink(c, l5, l5, l5);
    c.links[c.links.length - 1].element1 = self; // a link that names itself
    assert.ok(M.label(M.index(c), self).length < 300);
  });

  test("a typed string is turned into the id of the one node that has it", function () {
    const c = oldExample();
    const paper = idOf(c, "Soliton paper");
    assert.strictEqual(M.resolveRef(c, "Soliton paper"), paper);
    assert.strictEqual(M.resolveRef(c, paper), paper);
    assert.strictEqual(M.resolveRef(c, "unknown"), "unknown");
    M.addNode(c, "Soliton paper");
    assert.strictEqual(M.resolveRef(c, "Soliton paper"), "Soliton paper"); // two nodes: not clear
  });

  test("a typed end of an id, as the tables show it, is turned into the one id that ends so", function () {
    const c = oldExample();
    const paper = idOf(c, "Soliton paper");
    assert.strictEqual(M.resolveRef(c, M.shortId(paper)), paper, "…12345678");
    assert.strictEqual(M.resolveRef(c, paper.slice(-5)), paper, "without the …");
    assert.strictEqual(M.resolveRef(c, paper.slice(-3)), paper.slice(-3), "fewer than 4 characters: kept as typed");
    const rule = c.rules[0];
    assert.strictEqual(M.resolveRef(c, rule.name), rule.id, "a rule by its name");
  });

  test("the starter candidates have the same fixed ids every time", function () {
    const a = starter.example(), b = starter.example();
    assert.deepStrictEqual(JSON.parse(JSON.stringify(a)), JSON.parse(JSON.stringify(b)));
    assert.ok(a.nodes.concat(a.links, a.rules).every((r) => isUuid(r.id)), "every id is a UUID");
    assert.deepStrictEqual(JSON.parse(JSON.stringify(starter.blank())), JSON.parse(JSON.stringify(starter.blank())));
  });

  test("the example of the New… menu is the floor with its document example (17 December)", function () {
    const file = M.parse(fs.readFileSync(path.join(root, "candidates/2026-12-12_floor_with_example.json"), "utf8"));
    assert.strictEqual(M.serialize(starter.example()), M.serialize(file), "js/starter.js holds the candidate (tools/embed-example.js)");
    const res = db.evaluate(starter.example(), null);
    assert.ok(res.rules.every((r) => r.errors.length === 0 && r.reports.length === 0), "nothing to report");
  });

  test("a candidate survives being written to a file and read back", function () {
    const c = oldExample();
    const paper = idOf(c, "Soliton paper");
    c.layout = { [paper]: [10, -20], [idOf(c, "class")]: [0, 0, 1] };
    c.notes = 'line one\n"quoted" and \\ backslash\n';
    const text = M.serialize(c);
    const back = M.parse(text);
    assert.strictEqual(back.fixedIds, 0, "nothing to fix");
    delete back.fixedIds;
    delete back.switchedOff;
    assert.deepStrictEqual(JSON.parse(JSON.stringify(back)), JSON.parse(JSON.stringify(c)));
    assert.strictEqual(M.serialize(back), text);
    const l5 = c.links.find((l) => l.element1 === paper);
    assert.ok(text.indexOf('    ["' + l5.id + '", "' + paper + '", "' + l5.descriptor + '", "' + l5.element2 + '"]') !== -1,
      "one link per line");
    assert.ok(text.indexOf('"format": 4') !== -1);
    assert.ok(text.indexOf('      "id": "' + c.rules[0].id + '",') !== -1, "a rule has its id");
    assert.ok(text.indexOf('      "text": [') !== -1, "the text of a rule, one line per entry");
    assert.ok(text.indexOf('"on"') === -1, "rules cannot be switched off: no \"on\"");
    assert.ok(!/"sql"|"helpers"|"kind"/.test(text), "no SQL in the file");
  });

  test("files with a repeated id, or of another kind, are refused", function () {
    assert.throws(() => M.parse('{"format":2,"nodes":[["a","x"],["a","y"]]}'), /more than once/);
    assert.throws(() => M.parse('{"format":2,"nodes":[["a","x"]],"links":[["a","","",""]]}'), /more than once/);
    assert.throws(() => M.parse('{"format":4,"nodes":[["a","x"]],"rules":[{"id":"a","name":"r","text":[]}]}'), /more than once/);
    assert.throws(() => M.parse('{"format":5,"nodes":[]}'), /Unknown file format/);
    assert.throws(() => M.parse("[]"), /not a metaschema candidate/);
    assert.throws(() => M.parse("nonsense"), /not a JSON file/);
  });

  test("files of format 3 get fixed ids, everywhere they are used", function () {
    const old = M.parse(JSON.stringify({
      format: 3,
      nodes: [["n1", "file"], ["is_instance", "is_instance"], ["n2", "in_scope_of"], ["01a2f000-0000-7000-8000-000000000001", "kept"]],
      links: [["l1", "n1", "is_instance", "n1"], ["l2", "l1", "is_instance", "nowhere"]],
      rules: [{ name: "r", on: true, text: ["warn  #n1 is_instance _  and  #l1 is_instance _", '  "#n1 {X}"  -- #nowhere'] }],
      layout: { n1: [1, 2], gone: [3, 4] },
    }));
    assert.strictEqual(old.fixedIds, 6, "4 nodes and links without a UUID, 1 link, and the rule");
    const file = idOf(old, "file"), inst = idOf(old, "is_instance");
    assert.ok([file, inst, old.links[0].id, old.links[1].id, old.rules[0].id].every(isUuid));
    assert.ok(isUuid(idOf(old, "in_scope_of")), "a scope node gets a new id too");
    assert.strictEqual(idOf(old, "kept"), "01a2f000-0000-7000-8000-000000000001", "a UUID is kept");
    assert.deepStrictEqual(old.links[0], { id: old.links[0].id, element1: file, descriptor: inst, element2: file });
    assert.deepStrictEqual(old.links[1], { id: old.links[1].id, element1: old.links[0].id, descriptor: inst, element2: "nowhere" });
    assert.strictEqual(old.rules[0].text,
      "warn  #" + file + " is_instance _  and  #" + old.links[0].id + " is_instance _\n" +
      '  "#' + file + ' {X}"  -- #nowhere');
    assert.deepStrictEqual(old.layout, { [file]: [1, 2], gone: [3, 4] });
    const again = M.parse(M.serialize(old));
    assert.strictEqual(again.fixedIds, 0, "saved, it has fixed ids");
    assert.strictEqual(again.nodes[0].id, file, "and keeps them");
  });

  test("files of format 2 store links as (id, descriptor, element1, element2)", function () {
    const old = M.parse('{"format":2,"nodes":[],"links":[["l1","d","a","b"]],"rules":[{"name":"r","on":true,"text":["warn node(X)"]}]}');
    assert.deepStrictEqual(old.links[0], { id: old.links[0].id, element1: "a", descriptor: "d", element2: "b" });
    assert.strictEqual(old.rules[0].text, "warn node(X)");
    const now = M.parse(M.serialize(old));
    assert.deepStrictEqual(now.links[0], old.links[0]);
    assert.ok(M.serialize(old).indexOf('["' + old.links[0].id + '", "a", "d", "b"]') !== -1);
  });

  test("a file of format 1 keeps its SQL as comments", function () {
    const old = {
      format: 1,
      nodes: [["a", "x"]],
      links: [],
      helpers: ["CREATE VIEW v AS", "  SELECT 1;"],
      rules: [
        { name: "in sql", on: true, sql: ["SELECT id", "FROM nodes"] },
        { name: "in sql too", on: true, kind: "sql", sql: ["SELECT 2"] },
        { name: "in the language", on: true, kind: "logic", sql: ["warn node(X)"] },
      ],
    };
    const c = M.parse(JSON.stringify(old));
    assert.deepStrictEqual(c.rules.map((r) => r.name), ["in sql", "in sql too", "in the language", "former SQL helpers"]);
    assert.ok(/^-- This rule was written in SQL/.test(c.rules[0].text));
    assert.ok(c.rules[0].text.indexOf("-- SELECT id\n-- FROM nodes") !== -1);
    assert.strictEqual(c.rules[2].text, "warn node(X)");
    assert.ok(c.rules[3].text.indexOf("--   SELECT 1;") !== -1);
    const res = db.evaluate(c, null);
    assert.ok(res.rules.every((r) => r.errors.length === 0), "they run, and comments alone are no error");
  });

  test("the blank candidate has no violations", function () {
    const res = db.evaluate(starter.blank(), null);
    assert.deepStrictEqual(res.rules.map((r) => [r.errors.length, r.reports.length]), [[0, 0], [0, 0]]);
  });

  test("the example warns about exactly the nodes that are no instance of anything", function () {
    const res = db.evaluate(oldExample(), "X instance_of file");
    assert.ok(res.scopeReady);
    assert.ok(res.rules.every((r) => r.errors.length === 0));
    assert.deepStrictEqual(res.rules.map((r) => r.reports.length), [0, 0, 0, 0, 8, 0, 0, 1]);
    assert.deepStrictEqual(res.rules[4].reports.map((r) => r.message).sort(), [
      "any file stored in Mycelium has no class", "description has no class",
      "general_rules has no class", "has_rule has no class", "in_scope_of has no class",
      "is_instance has no class", "is_subclass has no class", "read_for has no class",
    ]);
    assert.deepStrictEqual(res.scratch.rows, [[idOf(oldExample(), "Soliton paper")]], "Soliton paper is a file by inheritance");
  });

  // ---- the rule checker (js/run.js), as Mycelium's ---------------------------------------

  test("the checker goes element by element: general rules for all, other rules where they are in scope", function () {
    const c = oldExample();
    const res = db.evaluate(c, null);
    const total = c.nodes.length + c.links.length + c.rules.length;
    assert.strictEqual(res.elements, total, "every node, link and rule");
    const of = (name) => res.rules[c.rules.findIndex((r) => r.name === name)];
    assert.strictEqual(of("every node has a class").elements, total, "a general rule runs for every element");
    assert.strictEqual(of("a class has a description").elements, 2, "file and its subclass pdf-file, not the instance");
    assert.deepStrictEqual(of("a class has a description").reports.map((r) => r.message), ["pdf-file has no description"]);
  });

  test("Self in a parent's rule is the subclass being checked", function () {
    const c = oldExample();
    const title = M.addNode(c, "title");
    const hasRule = idOf(c, "has_rule");
    const id = M.newId(c);
    c.rules.push({ id: id, name: "a file has a title", text: 'warn  not Self title _\n      "{Self} has no title"' });
    M.addLink(c, idOf(c, "file"), hasRule, id);
    M.addLink(c, idOf(c, "file"), title, idOf(c, "file")); // file has one; pdf-file and Soliton paper not
    const r = db.evaluate(c, null).rules[c.rules.length - 1];
    assert.strictEqual(r.elements, 2, "file and pdf-file; instances get no class rules (yet)");
    assert.deepStrictEqual(r.reports.map((x) => x.message), ["pdf-file has no title"]);
    assert.deepStrictEqual(r.reports[0].values[0][0], "Self");
  });

  test("a rule in no scope does not run; without the scope nodes nothing runs", function () {
    const c = oldExample();
    const id = M.newId(c);
    c.rules.push({ id: id, name: "loose", text: "warn node(X)" });
    const r = db.evaluate(c, null).rules[c.rules.length - 1];
    assert.strictEqual(r.elements, 0);
    assert.deepStrictEqual(r.reports, []);
    const empty = M.empty();
    M.addNode(empty, "x");
    empty.rules.push({ id: M.newId(empty), name: "everything", text: "warn node(X)" });
    const res = db.evaluate(empty, null);
    assert.ok(!res.scopeReady);
    assert.deepStrictEqual(res.scopeUnset, ["inScopeOf", "readFor", "generalRules"], "not set in its configuration");
    assert.strictEqual(res.rules[0].elements, 0);
  });

  test("a rule without Self finds the same report for every element; it is kept once", function () {
    const c = starter.blank();
    const a = M.addNode(c, "a");
    const id = M.newId(c);
    c.rules.push({ id: id, name: "no Self", text: 'warn  X: _ #gone _\n      "{X}"' });
    M.addLink(c, F.general_rules, idOf(c, "has_rule"), id);
    M.addLink(c, a, "gone", a);
    const r = db.evaluate(c, null).rules[c.rules.length - 1];
    assert.ok(r.elements > 1);
    assert.strictEqual(r.reports.length, 1);
  });

  // ---- the scope engine (js/scope.js), as Mycelium's -----------------------------------

  const ruleId = (c, name) => c.rules.find((r) => r.name === name).id;
  const roundOf = (out, id) => { const e = out.read.find((x) => x[0] === id); return e ? e[1] : -1; };

  test("the example: a rule of a class is in the scope of the class and its subclasses, not its instances", function () {
    const c = oldExample();
    const scope = (s) => Lab.scope.collect(c, idOf(c, s));
    const description = ruleId(c, "a class has a description");
    assert.deepStrictEqual(scope("file").rules, [description], "attached to file");
    assert.deepStrictEqual(scope("pdf-file").rules, [description], "pdf-file has the rules of its parent");
    assert.deepStrictEqual(scope("Soliton paper").rules, [], "an instance gets nothing from its class (yet)");
    assert.deepStrictEqual(scope("class").rules, []);
    const paperPdf = M.addNode(c, "paper-pdf");
    M.addLink(c, paperPdf, idOf(c, "is_subclass"), idOf(c, "pdf-file"));
    assert.deepStrictEqual(Lab.scope.collect(c, paperPdf).rules, [description], "and so does a subclass of a subclass");
    assert.deepStrictEqual(scope("Soliton paper").read.map((x) => x[1]), [0, 0, 0, 0, 0, 0, 0], "the seven general rules are read first");
  });

  test("without the three scope nodes nothing is collected", function () {
    const c = M.empty();
    const x = M.addNode(c, "x");
    const out = Lab.scope.collect(c, x);
    assert.ok(!out.ready);
    assert.deepStrictEqual(out.unset, ["inScopeOf", "readFor", "generalRules"], "not configured");
    c.scopeNodes = { inScopeOf: F.in_scope_of, readFor: F.read_for, generalRules: F.general_rules };
    assert.deepStrictEqual(Lab.scope.collect(c, x).missing, [F.in_scope_of, F.read_for, F.general_rules],
      "configured, but no node has the ids");
  });

  // A candidate with the scope nodes, as Mycelium's scope_test.cpp builds it.
  function scopeCandidate() {
    const c = M.empty();
    c.scopeNodes = { inScopeOf: F.in_scope_of, readFor: F.read_for, generalRules: F.general_rules };
    M.addNode(c, "in_scope_of", F.in_scope_of);
    M.addNode(c, "read_for", F.read_for);
    M.addNode(c, "general_rules", F.general_rules);
    const includes = M.addNode(c, "includes");
    const rule = (name, text) => {
      const id = M.newId(c);
      c.rules.push({ id: id, name: name, text: text });
      return id;
    };
    return { c, rule, general: (r) => M.addLink(c, F.general_rules, includes, r), node: (s) => M.addNode(c, s) };
  }
  const FIRST_SCOPE_RULES = [
    "derive  R in_scope_of Self  if  Self has_rule R",
    "derive  R read_for Self     if  Self D _  and  D has_rule R",
    "derive  R read_for Self     if  _ D Self  and  D has_rule R",
  ].join("\n");

  test("general rules: linked to general_rules in either direction, with any descriptor", function () {
    const t = scopeCandidate();
    const x = t.node("x"), say = t.node("say"), isIn = t.node("is_in");
    const loose = t.rule("linked to nothing", "derive  R in_scope_of Self  if  node(Self)  and  rule(R)");
    const forward = t.rule("forward", "derive  R in_scope_of X  if  node(X)  and  R say X");
    const backward = t.rule("backward", "");
    const asDescriptor = t.rule("as descriptor", "derive  R in_scope_of Self  if  node(Self)  and  rule(R)");
    const target = t.rule("target", "");
    t.general(forward);
    M.addLink(t.c, backward, isIn, F.general_rules);
    M.addLink(t.c, target, F.general_rules, asDescriptor);
    M.addLink(t.c, target, say, x);
    const out = Lab.scope.collect(t.c, x);
    assert.strictEqual(roundOf(out, forward), 0);
    assert.strictEqual(roundOf(out, backward), 0);
    assert.strictEqual(roundOf(out, loose), -1, "a rule no link names is not general");
    assert.strictEqual(roundOf(out, asDescriptor), -1, "general_rules as descriptor does not count");
    assert.deepStrictEqual(out.rules, [target]);
  });

  test("FF's first scope rules: rules attached with has_rule, rules of descriptors read in rounds", function () {
    const t = scopeCandidate();
    const hasRule = t.node("has_rule"), sub = t.node("is_subclass_of"), file = t.node("file"), pdf = t.node("pdf-file");
    const scopeRules = t.rule("scope", FIRST_SCOPE_RULES);
    t.general(scopeRules);
    const title = t.rule("a file has a title", "");
    const inherit = t.rule("inheritance", "derive  R in_scope_of Self  if  Self is_subclass_of P  and  P has_rule R");
    M.addLink(t.c, file, hasRule, title);
    M.addLink(t.c, sub, hasRule, inherit);
    M.addLink(t.c, pdf, sub, file);
    const atFile = Lab.scope.collect(t.c, file);
    assert.deepStrictEqual(atFile.rules, [title]);
    assert.strictEqual(roundOf(atFile, scopeRules), 0);
    assert.strictEqual(roundOf(atFile, inherit), 1, "read through the incoming link pdf-file is_subclass_of file");
    const atPdf = Lab.scope.collect(t.c, pdf);
    assert.deepStrictEqual(atPdf.rules, [title], "pdf-file gets the rule of its parent");
    assert.strictEqual(atPdf.rounds, 1);
    assert.deepStrictEqual(Lab.scope.collect(t.c, sub).rules, [inherit]);
  });

  test("the scope engine: a stored link counts, mistakes are reported, 50 rounds at most", function () {
    const t = scopeCandidate();
    const x = t.node("x");
    const byHand = t.rule("by hand", "");
    M.addLink(t.c, byHand, F.in_scope_of, x);
    assert.deepStrictEqual(Lab.scope.collect(t.c, x).rules, [byHand], "R in_scope_of X, stored, counts");
    const broken = t.rule("broken", "derive R in_scope_of X if");
    t.general(broken);
    const out = Lab.scope.collect(t.c, x);
    assert.strictEqual(out.errors.length, 1);
    assert.strictEqual(out.errors[0][0], broken);
    assert.ok(Lab.scope.collect(t.c, "a b").problem.length > 0, "an id Hypha cannot write");

    const u = scopeCandidate();
    const holder = u.node("holder"), has = u.node("has");
    const ids = [];
    for (let i = 1; i <= 56; i++) ids.push(M.newId(u.c));
    u.general(u.rule("start", "derive  #" + ids[0] + " read_for X  if  node(X)"));
    for (let i = 0; i < 55; i++) {
      u.c.rules.push({ id: ids[i], name: "r" + (i + 1), text: "derive  #" + ids[i + 1] + " read_for X  if  node(X)" });
      M.addLink(u.c, holder, has, ids[i]);
    }
    const chain = Lab.scope.collect(u.c, holder);
    assert.ok(chain.stopped);
    assert.strictEqual(chain.rounds, Lab.scope.MAX_ROUNDS);
  });

  test("a file's former scope field is read and dropped", function () {
    const c = M.parse(JSON.stringify({ format: 3, nodes: [], links: [], scope: "applies_to", rules: [] }));
    assert.ok(!("scope" in c));
    assert.ok(M.serialize(c).indexOf('"scope"') === -1);
  });

  test("the structure rules accept a link that names a rule", function () {
    const c = starter.blank();
    const a = M.addNode(c, "a");
    M.addLink(c, a, a, c.rules[0].id);
    const res = db.evaluate(c, null);
    assert.deepStrictEqual(res.rules.map((r) => r.reports.length), [0, 0]);
  });

  test("the structure rules find ids that do not exist", function () {
    const c = starter.blank();
    const a = M.addNode(c, "a");
    const l = M.addLink(c, a, "gone", "");
    const res = db.evaluate(c, null);
    assert.deepStrictEqual(res.rules[0].reports.map((r) => r.values), [[["Self", l], ["D", "gone"]]]);
    assert.deepStrictEqual(res.rules[1].reports.map((r) => r.values), [[["Self", l], ["Y", ""]]]);
  });

  test("a broken rule reports its error and does not stop the others", function () {
    const c = starter.blank();
    const broken = M.newId(c);
    c.rules.unshift({ id: broken, name: "broken", text: "forbid X" });
    M.addLink(c, F.general_rules, idOf(c, "has_rule"), broken);
    const res = db.evaluate(c, null);
    assert.ok(/^line 1: expected/.test(res.rules[0].errors[0]));
    assert.strictEqual(res.rules[1].errors.length, 0);
  });

  // ---- Hypha ------------------------------------------------------------------------

  function chainCandidate() {
    const c = M.empty();
    for (const s of ["sub", "inst", "a", "b", "c", "d", "x", "multi word"]) M.addNode(c, s, s === "multi word" ? "mw" : s);
    M.addLink(c, "a", "sub", "b");
    M.addLink(c, "b", "sub", "c");
    M.addLink(c, "c", "sub", "a"); // a loop
    M.addLink(c, "x", "inst", "a");
    M.addLink(c, "x", "inst", "d");
    M.addLink(c, "x", "mw", "d");
    return c;
  }

  function run(c, texts, query) {
    const res = logic.evaluate(c, texts.map((t, i) => ({ i: i, text: t })), query === undefined ? null : query);
    return { cards: texts.map((t, i) => res.cards.get(i)), query: res.query };
  }

  function sorted(rows) {
    return rows.map((r) => r.join(" ")).sort();
  }

  test("chain follows any number of steps and finishes on a loop", function () {
    const r = run(chainCandidate(), ["derive A up C if A chain(sub) C"], "A up B");
    assert.deepStrictEqual(r.cards[0].errors, []);
    assert.strictEqual(r.query.rows.length, 9, "every pair of a, b, c, including each with itself");
    assert.deepStrictEqual(r.cards[0].derives, [{ name: "up", ref: "up", count: 9 }]);
  });

  test("chain_or_self includes the element itself", function () {
    const r = run(chainCandidate(), [], "d chain_or_self(sub) X");
    assert.deepStrictEqual(r.query.rows, [["d"]]);
  });

  test("derivations can be recursive and use each other across rules", function () {
    const r = run(chainCandidate(), [
      "derive A up C if A sub C\nderive A up C if A sub B and B up C",
      "derive X member C if X inst D and D up C",
    ], "x member C");
    assert.deepStrictEqual(sorted(r.query.rows), ["a", "b", "c"]);
  });

  test("not, count, comparisons and messages", function () {
    const r = run(chainCandidate(), [
      'forbid X inst _ and N = count(L where L: X inst _) and N > 1 "{X} has {N} classes"',
      'warn node(X) and not X inst _ and not X sub _ and not _ sub X and not _ inst X and not X `multi word` _ and not _ `multi word` X and X != sub and X != inst and X != mw "{X} is alone"',
    ]);
    assert.deepStrictEqual(r.cards[0].reports.map((x) => x.message), ["x has 2 classes"]);
    assert.strictEqual(r.cards[0].reports[0].severity, "error");
    assert.deepStrictEqual(r.cards[1].reports.map((x) => x.message), []);
    assert.deepStrictEqual(r.cards[0].reports[0].values, [["X", "x"], ["N", 2]]);
  });

  test("names in backticks, #ids, variable descriptors and L:", function () {
    const r = run(chainCandidate(), [], "L: X `multi word` Y and X D Z and #mw = #mw");
    assert.deepStrictEqual(r.query.columns, ["L", "X", "Y", "D", "Z"]);
    assert.strictEqual(r.query.rows.length, 3, "x has three stored links");
  });

  test("as_number, string and is_number read node strings", function () {
    const c = M.empty();
    M.addNode(c, "max", "max");
    M.addNode(c, "3", "three");
    M.addNode(c, "three", "word");
    M.addLink(c, "max", "max", "three");
    M.addLink(c, "max", "max", "word");
    const r = run(c, [
      'forbid max max M and not is_number(M) "{M} is not a number"',
      'forbid max max M and as_number(M) > 2 and string(M) = "3" "{M} is more than 2"',
    ]);
    assert.deepStrictEqual(r.cards[0].reports.map((x) => x.message), ["three is not a number"]);
    assert.deepStrictEqual(r.cards[1].reports.map((x) => x.message), ["3 is more than 2"]);
  });

  test("a derived name can add facts to a stored descriptor", function () {
    const r = run(chainCandidate(), ["derive A sub C if A sub B and B sub C"], "a sub X");
    assert.deepStrictEqual(sorted(r.query.rows), ["a", "b", "c"]);
  });

  test("is_date: a date written YYYYMMDD that exists in the calendar (17 December)", function () {
    const c = M.empty();
    const days = ["20260315", "20240229", "20000229", "20260229", "19000229", "20261399", "20260431", "2026", "2026-03-15", "abc", "09991231"];
    days.forEach((s, i) => M.addNode(c, s, "d" + i));
    const r = Lab.hypha.evaluate(c, [], "node(X) and is_date(X)");
    const dates = r.query.rows.map((x) => c.nodes.find((n) => n.id === x[0]).string).sort();
    assert.deepStrictEqual(dates, ["20000229", "20240229", "20260315"], "leap years by the Gregorian rule; month 1 to 12; the month's days; a year from 1000");
    const unbound = Lab.hypha.evaluate(c, [], "is_date(X)");
    assert.ok(/must be bound/.test(unbound.query.error));
  });

  test("explicit(d): only the written-down links, also when derivations add to d (16 December)", function () {
    const trans = ["derive A sub C if A sub B and B sub C"];
    const r = run(chainCandidate(), trans, "a explicit(sub) X");
    assert.deepStrictEqual(r.query.rows.map((x) => x[0]), ["b"], "only the link a sub b is written down");
    assert.strictEqual(run(chainCandidate(), trans, "a sub X").query.rows.length, 3, "without explicit the derived facts count too");
    const withId = run(chainCandidate(), trans, "L: a explicit(sub) X");
    assert.deepStrictEqual(withId.query.columns, ["L", "X"], "with L: the link itself too");
    assert.strictEqual(withId.query.rows.length, 1);
    const refused = run(chainCandidate(), trans, "L: a sub X");
    assert.ok(/L: can only name a stored link; sub is derived \(its written-down links: L: X explicit\(sub\) Y\)/.test(refused.query.error),
      "L: on a name that derivations add to is refused, with a hint");
    const only = run(chainCandidate(), ["derive A below C if A sub C"], "a explicit(below) X");
    assert.ok(/explicit\(…\) needs a node; below is only derived/.test(only.query.error), "a name that is only derived has no written-down links");
    const rule = run(chainCandidate(), ['forbid X explicit(sub) Y and Y explicit(sub) X "{X} and {Y}"', "derive A sub C if A sub B and B sub C"]);
    assert.deepStrictEqual(rule.cards[0].errors, []);
    assert.strictEqual(rule.cards[0].reports.length, 0, "written down, no two links point at each other");
  });

  test("the derived facts about an element, and why a derived fact holds (17 December)", function () {
    const c = chainCandidate();
    M.addNode(c, "tag", "tag");
    const texts = ["derive A sub C if A sub B and B sub C",
      "derive X in C if X inst D and D sub C",
      "derive X tag Y if X inst Y and N = count(L where L: X inst _) and N > 1 and not Y sub d"];
    const ev = (opts) => logic.evaluate(c, texts.map((t, i) => ({ i: i, text: t })), null, undefined, opts);
    // facts: derived only (x inst a is written down), sorted by relation, element 1, element 2
    const about = ev({ about: "x" }).facts.map((f) => [f.s, f.rel, f.o].join(" "));
    assert.deepStrictEqual(about, ["x in a", "x in b", "x in c", "x tag a", "x tag d"]);
    assert.deepStrictEqual(ev({ about: "a" }).facts.filter((f) => f.rel === "sub").map((f) => f.s + " " + f.o),
      ["a a", "a c", "b a", "c c"].filter((p) => p.includes("a")), "a written link is no derived fact (a sub b)");
    const why = ev({ explain: [["sub", "a", "c"], ["sub", "a", "b"], ["sub", "d", "a"], ["sub", "a", "a"], ["tag", "x", "d"]] }).why;
    // a sub c: one derive, both conditions written down
    assert.strictEqual(why[0].written, false);
    assert.strictEqual(why[0].source, 0);
    assert.strictEqual(why[0].line, 1);
    assert.deepStrictEqual(why[0].children.map((x) => [x.s, x.rel, x.o, x.written].join(" ")), ["a sub b true", "b sub c true"]);
    assert.strictEqual(why[1].written, true, "a written fact needs no explanation");
    assert.strictEqual(why[2], null, "a fact that does not hold");
    // a sub a lies on a loop; the explanation still ends, in written links
    const leaves = (st) => (st.children && st.children.length ? st.children.flatMap(leaves) : [st]);
    assert.strictEqual(why[3].written, false);
    assert.ok(leaves(why[3]).every((x) => x.kind === "fact" && x.written), "down to written links");
    // tests are shown with their values
    assert.deepStrictEqual(why[4].children.map((x) => (x.kind === "test" ? x.text : x.s + " " + x.rel + " " + x.o)),
      ["x inst d", "N = 2", "2 > 1", "not d sub d"]);
  });

  test("the scope view: why each rule is in scope, and the derived facts about the element", function () {
    const c = M.parse(fs.readFileSync(path.join(root, "candidates/2026-12-12_floor_dogs.json"), "utf8"));
    const lassie = idOf(c, "Lassie");
    const out = Lab.scope.collect(c, lassie, { why: true });
    const name = (id) => c.rules.find((r) => r.id === id).name;
    assert.deepStrictEqual(out.why.map((w) => name(w[0])), ["attributes", "cardinality"]);
    const st = out.why[0][1];
    assert.strictEqual(c.rules[st.source].name, "scope", "derived by the rule scope");
    assert.strictEqual(st.written, false);
    const all = (x) => [x].concat((x.children || []).flatMap(all));
    assert.ok(all(st).some((x) => x.s === lassie && x.rel === "instance_of" && x.o === idOf(c, "collie") && x.written),
      "down to the written link Lassie instance_of collie");
    assert.deepStrictEqual(Lab.scope.collect(c, lassie).why, [], "only when asked for");
    const facts = Lab.scope.about(c, lassie).facts.map((f) => f.rel + " " + M.label(M.index(c), f.o));
    assert.ok(facts.includes("instance_of object") && facts.includes("instance_of dog"));
    assert.ok(!facts.includes("instance_of collie"), "a written link is no derived fact");
  });

  test("goal-directed evaluation gives the same answers as bottom-up (17 December)", function () {
    const both = (c, texts, query) => {
      const src = texts.map((t, i) => ({ i: i, text: t }));
      const a = logic.evaluate(c, src, query === undefined ? null : query);
      const b = logic.evaluate(c, src, query === undefined ? null : query, undefined, { goal: true });
      const norm = (res) => JSON.stringify({
        cards: texts.map((t, i) => [res.cards.get(i).errors, res.cards.get(i).reports.map((r) => r.message).sort()]),
        rows: res.query && res.query.rows ? res.query.rows.map((r) => JSON.stringify(r)).sort() : res.query,
      });
      assert.strictEqual(norm(b), norm(a), JSON.stringify(texts) + " " + query);
    };
    const trans = "derive A sub C if A sub B and B sub C";
    both(chainCandidate(), [trans], "a sub X");
    both(chainCandidate(), [trans], "X sub a");
    both(chainCandidate(), [trans], "X sub Y");
    both(chainCandidate(), ["derive A up C if A chain(sub) C"], "x up B");
    both(chainCandidate(), ["derive A up C if A chain(sub) C"], "B up a");
    both(chainCandidate(), [], "d chain_or_self(sub) X");
    both(chainCandidate(), [trans, "derive X in C if X inst D and D sub C"], "x in C");
    both(chainCandidate(), [trans, 'forbid X inst _ and N = count(L where L: X inst _) and N > 1 "{X} has {N} classes"',
      'warn node(X) and not X sub _ and not _ sub X "{X} is alone"']);
    both(chainCandidate(), ["derive A r B if A sub B and not A r2 B\nderive A r2 B if A sub B and not A r B"], "A r B");
    // a question about one element derives only what it needs
    const c = M.parse(fs.readFileSync(path.join(root, "candidates/2026-12-12_floor_dogs.json"), "utf8"));
    const src = c.rules.map((r, i) => ({ i: i, text: r.text }));
    const lassie = idOf(c, "Lassie");
    both(c, c.rules.map((r) => r.text), "#" + lassie + " instance_of X");
    const full = logic.evaluate(c, src, "#" + lassie + " instance_of X");
    const goal = logic.evaluate(c, src, "#" + lassie + " instance_of X", undefined, { goal: true, checks: false });
    const count = (res) => Array.from(res.cards.values()).reduce((n, k) => n + k.derives.reduce((m, d) => m + d.count, 0), 0);
    assert.ok(count(goal) * 4 < count(full), "far fewer facts derived: " + count(goal) + " of " + count(full));
  });

  test("the scope engine gives the same scope goal-directed (17 December)", function () {
    for (const f of ["2026-12-12_floor_dogs.json", "2026-12-12_floor_with_example.json"]) {
      const c = M.parse(fs.readFileSync(path.join(root, "candidates", f), "utf8"));
      for (const e of c.nodes.concat(c.links, c.rules)) {
        const a = Lab.scope.collect(c, e.id);
        const b = Lab.scope.collect(c, e.id, { goal: true });
        assert.deepStrictEqual([b.rules, b.read, b.rounds, b.errors], [a.rules, a.read, a.rounds, a.errors], f + " " + e.id);
        assert.deepStrictEqual(Lab.scope.about(c, e.id, { goal: true }), Lab.scope.about(c, e.id), f + " " + e.id);
      }
    }
  });

  test("check all: derive once, then check; the same as element by element (17 December)", function () {
    for (const f of ["2026-12-12_floor_dogs.json", "2026-12-12_floor_with_example.json", "old/example-instances.json", "old/2026-11-21_schema_with_rules.json"]) {
      const c = M.parse(fs.readFileSync(path.join(root, "candidates", f), "utf8"));
      const a = db.evaluate(c, null, { byElement: true });
      const b = db.evaluate(c, null);
      const norm = (o) => o.rules.map((r) => JSON.stringify([r.errors, r.reports.map((x) => x.severity + " " + x.message).sort(), r.elements, r.constraints]));
      assert.deepStrictEqual(norm(b), norm(a), f);
      assert.strictEqual(b.elements, a.elements, f);
    }
  });

  test("a constraint without Self must be in a general rule (FF, 17 December)", function () {
    const c = M.parse(fs.readFileSync(path.join(root, "candidates/2026-12-12_floor_with_example.json"), "utf8"));
    const rule = c.rules.find((r) => r.name === "a title is not empty");
    rule.text += '\nwarn  node(X) and not X _ _ and not _ _ X "{X} stands alone"';
    for (const res of [db.evaluate(c, null), db.evaluate(c, null, { byElement: true })]) {
      const r = res.rules[c.rules.indexOf(rule)];
      assert.ok(r.errors.some((e) => /^line \d+: a constraint without Self must be in a general rule$/.test(e)), "a mistake of the rule");
      assert.ok(!r.reports.some((x) => /stands alone/.test(x.message)), "and it does not run");
    }
    // in a general rule it runs, once
    const g = c.rules.find((r) => r.name === "objects");
    g.text += '\nwarn  node(X) and X = #' + idOf(c, "Alice") + ' "{X} is here"';
    const res = db.evaluate(c, null);
    assert.deepStrictEqual(res.rules[c.rules.indexOf(g)].reports.filter((x) => /is here/.test(x.message)).map((x) => x.message), ["Alice is here"]);
  });

  test("check one element: its rules, goal-directed; together the same as check all (17 December)", function () {
    for (const f of ["2026-12-12_floor_dogs.json", "2026-12-12_floor_with_example.json"]) {
      const c = M.parse(fs.readFileSync(path.join(root, "candidates", f), "utf8"));
      // a few mistakes, so that there is something to report
      M.addNode(c, "stray");
      M.addLink(c, idOf(c, c.nodes.some((n) => n.string === "Lassie") ? "Lassie" : "Alice"), idOf(c, "instance_of"), idOf(c, "object"));
      const all = db.evaluate(c, null);
      const union = c.rules.map(() => new Set());
      for (const e of c.nodes.concat(c.links, c.rules)) {
        const one = db.checkOne(c, e.id);
        assert.ok(one.ready && !one.problem);
        for (const r of one.rules) {
          const i = c.rules.findIndex((x) => x.id === r.rule);
          for (const x of r.reports) union[i].add(x.severity + " " + x.message);
          assert.strictEqual(r.general, Lab.scope.generalRules(c).has(r.rule));
        }
      }
      const expected = all.rules.map((r) => r.reports.map((x) => x.severity + " " + x.message).sort());
      assert.deepStrictEqual(union.map((u) => Array.from(u).sort()), expected, f);
      assert.ok(expected.some((r) => r.length), "something was reported");
    }
  });

  test("mistakes are reported with their line", function () {
    const r = run(chainCandidate(), [
      "forbid X nothing Y",
      'forbid X sub Y "{Z}"',
      "derive A r B if not A sub B",
      "derive A r B if A sub B and not A r2 B\nderive A r2 B if A sub B and not A r B",
      "forbid X sub",
      "forbid X `no such name` Y",
      "derive A r3 B if A sub B and N = count(C where C r3 A) and N > 0",
    ]);
    assert.ok(/nothing is called nothing/.test(r.cards[0].errors[0]));
    assert.ok(/\{Z\}/.test(r.cards[1].errors[0]));
    assert.ok(/must be bound/.test(r.cards[2].errors[0]));
    assert.ok(/own negation/.test(r.cards[3].errors[0]));
    assert.ok(/^line 1: expected/.test(r.cards[4].errors[0]));
    assert.ok(/`no such name`/.test(r.cards[5].errors[0]));
    assert.ok(/own negation or count/.test(r.cards[6].errors[0]));
  });

  test("a name used by two nodes must be written as #id", function () {
    const c = chainCandidate();
    M.addNode(c, "sub", "sub2");
    const r = run(c, ["forbid X sub Y"]);
    assert.ok(/2 nodes are called sub; write one of #sub, #sub2/.test(r.cards[0].errors[0]));
    const ok = run(c, ["forbid X #sub Y"]);
    assert.strictEqual(ok.cards[0].reports.length, 3);
  });

  test("rules cannot be switched off: an older file's \"on\": false is dropped, and counted", function () {
    const c = M.parse(JSON.stringify({
      format: 4,
      nodes: [["a", "x"]],
      rules: [
        { id: "r1", name: "was on", on: true, text: ["warn node(X)"] },
        { id: "r2", name: "was off", on: false, text: ["warn node(X)"] },
        { id: "r3", name: "never had it", text: ["warn node(X)"] },
      ],
    }));
    assert.strictEqual(c.switchedOff, 1);
    assert.ok(c.rules.every((r) => !("on" in r)), "nothing is kept of it");
    c.scopeNodes = { inScopeOf: F.in_scope_of, readFor: F.read_for, generalRules: F.general_rules };
    M.addNode(c, "in_scope_of", F.in_scope_of);
    M.addNode(c, "read_for", F.read_for);
    M.addNode(c, "general_rules", F.general_rules);
    const inc = M.addNode(c, "includes");
    for (const r of c.rules) M.addLink(c, F.general_rules, inc, r.id);
    const res = db.evaluate(c, null);
    assert.deepStrictEqual(res.rules.map((r) => r.elements > 0), [true, true, true], "as general rules, all three run");
  });

  test("FF's candidate reports what its notes describe", function () {
    const c = M.parse(fs.readFileSync(path.join(root, "candidates/old/2026-11-21_schema_with_rules.json"), "utf8"));
    assert.ok(!db.evaluate(c, null).scopeReady, "it has no scope nodes, so the checker runs nothing");
    // Its rules are written from the whole graph's view: run them all at once, as before.
    const all = logic.evaluate(c, c.rules.map((r, i) => ({ i: i, text: r.text })), null);
    const byName = {};
    c.rules.forEach((r, i) => (byName[r.name] = all.cards.get(i)));
    for (const name of Object.keys(byName)) {
      const r = byName[name];
      assert.strictEqual(r.errors.length, 0, name + " has no errors in itself");
    }
    assert.strictEqual(byName["instance"].reports.length, 7);
    assert.strictEqual(byName["subclass"].reports.length, 2);
    assert.strictEqual(byName["descriptor is a link class"].reports.length, 8);
    assert.strictEqual(byName["attributes"].reports.length, 1);
    assert.strictEqual(byName["cardinality rule"].reports.length, 0);
    assert.strictEqual(byName["descriptor exists"].reports.length, 0);
    assert.strictEqual(byName["element 1 and element 2 exist"].reports.length, 0);
  });

  test("the candidate of 10 December runs under the rule checker", function () {
    const c = M.parse(fs.readFileSync(path.join(root, "candidates/old/2026-12-10_schema_with_scope.json"), "utf8"));
    assert.strictEqual(c.fixedIds, 0, "it has permanent ids");
    const res = db.evaluate(c, null);
    assert.ok(res.scopeReady, "it names its scope nodes");
    const byName = {};
    c.rules.forEach((r, i) => (byName[r.name] = res.rules[i]));
    for (const name of Object.keys(byName)) {
      assert.deepStrictEqual(byName[name].errors, [], name + " has no errors in itself");
      assert.ok(byName[name].elements > 0, name + " runs");
    }
    const count = (name) => byName[name].reports.length;
    assert.strictEqual(count("instance"), 12);
    assert.strictEqual(count("nodes without a class"), 12);
    assert.strictEqual(count("subclass"), 2);
    assert.strictEqual(count("descriptor is a link class"), 6);
    assert.strictEqual(count("attributes"), 1);
    assert.strictEqual(count("cardinality rule"), 0);
    assert.strictEqual(count("descriptor exists"), 0);
    assert.strictEqual(count("element 1 and element 2 exist"), 0);
    // the cardinality rule, attached with has_instance_rule, reaches test.pdf
    const id = (s) => c.nodes.find((n) => n.string === s).id;
    M.addLink(c, id("test.pdf"), id("title_attribute"), id("title"));
    const again = db.evaluate(c, null);
    const card = again.rules[c.rules.findIndex((r) => r.name === "cardinality rule")];
    assert.deepStrictEqual(card.reports.map((r) => r.message), ["test.pdf has 2 title_attribute; at most 1 allowed"]);
  });

  test("in the candidate with link classes, every descriptor is an instance of link_concept", function () {
    const c = M.parse(fs.readFileSync(path.join(root, "candidates/old/2026-12-10_link_classes.json"), "utf8"));
    assert.strictEqual(c.fixedIds, 0);
    const res = db.evaluate(c, "D instance_of link_concept");
    const label = (id) => M.label(M.index(c), id);
    const descriptors = res.scratch.rows.map((r) => label(r[0])).sort();
    assert.deepStrictEqual(descriptors, ["description", "has_rule", "in_scope_of", "is_instance", "is_subclass", "read_for"]);
    const byName = {};
    c.rules.forEach((r, i) => (byName[r.name] = res.rules[i]));
    for (const name of Object.keys(byName)) assert.deepStrictEqual(byName[name].errors, [], name);
    assert.strictEqual(byName["descriptor is a link_concept"].reports.length, 0);
    assert.strictEqual(byName["every node has a class"].reports.length, 2);
    assert.strictEqual(byName["instances"].reports.length, 0);
    // a link whose descriptor is no instance of link_concept is reported
    const id = (s) => c.nodes.find((n) => n.string === s).id;
    M.addLink(c, id("file"), id("pdf-file"), id("class"));
    const again = db.evaluate(c, null);
    const k = c.rules.findIndex((r) => r.name === "descriptor is a link_concept");
    assert.deepStrictEqual(again.rules[k].reports.map((r) => r.message),
      ["file pdf-file class has the descriptor pdf-file, which is not an instance of link_concept"]);
  });

  test("the object-oriented candidate: nothing to report, and mistakes are found", function () {
    const file = fs.readFileSync(path.join(root, "candidates/old/2026-12-11_object_oriented.json"), "utf8");
    const all = (c) => {
      const res = db.evaluate(c, null);
      const out = [];
      c.rules.forEach((r, i) => {
        assert.deepStrictEqual(res.rules[i].errors, [], r.name + " has no errors in itself");
        for (const x of res.rules[i].reports) out.push(x.message);
      });
      return out;
    };
    const c = M.parse(file);
    assert.strictEqual(c.fixedIds, 0);
    assert.deepStrictEqual(all(c), [], "correct data: nothing is reported");

    const with_ = (change) => {
      const d = M.parse(file);
      const id = (s) => d.nodes.find((n) => n.string === s).id;
      // the declaration of an attribute: the descriptor of its values
      id.decl = (a) => d.links.find((l) => l.descriptor === id("has_attribute") && l.element2 === id(a)).id;
      change(d, id);
      return all(d);
    };
    assert.deepStrictEqual(
      with_((d, id) => M.addLink(d, M.addNode(d, "Some document"), id("is_instance"), id("document"))),
      ["Some document is an instance of document, which is abstract",
       "Some document has 0 values for title; at least 1 required",
       "Some document has 0 values for author; at least 1 required"]);
    // the value of author is an instance of author itself: book is not
    assert.deepStrictEqual(with_((d, id) => M.addLink(d, id("Soliton paper"), id.decl("author"), id("book"))),
      ["book, the author of Soliton paper, is not an instance of author"]);
    // a person who is not an author cannot be an author
    assert.deepStrictEqual(with_((d, id) => {
      const carol = M.addNode(d, "Carol");
      M.addLink(d, carol, id("is_instance"), id("person"));
      M.addLink(d, carol, id.decl("full name"), M.addNode(d, "Carol King"));
      M.addLink(d, id("Soliton paper"), id.decl("author"), carol);
    }), ["Carol, the author of Soliton paper, is not an instance of author"]);
    // an object may have several classes: Bob is an author and a student
    assert.strictEqual(c.links.filter((l) => l.element1 === c.nodes.find((n) => n.string === "Bob").id &&
      l.descriptor === c.nodes.find((n) => n.string === "is_instance").id).length, 2);
    assert.deepStrictEqual(with_((d, id) => M.addLink(d, id("book"), id("is_subclass"), id("person"))),
      ["book has 2 superclasses; one is allowed (single inheritance)"]);
    assert.deepStrictEqual(with_((d, id) => M.addLink(d, id("book"), id("has_attribute"), M.addNode(d, "editor"))),
      ["editor has no class and is no value", "the attribute editor has no type: it is a subclass of nothing"]);
    // a class used as a type is not changed: person has no link to author
    const id = (s) => c.nodes.find((n) => n.string === s).id;
    assert.ok(!c.links.some((l) => l.element1 === id("person") && l.element2 === id("author")));
    // Alice and Bob are instances of author, which is below person (polymorphism)
    // the values use the declaration (document has_attribute author) as descriptor
    const declAuthor = c.links.find((l) => l.element1 === id("document") && l.descriptor === id("has_attribute") && l.element2 === id("author")).id;
    assert.ok(c.links.some((l) => l.element1 === id("Soliton paper") && l.descriptor === declAuthor && l.element2 === id("Bob")));
    assert.strictEqual(M.label(M.index(c), declAuthor), "document has_attribute author");
    for (const who of ["Alice", "Bob"]) {
      assert.ok(c.links.some((l) => l.element1 === id(who) && l.descriptor === id("is_instance") && l.element2 === id("author")), who + " is an author");
    }
  });

  test("the floor: fixed ids, nothing to report, and its rules find mistakes", function () {
    const file = fs.readFileSync(path.join(root, "candidates/2026-12-12_floor_with_example.json"), "utf8");
    const all = (c) => {
      const res = db.evaluate(c, null);
      const out = [];
      c.rules.forEach((r, i) => {
        assert.deepStrictEqual(res.rules[i].errors, [], r.name + " has no errors in itself");
        for (const x of res.rules[i].reports) out.push(x.message);
      });
      return out;
    };
    const c = M.parse(file);
    assert.strictEqual(c.fixedIds, 0);
    const floor = (id) => id.startsWith("00000000-0000-7000-8000-");
    // the floor is bundled by its ids: nodes from ...0001, links from ...1001, rules from ...2001
    assert.strictEqual(c.nodes.find((n) => n.string === "object").id, "00000000-0000-7000-8000-000000000001");
    assert.ok(c.links.filter((l) => floor(l.id)).every((l) => parseInt(l.id.slice(-12), 16) >= 0x1001 && parseInt(l.id.slice(-12), 16) < 0x2001));
    assert.ok(c.rules.filter((r) => floor(r.id)).every((r) => parseInt(r.id.slice(-12), 16) >= 0x2001));
    for (const k of ["inScopeOf", "readFor", "generalRules"]) assert.ok(floor(c.scopeNodes[k]), k + " is a floor node");
    assert.ok(!floor(c.nodes.find((n) => n.string === "document").id), "the example is not part of the floor");
    // one floor in both candidates (16 December)
    const dogs = M.parse(fs.readFileSync(path.join(root, "candidates/2026-12-12_floor_dogs.json"), "utf8"));
    const floorOf = (x) => JSON.stringify([x.nodes.filter((n) => floor(n.id)), x.links.filter((l) => floor(l.id)), x.rules.filter((r) => floor(r.id))]);
    assert.strictEqual(floorOf(c), floorOf(dogs), "the same floor as in floor_dogs");
    assert.deepStrictEqual(all(c), [], "correct data: nothing is reported");

    const with_ = (change) => {
      const d = M.parse(file);
      const id = (s) => d.nodes.find((n) => n.string === s).id;
      id.decl = (o, a) => d.links.find((l) => l.element1 === id(o) && l.descriptor === id("has_attribute") && l.element2 === id(a)).id;
      change(d, id);
      return all(d);
    };
    // refinement, counted per attribute: a paper needs a title, a book does not
    assert.deepStrictEqual(with_((d, id) => M.remove(d, d.links.find((l) => l.element1 === id("Soliton paper") && l.descriptor === id.decl("document", "title")).id)),
      ["On solitons has no class and is no value", "Soliton paper has 0 values for title; at least 1 required"]);
    assert.deepStrictEqual(with_((d, id) => {
      const l = d.links.find((k) => k.element1 === id("Soliton paper") && k.descriptor === id.decl("document", "title"));
      l.descriptor = id.decl("paper", "title");
    }), [], "a title through paper's declaration counts too");
    // multiple inheritance is allowed
    assert.deepStrictEqual(with_((d, id) => { const k = M.addNode(d, "textbook"); M.addLink(d, k, id("subclass_of"), id("book")); M.addLink(d, k, id("subclass_of"), id("paper")); }), []);
    // only being a class passes down (17 December): a subclass of a class is a
    // class without a class link of its own; its instance is checked as usual
    assert.deepStrictEqual(with_((d, id) => { const k = M.addNode(d, "textbook"); M.addLink(d, k, id("subclass_of"), id("book")); M.addLink(d, M.addNode(d, "Some textbook"), id("instance_of"), k); }).sort(),
      ["Some textbook has 0 values for author; at least 1 required"]);
    // ... and nothing else passes down: a subclass of an object is no class
    assert.deepStrictEqual(with_((d, id) => { const k = M.addNode(d, "textbook"); M.addLink(d, k, id("subclass_of"), id("Alice")); }).sort(),
      ["textbook has no class and is no value", "textbook is a subclass of Alice, which is not a class"]);
    // a class with neither a class link nor a superclass is reported
    assert.deepStrictEqual(with_((d, id) => { const k = M.addNode(d, "textbook"); M.addLink(d, M.addNode(d, "Some textbook"), id("instance_of"), k); }).sort(),
      ["Some textbook is an instance of textbook, which is not a class", "textbook has no class and is no value"]);
    // a statement about a link: the position of an author
    assert.deepStrictEqual(with_((d, id) => {
      const byAlice = d.links.find((l) => l.element2 === id("Alice") && l.descriptor === id.decl("document", "author"));
      d.nodes.find((n) => n.id === d.links.find((l) => l.element1 === byAlice.id).element2).string = "first";
    }), ["first, the position of Soliton paper (document has_attribute author) Alice, is not a number"]);
    // a date, and the remark at most once
    assert.deepStrictEqual(with_((d, id) => {
      d.nodes.find((n) => n.id === d.links.find((l) => l.descriptor === id.decl("document", "published")).element2).string = "2026";
    }), ["2026, the published of Soliton paper, is not a date (YYYYMMDD)"]);
    assert.deepStrictEqual(with_((d, id) => {
      d.nodes.find((n) => n.id === d.links.find((l) => l.descriptor === id.decl("document", "published")).element2).string = "20261399";
    }), ["20261399, the published of Soliton paper, is not a date (YYYYMMDD)"], "month 13 is no month (17 December)");
    assert.deepStrictEqual(with_((d, id) => M.addLink(d, id("document"), id.decl("object", "remark"), M.addNode(d, "A second remark."))),
      ["document has 2 values for remark; at most 1 allowed"]);
  });

  test("species, breed, dog: an instance of object at any level, nothing passes down, one instance_of and one subclass_of", function () {
    const file = fs.readFileSync(path.join(root, "candidates/2026-12-12_floor_dogs.json"), "utf8");
    const all = (c) => {
      const res = db.evaluate(c, null);
      const out = [];
      c.rules.forEach((r, i) => {
        assert.deepStrictEqual(res.rules[i].errors, [], r.name + " has no errors in itself");
        for (const x of res.rules[i].reports) out.push(x.message);
      });
      return out;
    };
    const c = M.parse(file);
    assert.ok(!c.nodes.some((n) => n.string === "link"), "no class link");
    assert.ok(!c.nodes.some((n) => n.id === "00000000-0000-7000-8000-000000000009"), "its number is not used again");
    assert.deepStrictEqual(all(c), [], "correct data: nothing is reported");
    const with_ = (change) => {
      const d = M.parse(file);
      const id = (s) => d.nodes.find((n) => n.string === s).id;
      id.decl = (o, a) => d.links.find((l) => l.element1 === id(o) && l.descriptor === id("has_attribute") && l.element2 === id(a)).id;
      change(d, id);
      return all(d);
    };
    const lassieCollie = (d, id) => d.links.find((l) => l.element1 === id("Lassie") && l.descriptor === id("instance_of")).id;
    // a link two levels of instances below object is an object: one remark is fine, two are not
    assert.deepStrictEqual(with_((d, id) => M.addLink(d, lassieCollie(d, id), id.decl("object", "remark"), M.addNode(d, "a second remark"))),
      ["Lassie instance_of collie has 2 values for remark; at most 1 allowed"]);
    // one level down, the levels stay apart
    assert.deepStrictEqual(with_((d, id) => M.addLink(d, id("Lassie"), id.decl("class", "abstract"), M.addNode(d, "no"))),
      ["Lassie has a value for abstract, but none of its classes has that attribute"]);
    // collie is below dog, and dog is a species, but collie is no species
    assert.deepStrictEqual(with_((d, id) => M.addLink(d, id("collie"), id.decl("species", "latin name"), M.addNode(d, "Canis collie"))),
      ["collie has a value for latin name, but none of its classes has that attribute"]);
    assert.deepStrictEqual(with_((d, id) => M.remove(d, d.links.find((l) => l.element1 === id("dog") && l.descriptor === id.decl("species", "latin name")).id)),
      ["Canis familiaris has no class and is no value", "dog has 0 values for latin name; at least 1 required"]);
    // everything reachable from object is an instance of object: a link, a rule, Lassie
    const q = db.evaluate(c, "X instance_of object");
    const objects = new Set(q.scratch.rows.map((r) => r[0]));
    const nid = (s) => c.nodes.find((n) => n.string === s).id;
    assert.ok(objects.has(c.links.find((l) => l.element1 === nid("Lassie")).id), "the link Lassie instance_of collie");
    assert.ok(objects.has(c.rules[0].id), "a rule");
    assert.ok(objects.has(nid("Lassie")), "Lassie");
    assert.ok(!objects.has(nid("Canis familiaris")), "a value is not an object");
    // a wrong instance link still makes an object, but it is reported
    assert.deepStrictEqual(with_((d, id) => { const r = M.addNode(d, "Rex"); M.addLink(d, r, id("instance_of"), id("Lassie")); M.addLink(d, r, id.decl("object", "remark"), M.addNode(d, "r")); }),
      ["Rex is an instance of Lassie, which is not a class"]);
    // only being a class passes down along subclass_of (FF, 17 December):
    // puppy is a class through collie, with or without a class link of its own
    assert.deepStrictEqual(with_((d, id) => { const p = M.addNode(d, "puppy"); M.addLink(d, p, id("subclass_of"), id("collie")); M.addLink(d, M.addNode(d, "Rex"), id("instance_of"), p); }), []);
    // ... but no other membership: puppy is no breed and no species, so it
    // cannot carry a latin name (FF, 15 December)
    assert.deepStrictEqual(with_((d, id) => { const p = M.addNode(d, "puppy"); M.addLink(d, p, id("subclass_of"), id("dog")); M.addLink(d, p, id.decl("species", "latin name"), M.addNode(d, "C. puppy")); }),
      ["puppy has a value for latin name, but none of its classes has that attribute"]);
    // one way to say that something is a class (FF, 17 December): a class link
    // on a class that has a superclass is not needed, and is a warning
    assert.deepStrictEqual(with_((d, id) => { const p = M.addNode(d, "puppy"); M.addLink(d, p, id("subclass_of"), id("collie")); M.addLink(d, p, id("instance_of"), id("class")); M.addLink(d, M.addNode(d, "Rex"), id("instance_of"), p); }),
      ["puppy instance_of class is not needed: puppy is a class through its superclass collie"]);
    // ... and a root class writes instance_of class, never subclass_of object
    assert.deepStrictEqual(with_((d, id) => { const k = M.addNode(d, "cat"); M.addLink(d, k, id("subclass_of"), id("object")); M.addLink(d, M.addNode(d, "Tom"), id("instance_of"), k); }),
      ["cat is written as a subclass of object: write cat instance_of class instead"]);
    assert.deepStrictEqual(with_((d, id) => { const k = M.addNode(d, "cat"); M.addLink(d, k, id("subclass_of"), id("object")); M.addLink(d, k, id("instance_of"), id("class")); }),
      ["cat is written as a subclass of object: write cat instance_of class instead"]);
    // every class but object is a subclass of object (FF, 17 December): dog,
    // a class through species, is below object without a link of its own
    const isBelowObject = (x) => db.evaluate(c, "#" + x + " subclass_of #" + nid("object")).scratch.rows.length > 0;
    assert.ok(isBelowObject(nid("dog")) && isBelowObject(nid("collie")) && isBelowObject(nid("species")), "dog, collie, species below object");
    assert.ok(!isBelowObject(nid("object")), "object is not below itself");
    assert.ok(!isBelowObject(nid("Lassie")), "an instance is no class, so not below object");
    // a root class writes one of the two links, and the other follows
    assert.deepStrictEqual(with_((d, id) => { const k = M.addNode(d, "cat"); M.addLink(d, k, id("instance_of"), id("class")); M.addLink(d, M.addNode(d, "Tom"), id("instance_of"), k); }), []);
    // a descriptor is a class whose instances are links, and a subclass of object (FF, 17 December)
    const isClass = (x) => db.evaluate(c, "#" + x + " instance_of #" + nid("class")).scratch.rows.length > 0;
    assert.ok(isClass(nid("instance_of")) && isClass(nid("has_attribute")), "descriptors are classes");
    const decl = c.links.find((l) => l.descriptor === nid("has_attribute") && l.element2 === nid("latin name")).id;
    assert.ok(isClass(decl), "a declaration is a descriptor, so a class too");
    // values on a link are checked (FF, 17 December: the object line decided; links are objects)
    assert.deepStrictEqual(with_((d, id) => {
      const l = d.links.find((k) => k.element1 === id("Lassie") && k.descriptor === id("instance_of")).id;
      M.addLink(d, l, id.decl("class", "abstract"), M.addNode(d, "yes"));
      M.addLink(d, l, id.decl("object", "remark"), M.addNode(d, "a second remark"));
    }).sort(), ["Lassie instance_of collie has 2 values for remark; at most 1 allowed",
      "Lassie instance_of collie has a value for abstract, but none of its classes has that attribute"]);
    // one relation instance_of, written down or derived; I: … finds only the written-down links (FF, 16 December)
    assert.ok(!c.nodes.some((n) => n.string === "is_instance" || n.string === "is_subclass"), "renamed instance_of and subclass_of");
    // one relation subclass_of, written down or derived (FF, 16 December)
    const subOf = (q) => db.evaluate(c, q).scratch.rows.map((r) => c.nodes.find((n) => n.id === r[r.length - 1]).string).sort();
    assert.deepStrictEqual(subOf("#" + nid("collie") + " subclass_of C"), ["dog", "object"]);
    assert.deepStrictEqual(subOf("#" + nid("collie") + " explicit(subclass_of) C"), ["dog"]);
    const lassie = nid("Lassie");
    const classesOf = (q) => db.evaluate(c, q).scratch.rows.map((r) => c.nodes.find((n) => n.id === r[r.length - 1]).string).sort();
    assert.deepStrictEqual(classesOf("#" + lassie + " instance_of C"), ["collie", "dog", "object"]);
    assert.deepStrictEqual(classesOf("#" + lassie + " explicit(instance_of) C"), ["collie"]);
    assert.deepStrictEqual(with_((d, id) => M.addLink(d, id("dog"), id.decl("class", "abstract"), M.addNode(d, "yes"))), [],
      "dog abstract: Lassie is a dog only through collie, not a direct instance");
    assert.deepStrictEqual(with_((d, id) => M.addLink(d, id("collie"), id.decl("class", "abstract"), M.addNode(d, "yes"))),
      ["Lassie is an instance of collie, which is abstract"]);
  });

  test("rules stored with ids, shown with names: what is translated and what stays", function () {
    const nodes = [
      { id: "n1", string: "instance_of" }, { id: "n2", string: "class" }, { id: "n3", string: "latin name" },
      { id: "n4", string: "title" }, { id: "n5", string: "title" }, { id: "n6", string: "Lassie" },
      { id: "n7", string: "node" }, { id: "n8", string: "a`b" },
    ];
    const typed = [
      "-- instance_of in a comment stays",
      "derive  X kind_of C  if  X chain(instance_of) C  and  node(X)",
      "forbid  Self explicit(instance_of) C  and  not C instance_of class  and  `latin name` = \"class\"",
      "        and  Self title Y  and  Y = `Lassie`  and  Self node #n8  and  Self #nothing _",
      "        \"{Self} is no class\"",
    ].join("\n");
    const stored = logic.toIds(typed, nodes);
    assert.strictEqual(stored.text, [
      "-- instance_of in a comment stays",
      "derive  X kind_of C  if  X chain(#n1) C  and  node(X)",
      "forbid  Self explicit(#n1) C  and  not C #n1 #n2  and  #n3 = \"class\"",
      "        and  Self title Y  and  Y = #n6  and  Self #n7 #n8  and  Self #nothing _",
      "        \"{Self} is no class\"",
    ].join("\n"));
    assert.deepStrictEqual(stored.ambiguous, ["title"], "two nodes are called title: it stays a name");
    // shown again: names, except the ids that cannot be a name (a backtick in
    // the string, an id that names nothing)
    assert.strictEqual(logic.toNames(stored.text, nodes), typed);
    // a string two nodes share stays an id
    assert.strictEqual(logic.toNames("X #n4 Y", nodes), "X #n4 Y");
    // asked which one is meant: the chosen node, if it has that name
    const picked = logic.toIds("X title Y and Y title Z", nodes, { title: "n5" });
    assert.strictEqual(picked.text, "X #n5 Y and Y #n5 Z");
    assert.deepStrictEqual(picked.ambiguous, []);
    assert.deepStrictEqual(logic.toIds("X title Y", nodes, { title: "n1" }).ambiguous, ["title"], "a choice of another node counts not");
    // a text that cannot be read stays as it is
    assert.strictEqual(logic.toIds("forbid X class \"open", nodes).text, "forbid X class \"open");
  });

  test("rules stored with ids give the same answers as with names, and renaming a node changes nothing", function () {
    for (const file of ["2026-12-12_floor_with_example.json", "2026-12-12_floor_dogs.json"]) {
      const c = M.parse(fs.readFileSync(path.join(root, "candidates", file), "utf8"));
      const answers = (x) => db.evaluate(x, null).rules.map((r) => ({
        errors: r.errors, elements: r.elements,
        reports: r.reports.map((p) => p.severity + " " + JSON.stringify(p.values)).sort(),
      }));
      const stored = answers(c);
      assert.ok(c.rules.every((r) => logic.toIds(r.text, c.nodes).text === r.text), file + ": every rule is stored with ids");
      const named = M.parse(M.serialize(c));
      for (const r of named.rules) r.text = logic.toNames(r.text, named.nodes);
      assert.ok(named.rules.some((r) => /\binstance_of\b/.test(r.text)), file + ": shown with names");
      assert.deepStrictEqual(answers(named), stored, file + ": with names as with ids");
      const renamed = M.parse(M.serialize(c));
      for (const n of renamed.nodes) if (/^(instance_of|subclass_of|has_attribute|class|object)$/.test(n.string)) n.string = n.string + " renamed";
      assert.deepStrictEqual(answers(renamed), stored, file + ": the same after renaming nodes");
      const scope = renamed.rules.find((r) => r.name === "scope");
      assert.ok(logic.toNames(scope.text, renamed.nodes).includes("`instance_of renamed`"), file + ": shown with the new names");
    }
  });

  test("the proposal of 25 November passes all its rules", function () {
    const c = M.parse(fs.readFileSync(path.join(root, "candidates/old/proposal-2026-11-25.json"), "utf8"));
    const res = db.evaluate(c, "pdf-file offers A");
    const all = logic.evaluate(c, c.rules.map((r, i) => ({ i: i, text: r.text })), null);
    for (const r of all.cards.values()) {
      assert.deepStrictEqual(r.errors, []);
      assert.deepStrictEqual(r.reports.map((x) => x.message), []);
    }
    const stringOf = (id) => c.nodes.find((n) => n.id === id).string;
    assert.deepStrictEqual(res.scratch.rows.map((r) => stringOf(r[0])).sort(), ["hash", "path"]);
  });

  console.log("\n" + passed + " tests passed");
})().catch(function (e) {
  console.error("FAILED: " + (e && e.stack ? e.stack : e));
  process.exit(1);
});
