// The box under the drawing: what the selected id is (a node, a link or a
// rule), which links name it, and what the rules report about it.
(function (Lab) {
  "use strict";

  const M = Lab.model;
  const esc = Lab.util.esc;
  const short = Lab.util.short;
  const MAX = 40;
  const MAX_REPORTS = 30;
  let app, box;

  function init(a) {
    app = a;
    box = document.getElementById("selection");
    box.addEventListener("click", function (e) {
      const link = e.target.closest("a.idref");
      if (link) {
        e.preventDefault();
        app.select(link.dataset.id, true);
        return;
      }
      const card = e.target.closest("a.to-card");
      if (card) {
        e.preventDefault();
        Lab.rules.reveal(Number(card.dataset.i));
      }
    });
  }

  function ref(idx, id) {
    const cls = idx.has(id) ? "idref" : "idref missing";
    return (
      '<a href="#" class="' + cls + '" data-id="' + esc(id) + '" title="' + esc(id) + '">' +
      esc(short(M.label(idx, id), 60)) + "</a>"
    );
  }

  // Every report of a rule in which the id is one of the values.
  function reportsAbout(id) {
    const res = app.state.results;
    const out = [];
    if (!res) return out;
    res.rules.forEach(function (r, i) {
      if (!r) return;
      for (const rep of r.reports) {
        if (rep.values.some((v) => v[1] === id)) out.push({ rule: app.state.c.rules[i].name, report: rep });
      }
    });
    return out;
  }

  function render() {
    const c = app.state.c;
    const id = app.state.selected;
    if (id === null) {
      box.innerHTML = '<p class="hint">Select a node, a link or a rule to see where it is used and what the rules report about it.</p>';
      return;
    }
    const idx = M.index(c);
    const e = idx.get(id);
    let html = '<div class="sel-title"><code>' + esc(id) + "</code> ";
    if (!e) {
      html += '<span class="tag missing">no such id</span></div>';
    } else if (e.shape === "node") {
      html += '<span class="tag">node</span> ' + esc(e.row.string) + "</div>";
    } else if (e.shape === "rule") {
      const i = c.rules.indexOf(e.row);
      html += '<span class="tag">rule</span> <a href="#" class="to-card" data-i="' + i + '" title="Show its card in the rules tab">' +
        esc(e.row.name) + "</a></div>";
    } else {
      html +=
        '<span class="tag">link</span></div><div class="used"><span class="role">element 1</span> ' +
        ref(idx, e.row.element1) + '</div><div class="used"><span class="role">descriptor</span> ' +
        ref(idx, e.row.descriptor) + '</div><div class="used"><span class="role">element 2</span> ' +
        ref(idx, e.row.element2) + "</div>";
    }
    const used = M.usedBy(c, id);
    const names = { element1: "element 1 of", descriptor: "descriptor of", element2: "element 2 of" };
    let any = false;
    for (const f of M.REF_FIELDS) {
      const ids = used[f];
      if (!ids.length) continue;
      any = true;
      html +=
        '<div class="used"><span class="role">' + names[f] + " " + ids.length +
        (ids.length === 1 ? " link" : " links") + "</span> " +
        ids.slice(0, MAX).map((l) => ref(idx, l)).join(" ") +
        (ids.length > MAX ? " …" : "") + "</div>";
    }
    if (!any) html += '<p class="hint">No link names this id.</p>';

    const reports = reportsAbout(id);
    if (reports.length) {
      html += '<h3 class="sel-h">reports about this <span class="n">' + reports.length + "</span></h3>";
      for (const r of reports.slice(0, MAX_REPORTS)) {
        html += '<div class="from-rule">' + esc(r.rule) + "</div>" + Lab.rules.reportHtml(r.report, idx);
      }
      if (reports.length > MAX_REPORTS) html += '<p class="hint">… and ' + (reports.length - MAX_REPORTS) + " more.</p>";
    } else if (app.state.results) {
      html += '<p class="hint">The rules report nothing about it.</p>';
    }
    box.innerHTML = html;
  }

  Lab.selection = { init, render };
})((globalThis.Lab = globalThis.Lab || {}));
