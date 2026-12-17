// Running the rules and the query. Both are written in Hypha (js/hypha.js);
// nothing in the lab is written in another language.
//
// The rule checker works as Mycelium's (Agent::check). What it means is
// decided by FF (1 December 2026, element by element; 15 to 17 December, the
// two ways to check, SPEC-hypha.md 12): every element (node, link and rule)
// is checked against the general rules and the rules in its scope
// (js/scope.js), with Self = the element; a report found for several
// elements is kept once. Without the scope nodes nothing is checked. The
// query is answered with the derivations of every rule.
//
// How it is done:
//   check all (evaluate):    derive once, then check. Every rule is
//       evaluated once over the whole graph, the scope facts included, and
//       each constraint runs once with Self free: Self runs over every
//       element, and a constraint of a rule that is not general holds only
//       where the rule is in scope. A constraint without Self runs once; in
//       a rule that is not general it is a mistake (SPEC-hypha.md 9.2).
//   element by element (evaluate with { byElement: true }): as until 17
//       December, for comparison: for each element its rules, with Self =
//       the element.
//   check one element (checkOne): the rules in its scope, goal-directed
//       (SPEC-hypha.md 10.2), with Self = the element; a constraint without
//       Self runs only in "check all".
(function (Lab) {
  "use strict";

  const MAX_REPORTS = 2000;

  function emptyRule() {
    return { errors: [], derives: [], reports: [], constraints: 0, skipped: 0, truncated: false, elements: 0 };
  }

  // Adds reports to a rule's entry, each once, at most MAX_REPORTS.
  function addReports(r, reports, seen) {
    for (const rep of reports) {
      if (r.reports.length >= MAX_REPORTS) {
        r.truncated = true;
        break;
      }
      const key = JSON.stringify([rep.severity, rep.message, rep.values]);
      if (!seen.has(key)) {
        seen.add(key);
        r.reports.push(rep);
      }
    }
  }

  // query: the text of the query, or null. opts.byElement: element by element.
  // Returns { rules: [...], scratch, scopeReady, scopeMissing, elements }. The
  // entry of a rule is { errors, derives, reports, constraints, skipped,
  // truncated, elements }; elements is how many elements it was checked for
  // (0: it is in no scope and did not run). scratch is { columns, rows,
  // truncated }, { error }, or null.
  function evaluate(c, query, opts) {
    const out = { rules: c.rules.map(emptyRule), scratch: null, scopeReady: false, scopeUnset: [], scopeMissing: [], elements: 0 };
    const elements = c.nodes.map((n) => n.id).concat(c.links.map((l) => l.id), c.rules.map((r) => r.id));

    // Are the three scope node ids configured, and are the nodes there?
    const probe = Lab.scope.collect(c, "");
    out.scopeReady = probe.ready;
    out.scopeUnset = probe.unset;
    out.scopeMissing = probe.missing;

    if (probe.ready) {
      if (opts && opts.byElement) byElement(c, elements, out);
      else checkAll(c, elements, out);
    }

    const q = typeof query === "string" && query.trim() !== "" ? query : null;
    if (q !== null) {
      const all = c.rules.map((r, i) => ({ i: i, text: r.text }));
      out.scratch = Lab.hypha.evaluate(c, all, q).query;
    }
    return out;
  }

  // The sources that are not general rules, with their rule ids (for Hypha's check option).
  function notGeneral(c, positions) {
    const general = Lab.scope.generalRules(c);
    const ruleOf = new Map();
    for (const i of positions) if (!general.has(c.rules[i].id)) ruleOf.set(i, c.rules[i].id);
    return ruleOf;
  }

  // Check all: derive once, then check.
  function checkAll(c, elements, out) {
    const scopeNode = c.scopeNodes.inScopeOf;
    const all = c.rules.map((r, i) => i);
    const ruleOf = notGeneral(c, all);
    const res = Lab.hypha.evaluate(c, all.map((i) => ({ i: i, text: c.rules[i].text })), "R #" + scopeNode + " X", undefined,
      { check: { mode: "all", scopeNode: scopeNode, ruleOf: ruleOf } });
    out.elements = elements.length;
    // how many elements each rule that is not general is in the scope of
    const isElement = new Set(elements);
    const scoped = new Map();
    for (const [r, x] of res.query && res.query.rows ? res.query.rows : []) {
      if (!isElement.has(x)) continue;
      scoped.set(r, (scoped.get(r) || 0) + 1);
    }
    const order = new Map(elements.map((id, k) => [id, k]));
    const selfAt = (rep) => {
      const v = rep.values.find((p) => p[0] === "Self");
      return v && order.has(v[1]) ? order.get(v[1]) : -1;
    };
    all.forEach((i) => {
      const found = res.cards.get(i);
      const r = out.rules[i];
      r.errors = found.errors;
      r.derives = found.derives;
      r.constraints = found.constraints;
      r.elements = ruleOf.has(i) ? scoped.get(c.rules[i].id) || 0 : elements.length;
      if (r.elements === 0) return; // in no scope: does not run
      // in the order of the elements, as element by element
      const sorted = found.reports.map((rep, k) => [selfAt(rep), k, rep]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map((x) => x[2]);
      addReports(r, sorted, new Set());
      r.truncated = r.truncated || found.truncated;
    });
  }

  // Element by element, as until 17 December (for comparison).
  function byElement(c, elements, out) {
    const position = new Map();
    c.rules.forEach((r, i) => position.set(r.id, i));
    const seen = c.rules.map(() => new Set());
    const described = c.rules.map(() => false);
    for (const element of elements) {
      const scope = Lab.scope.collect(c, element);
      if (!scope.ready || scope.problem) continue; // an id Hypha cannot write: no scope
      out.elements++;
      // The general rules (read first, round 0) and the rules in scope.
      const run = new Set();
      for (const [id, round] of scope.read) if (round === 0) run.add(position.get(id));
      for (const id of scope.rules) run.add(position.get(id));
      if (!run.size) continue;
      const order = Array.from(run).sort((a, b) => a - b);
      const res = Lab.hypha.evaluate(c, order.map((i) => ({ i: i, text: c.rules[i].text })), null, element,
        { check: { mode: "element", ruleOf: notGeneral(c, order) } });
      for (const i of order) {
        const found = res.cards.get(i);
        const r = out.rules[i];
        r.elements++;
        if (!described[i]) {
          described[i] = true;
          r.errors = found.errors;
          r.derives = found.derives;
          r.constraints = found.constraints;
        }
        addReports(r, found.reports, seen[i]);
        r.truncated = r.truncated || found.truncated;
      }
    }
  }

  // Check one element: the rules in its scope (and the general rules),
  // goal-directed, with Self = the element. Returns { ready, unset, missing,
  // problem, scope (Lab.scope.collect, with why), rules: [{ rule, general,
  // errors, reports, constraints, skipped, truncated }] in the order of the
  // rules }.
  function checkOne(c, element) {
    const scope = Lab.scope.collect(c, element, { goal: true, why: true });
    const out = { ready: scope.ready, unset: scope.unset, missing: scope.missing, problem: scope.problem, scope: scope, rules: [] };
    if (!scope.ready || scope.problem) return out;
    const position = new Map();
    c.rules.forEach((r, i) => position.set(r.id, i));
    const run = new Set();
    for (const [id, round] of scope.read) if (round === 0) run.add(position.get(id));
    for (const id of scope.rules) run.add(position.get(id));
    const order = Array.from(run).sort((a, b) => a - b);
    const ruleOf = notGeneral(c, order);
    const res = Lab.hypha.evaluate(c, order.map((i) => ({ i: i, text: c.rules[i].text })), null, element,
      { goal: true, check: { mode: "one", ruleOf: ruleOf } });
    for (const i of order) {
      const found = res.cards.get(i);
      const r = emptyRule();
      r.rule = c.rules[i].id;
      r.general = !ruleOf.has(i);
      r.errors = found.errors;
      r.derives = found.derives;
      r.constraints = found.constraints;
      r.skipped = found.skipped;
      addReports(r, found.reports, new Set());
      r.truncated = found.truncated;
      out.rules.push(r);
    }
    return out;
  }

  Lab.run = { evaluate, checkOne };
})((globalThis.Lab = globalThis.Lab || {}));
