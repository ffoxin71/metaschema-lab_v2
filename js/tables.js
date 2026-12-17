// The two tables, nodes and links, as editable grids.
//
// A field is written back when it is left (Tab, Enter, a click elsewhere).
// The table is then drawn again from the model, and the cursor is put back
// where it was.
//
// An id is never typed and never changes, as in Mycelium: the lab makes it
// (a UUIDv7). The id column shows its last 8 characters (its start is the
// time it was made, nearly the same for ids made together); the whole id is
// in the tooltip, and a click selects the row. A link field shows the id it
// holds the same way, with what it stands for beneath it.
(function (Lab) {
  "use strict";

  const M = Lab.model;
  const esc = Lab.util.esc;
  let app, nodesTable, linksTable, datalist;

  function init(a) {
    app = a;
    nodesTable = document.getElementById("nodes-table");
    linksTable = document.getElementById("links-table");
    datalist = document.getElementById("ids");
    for (const table of [nodesTable, linksTable]) {
      table.addEventListener("change", onChange);
      table.addEventListener("click", onClick);
      table.addEventListener("keydown", onKeydown);
      table.addEventListener("focusin", onFocus);
    }
    document.getElementById("filter-nodes").addEventListener("input", render);
    document.getElementById("filter-links").addEventListener("input", render);
  }

  // ---- drawing ---------------------------------------------------------------

  // An id as the tables show it: its last 8 characters, if it is long.
  const shown = (id) => M.shortId(id);

  // The id column of a row: not editable.
  function idCell(id) {
    return '<td class="c-id"><span class="id" title="' + esc(id) + '">' + esc(shown(id)) + "</span></td>";
  }

  // One field of a link: the id it holds, and beneath it what the id stands for.
  function refCell(idx, field, value) {
    const e = idx.get(value);
    let text = "";
    let cls = "lbl";
    if (value === "") {
      text = "empty";
      cls += " missing";
    } else if (!e) {
      text = "no such id";
      cls += " missing";
    } else {
      text = M.label(idx, value);
      if (text === value) text = "";
    }
    return (
      '<td class="ref"><input data-field="' + field + '" list="ids" spellcheck="false" value="' +
      esc(e ? shown(value) : value) + '" title="' + esc(value) + '"><span class="' + cls + '" data-goto="' + esc(value) + '" title="' +
      esc(text) + '">' + esc(text) + "</span></td>"
    );
  }

  function has(text, needle) {
    return text.toLowerCase().indexOf(needle) !== -1;
  }

  function render() {
    const key = focusKey();
    const c = app.state.c;
    const idx = M.index(c);

    const fn = document.getElementById("filter-nodes").value.trim().toLowerCase();
    const nodes = fn ? c.nodes.filter((n) => has(n.id, fn) || has(n.string, fn)) : c.nodes;
    nodesTable.tBodies[0].innerHTML = nodes
      .map(
        (n) =>
          '<tr data-id="' + esc(n.id) + '">' +
          idCell(n.id) +
          '<td><input data-field="string" spellcheck="false" value="' + esc(n.string) + '"></td>' +
          '<td><button class="del" title="Delete this node">×</button></td></tr>'
      )
      .join("");

    const fl = document.getElementById("filter-links").value.trim().toLowerCase();
    const links = fl
      ? c.links.filter((l) =>
          [l.id, l.descriptor, l.element1, l.element2].some(
            (v) => has(v, fl) || has(M.label(idx, v), fl)
          )
        )
      : c.links;
    linksTable.tBodies[0].innerHTML = links
      .map(
        (l) =>
          '<tr data-id="' + esc(l.id) + '">' +
          idCell(l.id) +
          refCell(idx, "element1", l.element1) +
          refCell(idx, "descriptor", l.descriptor) +
          refCell(idx, "element2", l.element2) +
          '<td><button class="del" title="Delete this link">×</button></td></tr>'
      )
      .join("");

    // The list a link field offers while typing: every element, by the short
    // id the field shows, with what it stands for.
    let options = "";
    for (const [id] of idx) {
      options += '<option value="' + esc(shown(id)) + '" label="' + esc(M.label(idx, id)) + '"></option>';
    }
    datalist.innerHTML = options;

    document.getElementById("count-nodes").textContent =
      nodes.length === c.nodes.length ? c.nodes.length : nodes.length + " of " + c.nodes.length;
    document.getElementById("count-links").textContent =
      links.length === c.links.length ? c.links.length : links.length + " of " + c.links.length;

    highlight();
    restoreFocus(key);
  }

  // Mark the selected row, and the links that name the selected id.
  function highlight() {
    const sel = app.state.selected;
    const idx = M.index(app.state.c);
    for (const table of [nodesTable, linksTable]) {
      for (const tr of table.tBodies[0].rows) {
        const id = tr.dataset.id;
        const e = idx.get(id);
        const uses =
          sel !== null && e && e.shape === "link" &&
          M.REF_FIELDS.some((f) => e.row[f] === sel);
        tr.classList.toggle("sel", id === sel);
        tr.classList.toggle("uses-sel", !!uses && id !== sel);
      }
    }
  }

  function rowOf(id) {
    for (const table of [nodesTable, linksTable]) {
      for (const tr of table.tBodies[0].rows) if (tr.dataset.id === id) return tr;
    }
    return null;
  }

  function reveal(id) {
    const tr = rowOf(id);
    if (tr) tr.scrollIntoView({ block: "nearest" });
  }

  // ---- keeping the cursor across a redraw ---------------------------------------

  function focusKey() {
    const el = document.activeElement;
    if (!el || !el.closest) return null;
    const tr = el.closest("tbody tr");
    if (!tr || !tr.closest("table.grid")) return null;
    return { id: tr.dataset.id, field: el.dataset.field || "", isButton: el.tagName === "BUTTON" };
  }

  function restoreFocus(key) {
    if (!key) return;
    const tr = rowOf(key.id);
    if (!tr) return;
    const el = key.isButton
      ? tr.querySelector("button")
      : tr.querySelector('input[data-field="' + key.field + '"]');
    if (el) {
      el.focus();
      if (el.select && !key.isButton) el.select();
    }
  }

  // ---- editing -----------------------------------------------------------------

  function onChange(e) {
    const input = e.target;
    const tr = input.closest("tbody tr");
    if (!tr || !input.dataset.field) return;
    const id = tr.dataset.id;
    const field = input.dataset.field;
    const value = input.value;
    app.mutate(function (c) {
      if (field === "string") {
        M.setField(c, id, field, value);
      } else {
        M.setField(c, id, field, M.resolveRef(c, value.trim()));
      }
    });
  }

  function onClick(e) {
    const t = e.target;
    if (t.classList.contains("del")) {
      const id = t.closest("tr").dataset.id;
      app.mutate((c) => M.remove(c, id));
    } else if (t.classList.contains("add")) {
      addFromFoot(t.closest("table"), true);
    } else if (t.dataset.goto !== undefined && t.classList.contains("lbl")) {
      app.select(t.dataset.goto, true);
    } else if (t.classList.contains("id") && t.closest("tbody tr")) {
      app.select(t.closest("tr").dataset.id, true);
    }
  }

  function onKeydown(e) {
    if (e.key !== "Enter") return;
    if (e.target.closest("tfoot")) {
      e.preventDefault();
      addFromFoot(e.target.closest("table"), false);
    }
  }

  function onFocus(e) {
    const tr = e.target.closest("tbody tr");
    if (tr && tr.dataset.id !== app.state.selected) app.select(tr.dataset.id, false);
  }

  // Add a row from the fields in the foot of a table. Enter adds only when
  // something was typed; the + button adds in any case. The new row gets a
  // new fixed id.
  function addFromFoot(table, always) {
    const get = (name) => table.querySelector('tfoot [data-new="' + name + '"]');
    const fields = table === nodesTable ? ["string"] : M.REF_FIELDS;
    const values = fields.map((f) => get(f).value);
    if (!always && values.every((v) => v.trim() === "")) return;
    const ok = app.mutate(function (c) {
      const newId =
        table === nodesTable
          ? M.addNode(c, values[0])
          : M.addLink(
              c,
              M.resolveRef(c, values[0].trim()),
              M.resolveRef(c, values[1].trim()),
              M.resolveRef(c, values[2].trim())
            );
      app.state.selected = newId;
      app.state.revealAfterRender = newId;
    });
    if (!ok) return;
    for (const f of fields) get(f).value = "";
    get(fields[0]).focus();
  }

  Lab.tables = { init, render, highlight, reveal };
})((globalThis.Lab = globalThis.Lab || {}));
