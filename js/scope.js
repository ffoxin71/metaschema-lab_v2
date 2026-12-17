// The scope tab: which rules are in the scope of the selected element.
//
// The scope engine is Mycelium's (agent/src/scope.cpp), written again here so
// that a candidate behaves the same in both. It works with three nodes, by the
// ids the candidate's configuration names ("scopeNodes" in the candidate file,
// as Mycelium's .mycelium/settings.json); no id is written in the code:
//
//   in_scope_of     R in_scope_of X    rule R is in the scope of X: it concerns X
//   read_for        R read_for X       while collecting for X, read the text of rule R too
//   general_rules   a rule linked to this node (in either direction, with any
//                   descriptor) is a general rule
//
// What scope means is said by scope rules, which are ordinary rules. To
// collect for an element X:
//   1. read every general rule;
//   2. ask which rules are to be read for X, and read them too;
//   3. repeat 2 until a round reads nothing new (at most 50 rounds);
//   4. ask which rules are in the scope of X.
//
// The rule checker (js/run.js) runs, for each element, the general rules and
// the rules in its scope.
(function (Lab) {
  "use strict";

  const M = Lab.model;
  const esc = Lab.util.esc;
  const short = Lab.util.short;
  const MAX_ROUNDS = 50;
  let app, box;
  let checked = null; // { id, result }: the last "check this element", for the element shown

  // ---- the engine (no page needed: tested in test/run.js) -------------------------

  // An id that Hypha can write as #id: no spaces, brackets, commas or colons.
  function writable(id) {
    return id !== "" && !/[\s(),:]/.test(id);
  }

  // Returns { ready, unset, missing, rules, read: [[ruleId, round]], rounds,
  // stopped, errors: [[ruleId, message]], problem, why }, as Mycelium's
  // scope::Collected; `unset` names the configuration keys without an id.
  // With opts.why, `why` holds, for each rule in scope, the step that says
  // why it is (Hypha's explanation of "R in_scope_of element", with
  // `source` the position of a rule in c.rules); otherwise it is empty.
  // With opts.goal, Hypha evaluates goal-directed (SPEC-hypha.md 10.2): it
  // derives only what the questions about this element need.
  function collect(c, element, opts) {
    const cfg = c.scopeNodes || {};
    const F = { in_scope_of: cfg.inScopeOf || "", read_for: cfg.readFor || "", general_rules: cfg.generalRules || "" };
    const out = { ready: false, unset: [], missing: [], rules: [], read: [], rounds: 0, stopped: false, errors: [], problem: "", why: [] };
    for (const k of M.SCOPE_KEYS) {
      const id = cfg[k] || "";
      if (id === "") out.unset.push(k);
      else if (!c.nodes.some((n) => n.id === id)) out.missing.push(id);
    }
    if (out.unset.length || out.missing.length) return out;
    out.ready = true;
    if (!writable(element)) {
      out.problem = "the id " + element + " cannot be written in Hypha (#id), so its scope cannot be asked for";
      return out;
    }

    const index = new Map(); // rule id -> position in the rules
    c.rules.forEach((r, i) => index.set(r.id, i));

    // 1. The general rules: those linked to the general-rules node.
    const general = new Set();
    for (const l of c.links) {
      if (l.element1 === F.general_rules) general.add(l.element2);
      if (l.element2 === F.general_rules) general.add(l.element1);
    }
    const reading = []; // positions in the rules, in reading order
    const read = new Set();
    c.rules.forEach((r, i) => {
      if (general.has(r.id)) {
        reading.push(i);
        read.add(r.id);
        out.read.push([r.id, 0]);
      }
    });

    const goal = !!(opts && opts.goal);
    const ask = (relation) =>
      Lab.hypha.evaluate(c, reading.map((i) => ({ i: i, text: c.rules[i].text })), "R #" + relation + " #" + element,
        undefined, { goal: goal, checks: false });
    const ids = (res) => (res.query && res.query.rows ? res.query.rows.map((row) => row[0]) : []);

    // 2. and 3. Read what is to be read for the element, round by round.
    for (let round = 1; ; round++) {
      const fresh = [];
      for (const id of ids(ask(F.read_for))) {
        if (typeof id !== "string" || !index.has(id) || read.has(id)) continue; // not a rule, or read already
        read.add(id);
        fresh.push(index.get(id));
      }
      if (!fresh.length) break;
      if (round > MAX_ROUNDS) {
        out.stopped = true;
        break;
      }
      out.rounds = round;
      for (const i of fresh) {
        reading.push(i);
        out.read.push([c.rules[i].id, round]);
      }
    }

    // 4. The rules in the scope of the element.
    const res = ask(F.in_scope_of);
    const inScope = new Set(ids(res).filter((id) => index.has(id)));
    for (const r of c.rules) if (inScope.has(r.id)) out.rules.push(r.id);
    for (const i of reading) {
      const card = res.cards.get(i);
      if (card) for (const e of card.errors) out.errors.push([c.rules[i].id, e]);
    }

    // Why each rule is in scope: the same rules, asked to explain.
    if (opts && opts.why && out.rules.length) {
      const sources = reading.map((i) => ({ i: i, text: c.rules[i].text }));
      const ex = Lab.hypha.evaluate(c, sources, null, undefined, {
        explain: out.rules.map((r) => [F.in_scope_of, r, element]),
        goal: goal,
        checks: false,
      });
      out.why = out.rules.map((r, k) => [r, ex.why[k]]);
    }
    return out;
  }

  // Every derived fact (not written down) with the element at either end,
  // from the derivations of every rule, as the query tab sees them.
  // Returns { facts: [{ s, rel, relId, o }], truncated }. opts.goal: as collect().
  function about(c, element, opts) {
    const res = Lab.hypha.evaluate(c, c.rules.map((r, i) => ({ i: i, text: r.text })), null, undefined,
      { about: element, goal: !!(opts && opts.goal), checks: false });
    return { facts: res.facts, truncated: res.factsTruncated };
  }

  // ---- the tab ----------------------------------------------------------------------

  function init(a) {
    app = a;
    box = document.getElementById("scope-result");
    box.addEventListener("click", function (e) {
      const idref = e.target.closest("a.idref");
      if (idref) {
        e.preventDefault();
        app.select(idref.dataset.id, true);
        return;
      }
      const card = e.target.closest("a.to-card");
      if (card) {
        e.preventDefault();
        Lab.rules.reveal(Number(card.dataset.i));
        return;
      }
      const one = e.target.closest("button.check-one");
      if (one) {
        checked = { id: one.dataset.id, result: Lab.run.checkOne(app.state.c, one.dataset.id) };
        render();
      }
    });
  }

  function visible() {
    return !document.getElementById("tab-scope").hidden;
  }

  function ref(idx, id, text) {
    return '<a href="#" class="idref" data-id="' + esc(id) + '">' + esc(short(text || M.label(idx, id), 60)) + "</a>";
  }

  // The badge of a rule card, as the rules tab shows it.
  function cardState(i) {
    const r = app.state.results && app.state.results.rules[i];
    if (!r) return { text: "not run yet", cls: "info" };
    if (r.elements === 0) return { text: "in no scope", cls: "off" };
    if (r.errors.length) return { text: "error in the rule", cls: "err" };
    const errors = r.reports.filter((x) => x.severity === "error").length;
    const warnings = r.reports.length - errors;
    if (errors) return { text: errors + (errors === 1 ? " error" : " errors"), cls: "bad" };
    if (warnings) return { text: warnings + (warnings === 1 ? " warning" : " warnings"), cls: "warn" };
    if (r.constraints) return { text: "ok", cls: "ok" };
    return { text: "derives only", cls: "info" };
  }

  // A rule, with its badge and what it reports about the selected element.
  function ruleLine(i, idx, selected, prefix) {
    const rule = app.state.c.rules[i];
    const st = cardState(i);
    let html =
      '<div class="scope-card">' + (prefix || "") + ref(idx, rule.id) +
      ' <a href="#" class="to-card" data-i="' + i + '" title="Show this rule in the rules tab">card</a>' +
      ' <span class="badge ' + st.cls + '">' + esc(st.text) + "</span></div>";
    const r = app.state.results && app.state.results.rules[i];
    if (r && selected !== null) {
      const about = r.reports.filter((x) => x.values.some((v) => v[1] === selected));
      for (const rep of about) html += Lab.rules.reportHtml(rep, idx);
    }
    return html;
  }

  // A step of an explanation, and the conditions below it.
  function stepHtml(st, idx) {
    if (!st) return '<li class="hint">does not hold</li>';
    if (st.kind === "test") return '<li><span class="why-test">' + esc(st.text) + "</span></li>";
    const rel = st.relId ? ref(idx, st.relId, st.rel) : esc(st.rel);
    let how;
    if (st.written) how = '<span class="why-how">written</span>';
    else if (st.source >= 0) {
      const rule = app.state.c.rules[st.source];
      how = '<span class="why-how">derived: <a href="#" class="to-card" data-i="' + st.source + '">' +
        esc(rule ? rule.name : "?") + "</a>, line " + st.line + "</span>";
    } else how = '<span class="why-how">derived: chain</span>';
    let html = "<li>" + ref(idx, st.s) + " " + rel + " " + ref(idx, st.o) + " " + how;
    if (st.cut) html += ' <span class="hint">(explanation stops here)</span>';
    if (st.children && st.children.length) html += '<ul class="why">' + st.children.map((x) => stepHtml(x, idx)).join("") + "</ul>";
    return html + "</li>";
  }

  // The candidate's scope node ids, read-only.
  function configured(idx) {
    const cfg = app.state.c.scopeNodes || {};
    return '<h3 class="sel-h">scope nodes <span class="n">from the candidate file</span></h3>' +
      M.SCOPE_KEYS.map((k) => '<div class="scope-card"><span class="round">' + esc(k) + "</span> " +
        (cfg[k] ? ref(idx, cfg[k]) : '<span class="hint">not set</span>') + "</div>").join("");
  }

  function render() {
    if (!app || !visible()) return;
    const c = app.state.c;
    const id = app.state.selected;
    if (id === null) {
      box.innerHTML = '<p class="hint">Select a node, a link or a rule to see which rules are in its scope.</p>';
      return;
    }
    const idx = M.index(c);
    const position = new Map();
    c.rules.forEach((r, i) => position.set(r.id, i));
    const out = collect(c, id, { why: true, goal: true });
    let html = '<div class="sel-title">Rules in the scope of ' + ref(idx, id) + "</div>";

    if (!out.ready) {
      html +=
        '<p class="hint">The scope engine works with three scope nodes, whose ids the candidate file names in ' +
        "<code>scopeNodes</code> (edit the file: save it, change the ids, open it again). " +
        (out.unset.length ? "Not set: " + out.unset.map((k) => "<code>" + esc(k) + "</code>").join(", ") + ". " : "") +
        (out.missing.length ? "No node has the id " + out.missing.map((m) => "<code>" + esc(m) + "</code>").join(", ") + "." : "") +
        "</p>" + configured(idx);
      box.innerHTML = html;
      return;
    }
    if (out.problem) {
      box.innerHTML = html + '<div class="error">' + esc(out.problem) + "</div>";
      return;
    }

    // Check this element: the rules on the list, goal-directed, Self = the element.
    if (checked && checked.id !== id) checked = null;
    html += '<div class="scope-card"><button class="check-one" data-id="' + esc(id) + '">Check this element</button>' +
      '<span class="hint">runs the rules below (and the general rules) with Self = this element</span></div>';
    if (checked) {
      const res = checked.result;
      const reports = res.rules.reduce((n, r) => n + r.reports.length, 0);
      html += '<div class="check-one-result"><div class="hint">' + reports + (reports === 1 ? " report" : " reports") +
        " from " + res.rules.length + " rules</div>";
      for (const r of res.rules) {
        if (!r.reports.length && !r.errors.length && !r.skipped) continue;
        html += '<div class="scope-card">' + ref(idx, r.rule) + (r.general ? ' <span class="round">general</span>' : "") + "</div>";
        for (const e of r.errors) html += '<div class="error">' + esc(e) + "</div>";
        for (const rep of r.reports) html += Lab.rules.reportHtml(rep, idx);
        if (r.skipped) {
          html += '<div class="hint">' + r.skipped + (r.skipped === 1 ? " constraint" : " constraints") +
            " without Self: runs only in check all</div>";
        }
      }
      html += "</div>";
    }

    if (!out.rules.length) html += '<p class="hint">No rule is in its scope.</p>';
    const why = new Map(out.why);
    for (const r of out.rules) {
      html += ruleLine(position.get(r), idx, id);
      html += '<details class="why"><summary>why in scope</summary><ul class="why">' + stepHtml(why.get(r), idx) + "</ul></details>";
    }

    const ab = about(c, id, { goal: true });
    html += '<h3 class="sel-h">derived facts about it <span class="n">' + ab.facts.length +
      (ab.truncated ? ", more not shown" : "") + "</span></h3>";
    if (!ab.facts.length) html += '<p class="hint">No derived fact has it at either end.</p>';
    for (const f of ab.facts) {
      html += '<div class="scope-card">' + ref(idx, f.s) + " " + (f.relId ? ref(idx, f.relId, f.rel) : esc(f.rel)) + " " + ref(idx, f.o) + "</div>";
    }

    html +=
      '<h3 class="sel-h">read while collecting <span class="n">' + out.read.length + ", " + out.rounds +
      (out.rounds === 1 ? " round" : " rounds") + "</span></h3>";
    if (!out.read.length) {
      html += '<p class="hint">No rule was read: no rule is linked to <code>general_rules</code>.</p>';
    }
    for (const [r, round] of out.read) {
      const label = round === 0 ? "general" : "round " + round;
      html += ruleLine(position.get(r), idx, null, '<span class="round">' + label + "</span> ");
    }
    if (out.stopped) html += '<div class="error">Still reading new rules after 50 rounds; stopped there.</div>';
    for (const [r, e] of out.errors) {
      html += '<div class="error">' + esc(M.label(idx, r)) + ": " + esc(e) + "</div>";
    }
    box.innerHTML = html + configured(idx);
  }

  // The ids of the general rules: the rules linked to the general-rules node
  // (in either direction, with any descriptor), as collect() reads them.
  function generalRules(c) {
    const g = (c.scopeNodes || {}).generalRules || "";
    const out = new Set();
    if (!g) return out;
    const rules = new Set(c.rules.map((r) => r.id));
    for (const l of c.links) {
      if (l.element1 === g && rules.has(l.element2)) out.add(l.element2);
      if (l.element2 === g && rules.has(l.element1)) out.add(l.element1);
    }
    return out;
  }

  Lab.scope = { init, render, collect, about, generalRules, MAX_ROUNDS };
})((globalThis.Lab = globalThis.Lab || {}));
