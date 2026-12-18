// The application: the state everything shares, and what happens on a change.
//
// There are two kinds of change:
//
//   data  (nodes, links)   goes through mutate(), which makes undo possible,
//                          then draws tables and graph again and runs the rules;
//   rules                  are changed in place by rules.js, which then asks
//                          for the rules to be run again.
(function (Lab) {
  "use strict";

  const M = Lab.model;
  const SESSION = "metaschema-lab.session";

  const state = {
    c: M.empty(), // the candidate
    selected: null, // the selected id, or null
    results: null, // what the last run of the rules returned
    query: "X instance_of C", // the query, in Hypha; not part of the candidate
    handle: null, // the file the candidate was opened from, if the browser gave one
    fileName: "",
    dirty: false, // changed since it was last saved to a file
    undo: [],
    redo: [],
    revealAfterRender: null,
  };

  let renderTimer = 0;
  let statusTimer = 0;

  // ---- data changes and undo ---------------------------------------------------------

  function snapshot() {
    return JSON.stringify({ nodes: state.c.nodes, links: state.c.links, layout: state.c.layout });
  }

  function applySnapshot(text) {
    const s = JSON.parse(text);
    state.c.nodes = s.nodes;
    state.c.links = s.links;
    state.c.layout = s.layout;
  }

  // Change nodes or links. fn gets the candidate; if it throws, nothing changes
  // and the message is shown.
  function mutate(fn) {
    const before = snapshot();
    try {
      fn(state.c);
    } catch (e) {
      applySnapshot(before);
      status(e.message, true);
      scheduleRender();
      return false;
    }
    state.undo.push(before);
    if (state.undo.length > 200) state.undo.shift();
    state.redo.length = 0;
    state.dirty = true;
    status("");
    scheduleRender();
    return true;
  }

  function undo() {
    if (!state.undo.length) return;
    state.redo.push(snapshot());
    applySnapshot(state.undo.pop());
    state.dirty = true;
    scheduleRender();
  }

  function redo() {
    if (!state.redo.length) return;
    state.undo.push(snapshot());
    applySnapshot(state.redo.pop());
    state.dirty = true;
    scheduleRender();
  }

  // Drawing waits for a moment, so that the browser can first move the cursor
  // to the field the person tabbed or clicked into.
  function scheduleRender() {
    if (!renderTimer) renderTimer = setTimeout(renderData, 0);
  }

  function renderData() {
    clearTimeout(renderTimer);
    renderTimer = 0;
    Lab.tables.render();
    if (state.revealAfterRender !== null) {
      Lab.tables.reveal(state.revealAfterRender);
      state.revealAfterRender = null;
    }
    Lab.graph.sync();
    Lab.selection.render();
    Lab.rules.refreshTexts();
    evaluate();
    persistSoon();
  }

  function select(id, reveal) {
    state.selected = id;
    Lab.tables.highlight();
    if (reveal) Lab.tables.reveal(id);
    Lab.graph.highlight();
    Lab.rules.highlight();
    Lab.selection.render();
    Lab.scope.render();
  }

  // ---- rules ---------------------------------------------------------------------------

  function evaluate() {
    state.results = Lab.run.evaluate(state.c, state.query);
    Lab.rules.showResults();
    Lab.selection.render();
    Lab.scope.render();
    header();
  }

  const evaluateSoon = Lab.util.debounce(evaluate, 200);

  // The text of a rule or of the query changed.
  function rulesEdited() {
    state.dirty = true;
    evaluateSoon();
    persistSoon();
  }

  // A rule was added, removed or copied. Rules are elements, so the tables
  // (labels), the graph (rules that links name) and the selection change too.
  function rulesRestructured() {
    state.dirty = true;
    renderData();
  }

  // A rule's name changed: it is the rule's label in the tables, the graph
  // and the messages of rules.
  const relabelSoon = Lab.util.debounce(function () {
    Lab.tables.render();
    Lab.graph.sync();
    Lab.selection.render();
    evaluate();
  }, 300);
  function ruleRenamed() {
    textEdited();
    relabelSoon();
  }

  // A text changed that the rules do not depend on (a name, the notes).
  function textEdited() {
    state.dirty = true;
    persistSoon();
    header();
  }

  // ---- header ----------------------------------------------------------------------------

  function header() {
    const c = state.c;
    let text = c.nodes.length + " nodes · " + c.links.length + " links";
    const res = state.results;
    if (res) {
      let count = 0, violated = 0, errors = 0;
      for (const r of res.rules) {
        if (!r || r.elements === 0) continue;
        count++;
        if (r.errors.length) errors++;
        else if (r.reports.length) violated++;
      }
      text += res.scopeReady
        ? " · " + res.elements + " elements checked, " + count + (count === 1 ? " rule ran, " : " rules ran, ") + violated + " violated"
        : " · nothing checked: the scope nodes are missing";
      if (errors) text += ", " + errors + " with an error";
      const summary = document.getElementById("rules-summary");
      summary.textContent = res.scopeReady
        ? count + (count === 1 ? " rule ran" : " rules ran") + " · " + violated + " violated" + (errors ? " · " + errors + " error" : "")
        : "nothing checked: the scope node ids are not set in the candidate file, or name no node (see the scope tab)";
      summary.className = errors ? "err" : violated ? "bad" : "ok";
    }
    document.getElementById("counts").textContent = text;
    document.getElementById("file-name").textContent =
      (state.fileName || "not saved to a file") + (state.dirty ? " •" : "");
    document.getElementById("btn-undo").disabled = !state.undo.length;
    document.getElementById("btn-redo").disabled = !state.redo.length;
  }

  function status(message, isError) {
    const el = document.getElementById("status");
    el.textContent = message;
    el.className = isError ? "err" : "";
    clearTimeout(statusTimer);
    if (message && !isError) statusTimer = setTimeout(() => (el.textContent = ""), 5000);
  }

  // ---- loading and saving ------------------------------------------------------------------

  // Keep the session in the browser, so that a reload loses nothing.
  function persist() {
    try {
      localStorage.setItem(
        SESSION,
        JSON.stringify({
          text: M.serialize(state.c),
          query: state.query,
          fileName: state.fileName,
          dirty: state.dirty,
        })
      );
    } catch (e) {
      /* no storage available: the session is simply not kept */
    }
  }

  const persistSoon = Lab.util.debounce(persist, 400);

  function load(c, handle, fileName, dirty) {
    state.c = c;
    state.selected = null;
    state.undo = [];
    state.redo = [];
    state.handle = handle || null;
    state.fileName = fileName || "";
    state.dirty = !!dirty;
    document.getElementById("cand-name").value = c.name;
    Lab.rules.render();
    Lab.graph.reset();
    renderData();
  }

  function mayDiscard() {
    return !state.dirty || window.confirm("Discard the changes that are not saved to a file?");
  }

  // What reading a file changed, for the status line ("" if nothing).
  function changesOnOpening(c) {
    let text = "";
    if (c.fixedIds > 0) text += " " + c.fixedIds + " nodes, links and rules got fixed ids.";
    if (c.switchedOff > 0) {
      text += " " + c.switchedOff + (c.switchedOff === 1 ? " rule was" : " rules were") +
        " switched off; rules cannot be switched off any more, so " + (c.switchedOff === 1 ? "it runs" : "they run") + ".";
    }
    return text ? "." + text + " Save to keep this." : "";
  }

  async function open() {
    if (!mayDiscard()) return;
    try {
      const file = await Lab.files.open();
      if (!file) return;
      const c = M.parse(file.text);
      load(c, file.handle, file.name, c.fixedIds > 0 || c.switchedOff > 0);
      status("Opened " + file.name + changesOnOpening(c));
    } catch (e) {
      status(e.message, true);
    }
  }

  function suggestedName() {
    if (state.fileName) return state.fileName;
    const slug = state.c.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
    return (slug || "candidate") + ".json";
  }

  async function save(pickNew) {
    Lab.graph.writeLayout();
    try {
      const done = await Lab.files.save(M.serialize(state.c), state.handle, suggestedName(), pickNew);
      if (!done) return;
      state.handle = done.handle;
      state.fileName = done.name;
      state.dirty = false;
      status("Saved " + done.name);
      header();
      persist();
    } catch (e) {
      status("Could not save: " + e.message, true);
    }
  }

  // ---- start -----------------------------------------------------------------------------------

  function isTyping(target) {
    return target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA");
  }

  function wire() {
    document.getElementById("btn-undo").addEventListener("click", undo);
    document.getElementById("btn-redo").addEventListener("click", redo);
    document.getElementById("btn-open").addEventListener("click", open);
    document.getElementById("btn-save").addEventListener("click", () => save(false));
    document.getElementById("btn-save-as").addEventListener("click", () => save(true));
    document.getElementById("new-from").addEventListener("change", function (e) {
      const kind = e.target.value;
      e.target.value = "";
      if (!kind || !mayDiscard()) return;
      const c = kind === "example" ? Lab.starter.example() : kind === "blank" ? Lab.starter.blank() : M.empty();
      load(c, null, "", false);
    });
    document.getElementById("cand-name").addEventListener("input", function (e) {
      state.c.name = e.target.value;
      textEdited();
    });
    document.addEventListener("keydown", function (e) {
      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();
      if (mod && key === "s") {
        e.preventDefault();
        save(false);
      } else if (mod && key === "z" && !isTyping(e.target)) {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      }
    });
  }

  function start() {
    const app = (Lab.app = {
      state, mutate, select, persist, status,
      rulesEdited, rulesRestructured, ruleRenamed, textEdited,
    });
    Lab.tables.init(app);
    Lab.selection.init(app);
    Lab.scope.init(app);
    Lab.rules.init(app);
    Lab.graph.init(app);
    wire();

    let session = null;
    try {
      session = JSON.parse(localStorage.getItem(SESSION));
    } catch (e) {
      session = null;
    }
    if (session && session.text) {
      try {
        const q = session.query;
        if (typeof q === "string") state.query = q;
        else if (q && typeof q.rules === "string") state.query = q.rules;
        const c = M.parse(session.text);
        load(c, null, session.fileName, session.dirty || c.fixedIds > 0 || c.switchedOff > 0);
        if (c.fixedIds > 0 || c.switchedOff > 0) status("Restored" + changesOnOpening(c));
        return;
      } catch (e) {
        /* the stored session cannot be read: start with the example */
      }
    }
    load(Lab.starter.example(), null, "", false);
  }

  start();
})((globalThis.Lab = globalThis.Lab || {}));
