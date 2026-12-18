// The right column: rules, the query, the language reference and the notes.
// Every rule is written in Hypha.
//
// Rules are elements, as in Mycelium: each has a fixed id (shown at the left
// of its card; a click selects the rule), and links can name it. Rules cannot
// be switched off. The rule checker (js/run.js) runs a rule for every element
// it is in the scope of; a card says for how many, or that the rule is in no
// scope and did not run.
//
// Typing into a rule never redraws the editor (the cursor would jump). Only
// the small result area under each rule is replaced when the rules have run.
//
// A rule is stored with ids and shown with names (SPEC-hypha.md 7.1): the
// editor shows each #id of a node as its string (Lab.hypha.toNames), and what
// is typed is stored with each node's name as its #id (Lab.hypha.toIds). After
// the nodes changed (a rename, say), the editors that are not being typed in
// show the rules again with the current names (refreshTexts). A name that
// several nodes have is asked about under the rule: which one is meant? A
// click on one stores its #id there (askHtml, onClick).
(function (Lab) {
  "use strict";

  const M = Lab.model;
  const esc = Lab.util.esc;
  const short = Lab.util.short;
  const MAX_ROWS = 200;
  const MAX_REPORTS_SHOWN = 100;
  const PLACEHOLDER = "derive …  if  …\nforbid …  \"message with {Variables}\"\nwarn   …  \"message\"";
  let app, listEl, scratchEl, scratchOut, notesEl;

  function init(a) {
    app = a;
    listEl = document.getElementById("rule-list");
    scratchEl = document.getElementById("scratch-sql");
    scratchOut = document.getElementById("scratch-result");
    notesEl = document.getElementById("notes");

    scratchEl.addEventListener("input", function () {
      app.state.query = scratchEl.value;
      autosize(scratchEl, 4);
      app.rulesEdited();
    });
    notesEl.addEventListener("input", function () {
      app.state.c.notes = notesEl.value;
      app.textEdited();
    });
    scratchEl.addEventListener("keydown", tabKey);

    listEl.addEventListener("input", onInput);
    listEl.addEventListener("click", onClick);
    listEl.addEventListener("keydown", function (e) {
      if (e.target.tagName === "TEXTAREA") tabKey(e);
    });

    document.getElementById("add-rule").addEventListener("click", function () {
      const c = app.state.c;
      c.rules.push({ id: M.newId(c), name: "new rule", text: "" });
      render();
      app.rulesRestructured();
      const name = listEl.lastElementChild.querySelector(".name");
      name.focus();
      name.select();
    });
    document.getElementById("collapse-all").addEventListener("click", () => setAllOpen(false));
    document.getElementById("expand-all").addEventListener("click", () => setAllOpen(true));

    // A click on an id anywhere in the column selects that node, link or rule.
    const column = document.getElementById("col-rules");
    column.addEventListener("click", function (e) {
      const link = e.target.closest("a.idref");
      if (link) {
        e.preventDefault();
        app.select(link.dataset.id, true);
        return;
      }
      const rel = e.target.closest("a.show-rel");
      if (rel) {
        e.preventDefault();
        showRelation(rel.dataset.ref);
      }
    });

    for (const button of column.querySelectorAll(".tabs button")) {
      button.addEventListener("click", () => openTab(button.dataset.tab));
    }
  }

  function openTab(name) {
    const column = document.getElementById("col-rules");
    for (const b of column.querySelectorAll(".tabs button")) b.classList.toggle("active", b.dataset.tab === name);
    for (const pane of column.querySelectorAll(".tab-pane")) pane.hidden = pane.id !== "tab-" + name;
    if (name === "scope") Lab.scope.render();
  }

  // Open the rules tab with one rule card unfolded and in view.
  function reveal(i) {
    openTab("rules");
    const card = listEl.children[i];
    if (!card) return;
    app.state.c.rules[i]._open = true;
    card.classList.add("open");
    card.querySelector(".toggle").textContent = "▾";
    card.scrollIntoView({ block: "start" });
    card.classList.add("flash");
    setTimeout(() => card.classList.remove("flash"), 1200);
  }

  // Show the facts of a derived relation in the query tab.
  function showRelation(ref) {
    app.state.query = "A " + ref + " B";
    showQuery();
    openTab("query");
    app.rulesRestructured();
  }

  // ---- drawing ---------------------------------------------------------------

  function autosize(textarea, min) {
    textarea.rows = Math.max(min, textarea.value.split("\n").length + 1);
  }

  // The Tab key writes two spaces instead of leaving the field.
  function tabKey(e) {
    if (e.key !== "Tab" || e.shiftKey || e.ctrlKey || e.metaKey || e.altKey) return;
    e.preventDefault();
    const t = e.target;
    t.setRangeText("  ", t.selectionStart, t.selectionEnd, "end");
    t.dispatchEvent(new Event("input", { bubbles: true }));
  }

  function card(rule, i) {
    const open = rule._open !== false;
    return (
      '<div class="rule' + (open ? " open" : "") + (rule.id === app.state.selected ? " sel" : "") + '" data-i="' + i + '">' +
      '<div class="rule-head">' +
      '<button class="toggle" title="Show or hide the rule">' + (open ? "▾" : "▸") + "</button>" +
      '<a href="#" class="rid idref" data-id="' + esc(rule.id) + '" title="' + esc(rule.id) + ' (rule): select it">' +
      esc(M.shortId(rule.id)) + "</a>" +
      '<input class="name" spellcheck="false" placeholder="rule name" value="' + esc(rule.name) + '">' +
      '<span class="badge"></span><span class="elements"></span>' +
      "</div>" +
      '<div class="rule-body">' +
      '<textarea class="text" spellcheck="false" wrap="off" placeholder="' + esc(PLACEHOLDER) + '">\n' +
      esc(shown(rule.text)) + "</textarea>" +
      '<div class="ask">' + askHtml(rule) + "</div>" +
      '<div class="result"></div>' +
      '<div class="rule-actions"><button class="dup">Duplicate</button>' +
      '<button class="del">Delete</button></div>' +
      "</div></div>"
    );
  }

  function shown(text) {
    return Lab.hypha.toNames(text, app.state.c.nodes);
  }

  // For each name in the rule that several nodes have: which one is meant?
  // Each node is offered with its short id and its first links.
  function askHtml(rule) {
    const c = app.state.c;
    const names = Lab.hypha.toIds(rule.text, c.nodes).ambiguous;
    if (!names.length) return "";
    const idx = M.index(c);
    return names.map(function (name) {
      const options = c.nodes.filter((n) => n.string === name).map(function (n) {
        const links = c.links.filter((l) => l.element1 === n.id).slice(0, 2)
          .map((l) => M.label(idx, l.descriptor) + " " + M.label(idx, l.element2));
        return '<button class="pick" data-name="' + esc(name) + '" data-id="' + esc(n.id) + '" title="' + esc(n.id) + '">' +
          esc(M.shortId(n.id)) + (links.length ? " · " + esc(short(links.join(", "), 60)) : "") + "</button>";
      });
      return '<p class="ask-line">Several nodes are called <code>' + esc(name) + "</code>: which one is meant? " +
        options.join(" ") + "</p>";
    }).join("");
  }

  function showAsk(el, rule) {
    const ask = el.querySelector(".ask");
    if (ask) ask.innerHTML = askHtml(rule);
  }

  // Show every rule with the current names of its nodes, except the one being
  // typed in. Called after the nodes or links changed.
  function refreshTexts() {
    const c = app.state.c;
    for (const t of listEl.querySelectorAll("textarea.text")) {
      if (t === document.activeElement) continue;
      const rule = c.rules[Number(t.closest(".rule").dataset.i)];
      if (!rule) continue;
      const v = shown(rule.text);
      if (t.value !== v) {
        t.value = v;
        autosize(t, 3);
      }
      showAsk(t.closest(".rule"), rule);
    }
  }

  function showQuery() {
    scratchEl.value = app.state.query;
    autosize(scratchEl, 4);
  }

  // Draw the whole column from the candidate. Called after loading and after
  // a rule was added, removed or copied, never while someone is typing.
  function render() {
    const c = app.state.c;
    showQuery();
    notesEl.value = c.notes;
    listEl.innerHTML = c.rules.map(card).join("");
    for (const t of listEl.querySelectorAll("textarea")) autosize(t, 3);
    showResults();
  }

  // Mark the card of the selected rule.
  function highlight() {
    const sel = app.state.selected;
    const rules = app.state.c.rules;
    for (const el of listEl.children) {
      const rule = rules[Number(el.dataset.i)];
      el.classList.toggle("sel", !!rule && rule.id === sel);
    }
  }

  function setAllOpen(open) {
    for (const rule of app.state.c.rules) rule._open = open;
    for (const el of listEl.children) {
      el.classList.toggle("open", open);
      el.querySelector(".toggle").textContent = open ? "▾" : "▸";
    }
  }

  function idCell(value, idx) {
    if (typeof value === "string" && idx.has(value)) {
      const text = M.label(idx, value);
      return (
        '<a href="#" class="idref" data-id="' + esc(value) + '" title="' + esc(value) + '">' + esc(M.shortId(value)) + "</a>" +
        (text !== value ? ' <span class="lbl">' + esc(short(text, 40)) + "</span>" : "")
      );
    }
    return esc(short(value, 120));
  }

  // A result as a table. A cell that holds an existing id can be clicked.
  function resultTable(result, idx) {
    if (!result.columns.length) return "";
    let html = '<div class="result-scroll"><table class="result-table"><thead><tr>';
    for (const col of result.columns) html += "<th>" + esc(col) + "</th>";
    html += "</tr></thead><tbody>";
    for (const row of result.rows.slice(0, MAX_ROWS)) {
      html += "<tr>";
      for (const value of row) {
        html += value === null || value === undefined ? '<td class="null">NULL</td>' : "<td>" + idCell(value, idx) + "</td>";
      }
      html += "</tr>";
    }
    html += "</tbody></table></div>";
    if (result.rows.length > MAX_ROWS) {
      html += '<p class="hint">Showing the first ' + MAX_ROWS + " of " + result.rows.length + " rows.</p>";
    }
    return html;
  }

  // One report of a rule: the message, then the values it is about.
  function reportHtml(r, idx) {
    let chips = "";
    for (const [name, value] of r.values) {
      if (typeof value === "string" && idx.has(value)) {
        chips += '<span class="chip">' + esc(name) + ' <a href="#" class="idref" data-id="' + esc(value) + '">' +
          esc(short(M.label(idx, value), 30)) + "</a></span>";
      }
    }
    return (
      '<div class="report ' + r.severity + '"><span class="sev">' + (r.severity === "error" ? "error" : "warning") +
      "</span> " + esc(r.message) + (chips ? '<div class="chips">' + chips + "</div>" : "") + "</div>"
    );
  }

  function setBadge(badge, text, kind) {
    badge.textContent = text;
    badge.className = "badge " + kind;
  }

  function plural(n, word) {
    return n + " " + word + (n === 1 ? "" : "s");
  }

  function showRule(r, badge, out, idx) {
    const errors = r.reports.filter((x) => x.severity === "error").length;
    const warnings = r.reports.length - errors;
    if (r.errors.length) setBadge(badge, "error", "err");
    else if (errors) setBadge(badge, plural(errors, "error") + (r.truncated ? "+" : ""), "bad");
    else if (warnings) setBadge(badge, plural(warnings, "warning") + (r.truncated ? "+" : ""), "warn");
    else if (r.constraints) setBadge(badge, "ok", "ok");
    else if (r.derives.length) setBadge(badge, "derives", "info");
    else setBadge(badge, "empty", "off");

    let html = "";
    for (const e of r.errors) html += '<div class="error">' + esc(e) + "</div>";
    if (r.derives.length) {
      html += '<div class="derives">derives ' + r.derives.map((d) =>
        '<a href="#" class="show-rel" data-ref="' + esc(d.ref) + '" title="Show its facts in the query tab">' +
        esc(d.name) + "</a> <span class=\"n\">" + d.count + "</span>").join(", ") + "</div>";
    }
    const shown = r.reports.slice(0, MAX_REPORTS_SHOWN);
    html += shown.map((x) => reportHtml(x, idx)).join("");
    if (r.reports.length > shown.length || r.truncated) {
      html += '<p class="hint">Showing ' + shown.length + " of " + r.reports.length + (r.truncated ? "+" : "") + " reports.</p>";
    }
    out.innerHTML = html;
  }

  // Show what the last run of the rules returned.
  function showResults() {
    const res = app.state.results;
    if (!res) return;
    const idx = M.index(app.state.c);

    const cards = listEl.children;
    for (let i = 0; i < cards.length; i++) {
      const r = res.rules[i];
      if (!r) continue;
      const badge = cards[i].querySelector(".badge");
      const out = cards[i].querySelector(".result");
      const elements = cards[i].querySelector(".elements");
      if (!res.scopeReady) {
        setBadge(badge, "not run", "off");
        elements.textContent = "";
        out.innerHTML = '<p class="hint">Nothing runs: the scope node ids are not set in the candidate file, or name no node (see the scope tab).</p>';
      } else if (r.elements === 0) {
        setBadge(badge, "in no scope", "off");
        elements.textContent = "";
        out.innerHTML = '<p class="hint">This rule is in the scope of no element, so it did not run. A rule runs where it is a general rule (linked to <code>general_rules</code>) or where the scope rules put it.</p>';
      } else {
        showRule(r, badge, out, idx);
        elements.textContent = plural(r.elements, "element");
        elements.title = "The rule ran for " + plural(r.elements, "element") + ", with Self = each of them";
      }
    }

    const s = res.scratch;
    if (!s) {
      scratchOut.innerHTML = "";
    } else if (s.error) {
      scratchOut.innerHTML = '<div class="error">' + esc(s.error) + "</div>";
    } else {
      scratchOut.innerHTML =
        '<p class="hint">' + plural(s.rows.length, "row") + (s.truncated ? "+" : "") + "</p>" + resultTable(s, idx);
    }
  }

  // ---- editing -----------------------------------------------------------------

  function ruleOf(target) {
    const el = target.closest(".rule");
    return el ? { el: el, i: Number(el.dataset.i), rule: app.state.c.rules[Number(el.dataset.i)] } : null;
  }

  function onInput(e) {
    const r = ruleOf(e.target);
    if (!r) return;
    if (e.target.classList.contains("text")) {
      r.rule.text = Lab.hypha.toIds(e.target.value, app.state.c.nodes).text;
      autosize(e.target, 3);
      showAsk(r.el, r.rule);
      app.rulesEdited();
    } else if (e.target.classList.contains("name")) {
      r.rule.name = e.target.value;
      app.ruleRenamed();
    }
  }

  function onClick(e) {
    const r = ruleOf(e.target);
    if (!r) return;
    const cls = e.target.classList;
    const rules = app.state.c.rules;
    if (cls.contains("pick")) {
      // the node meant by a name that several nodes have: store its #id
      const chosen = {};
      chosen[e.target.dataset.name] = e.target.dataset.id;
      r.rule.text = Lab.hypha.toIds(r.rule.text, app.state.c.nodes, chosen).text;
      const t = r.el.querySelector("textarea.text");
      t.value = shown(r.rule.text);
      showAsk(r.el, r.rule);
      app.rulesEdited();
    } else if (cls.contains("toggle")) {
      const open = !r.el.classList.contains("open");
      r.rule._open = open;
      r.el.classList.toggle("open", open);
      e.target.textContent = open ? "▾" : "▸";
    } else if (cls.contains("dup")) {
      rules.splice(r.i + 1, 0, { id: M.newId(app.state.c), name: r.rule.name + " (copy)", text: r.rule.text });
      render();
      app.rulesRestructured();
    } else if (cls.contains("del")) {
      if (!window.confirm('Delete the rule "' + r.rule.name + '"? Links that name it keep its id.')) return;
      rules.splice(r.i, 1);
      render();
      app.rulesRestructured();
    }
  }

  Lab.rules = { init, render, refreshTexts, showResults, highlight, reportHtml, reveal, openTab };
})((globalThis.Lab = globalThis.Lab || {}));
