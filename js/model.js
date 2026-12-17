// The model: one metaschema candidate, and the operations that change it.
//
// Nothing here knows what anything means. A node is (id, string), a link is
// (id, element1, descriptor, element2), and every field is plain text. The
// three fields of a link may hold any text at all, also an id that does not
// exist. Whether that is allowed is a question for the rules, not for the tool.
//
// The one thing the tool does insist on: an id is used only once, across
// nodes and links together. A link has no field that says whether an element
// is a node or a link, so the id alone has to be enough to find it.
(function (Lab) {
  "use strict";

  // Format 4: every node, link and rule has a fixed id, a UUIDv7 (js/ids.js);
  // a rule stores its id. Every rule runs: a rule's "on", written by the lab
  // until 1 December 2026, is read and dropped. Otherwise as format 3: a link is stored as
  // (id, element1, descriptor, element2).
  // Formats 1 to 3 had local ids (n1, l1, …) and rules without ids. They are
  // still read, and every id that is not yet a UUID is replaced by a new fixed
  // one (see fixIds); saving then writes format 4. Format 2 stored a link as
  // (id, descriptor, element1, element2), and so did format 1, which also had
  // SQL rules and SQL helpers; SQL is kept as comments.
  const FORMAT = 4;
  const REF_FIELDS = ["element1", "descriptor", "element2"];
  // The keys of the scope node ids in a candidate's configuration (as in
  // Mycelium's .mycelium/settings.json).
  const SCOPE_KEYS = ["inScopeOf", "readFor", "generalRules"];

  function empty() {
    return {
      format: FORMAT,
      name: "untitled",
      notes: "",
      nodes: [], // { id, string }
      links: [], // { id, element1, descriptor, element2 }
      rules: [], // { id, name, text }: text is in Hypha; every rule runs
      layout: {}, // id -> [x, y] or [x, y, 1] when pinned; only for the drawing
      // The candidate's configuration, as Mycelium's working folder has one:
      // the ids of the three scope nodes ("": not set). No id is written in
      // the lab's code; they are named here, in the file.
      scopeNodes: { inScopeOf: "", readFor: "", generalRules: "" },
    };
  }

  // A map from id to { shape: "node" | "link" | "rule", row }. Rules are
  // elements too, as in Mycelium: they share the id space with nodes and
  // links, and a link can name a rule by its id.
  function index(c) {
    const map = new Map();
    for (const n of c.nodes) map.set(n.id, { shape: "node", row: n });
    for (const l of c.links) map.set(l.id, { shape: "link", row: l });
    for (const r of c.rules) if (r.id) map.set(r.id, { shape: "rule", row: r });
    return map;
  }

  function exists(c, id) {
    return c.nodes.some((n) => n.id === id) || c.links.some((l) => l.id === id) || c.rules.some((r) => r.id === id);
  }

  // Every id in use: nodes, links and rules.
  function usedIds(c) {
    const used = new Set();
    for (const row of c.nodes.concat(c.links, c.rules)) if (row.id) used.add(row.id);
    return used;
  }

  // A new permanent id (a UUIDv7). `used` (optional) is the set of ids
  // already taken; the new id is added.
  function newId(c, string, used) {
    used = used || usedIds(c);
    let id = "";
    while (id === "" || used.has(id)) id = Lab.ids.uuidv7();
    used.add(id);
    return id;
  }

  // Replaces every id that is not yet a UUID (n1, l1, is_instance, …) by a new
  // fixed id, everywhere: the rows, the link fields that name it, the layout
  // and "#id" in the text of rules. A rule without an id gets one. Every
  // element has a fixed id, so this runs on every file that is read. Returns the
  // number of ids made. Link fields that name no row are left as they are.
  function fixIds(c) {
    const used = usedIds(c);
    const map = new Map();
    for (const n of c.nodes) if (!Lab.ids.isUuid(n.id)) map.set(n.id, newId(c, n.string, used));
    for (const l of c.links) if (!Lab.ids.isUuid(l.id)) map.set(l.id, newId(c, undefined, used));
    let made = map.size;
    for (const r of c.rules) {
      if (Lab.ids.isUuid(r.id)) continue;
      const id = newId(c, undefined, used);
      if (r.id) map.set(r.id, id);
      r.id = id;
      made++;
    }
    if (map.size === 0) return made;

    for (const n of c.nodes) if (map.has(n.id)) n.id = map.get(n.id);
    for (const l of c.links) {
      if (map.has(l.id)) l.id = map.get(l.id);
      for (const f of REF_FIELDS) if (map.has(l[f])) l[f] = map.get(l[f]);
    }
    const layout = {};
    for (const k of Object.keys(c.layout)) layout[map.has(k) ? map.get(k) : k] = c.layout[k];
    c.layout = layout;
    for (const k of SCOPE_KEYS) if (map.has(c.scopeNodes[k])) c.scopeNodes[k] = map.get(c.scopeNodes[k]);
    // "#id" as Hypha reads it (js/hypha.js, RE_ID).
    for (const r of c.rules) {
      r.text = r.text.replace(/#([^\s(),:]+)/g, (all, id) => (map.has(id) ? "#" + map.get(id) : all));
    }
    return made;
  }

  function checkNewId(c, id) {
    if (id === "") throw new Error("An id cannot be empty.");
    if (exists(c, id)) throw new Error('The id "' + id + '" is already in use.');
  }

  // A new node or link gets a new fixed id. `id` is for code that loads
  // data (tests, tools); the page never passes one: an id is never typed and
  // never changes, as in Mycelium.
  function addNode(c, string, id) {
    id = id || newId(c, string);
    checkNewId(c, id);
    c.nodes.push({ id: id, string: string });
    return id;
  }

  function addLink(c, element1, descriptor, element2, id) {
    id = id || newId(c);
    checkNewId(c, id);
    c.links.push({ id: id, element1: element1, descriptor: descriptor, element2: element2 });
    return id;
  }

  // Remove one row. Nothing else is touched: links that named the removed id
  // keep naming it, and a rule can report them.
  function remove(c, id) {
    c.nodes = c.nodes.filter((n) => n.id !== id);
    c.links = c.links.filter((l) => l.id !== id);
    delete c.layout[id];
  }

  function setField(c, id, field, value) {
    const row = c.nodes.find((n) => n.id === id) || c.links.find((l) => l.id === id);
    if (row && field !== "id" && field in row) row[field] = value;
  }

  // A readable name for an id, for display only.
  //   node: its string (its id, if the string is empty)
  //   link: element1 descriptor element2, in brackets when it is inside
  //   another label; two levels deep at most
  //   rule: its name
  //   a long id (a UUID) where it stands for itself: its last 8 characters,
  //   as in Mycelium
  function label(idx, id, depth) {
    depth = depth || 0;
    if (id === "") return "(empty)";
    const e = idx.get(id);
    if (!e) return "?" + shortId(id);
    if (e.shape === "node") return e.row.string === "" ? shortId(id) : e.row.string;
    if (e.shape === "rule") return e.row.name === "" ? shortId(id) : e.row.name;
    if (depth >= 2) return shortId(id);
    const l = e.row;
    const text =
      label(idx, l.element1, depth + 1) + " " + label(idx, l.descriptor, depth + 1) + " " +
      label(idx, l.element2, depth + 1);
    return depth > 0 ? "(" + text + ")" : text;
  }

  // An id of more than 12 characters by its last 8, as Mycelium shows it.
  function shortId(id) {
    return id.length > 12 ? "…" + id.slice(-8) : id;
  }

  // What a person typed into a link field: an id, the string of a node, the
  // name of a rule, or the end of an id as the tables show it ("…3d8c", at
  // least 4 characters). If it is no id but exactly one node has that string,
  // the node's id is meant; if no node has it but exactly one rule has that
  // name, the rule's id; else, if exactly one id ends with it, that id.
  // Anything else is kept as typed.
  function resolveRef(c, text) {
    if (text === "" || exists(c, text)) return text;
    const hits = c.nodes.filter((n) => n.string === text);
    if (hits.length === 1) return hits[0].id;
    if (hits.length > 1) return text;
    const rules = c.rules.filter((r) => r.name === text);
    if (rules.length === 1) return rules[0].id;
    if (rules.length > 1) return text;
    const end = text.replace(/^…/, "");
    if (end.length < 4) return text;
    const ends = Array.from(usedIds(c)).filter((id) => id.endsWith(end));
    return ends.length === 1 ? ends[0] : text;
  }

  // The links that name an id, by the field they name it in.
  function usedBy(c, id) {
    const out = { element1: [], descriptor: [], element2: [] };
    for (const l of c.links) {
      for (const f of REF_FIELDS) if (l[f] === id) out[f].push(l.id);
    }
    return out;
  }

  // ---- The file format -----------------------------------------------------
  // JSON, written so that a version control system shows small differences:
  // one node, one link, one line of SQL per line of the file.

  const q = JSON.stringify;

  function toLines(text) {
    return text === "" ? [] : text.split("\n");
  }

  function fromLines(v) {
    if (Array.isArray(v)) return v.map(String).join("\n");
    return v === undefined || v === null ? "" : String(v);
  }

  function list(items, indent) {
    if (!items.length) return "[]";
    const pad = " ".repeat(indent);
    return "[\n" + items.map((i) => pad + "  " + i).join(",\n") + "\n" + pad + "]";
  }

  function tuple(values) {
    return "[" + values.map(q).join(", ") + "]";
  }

  function serialize(c) {
    const rules = c.rules.map(
      (r) =>
        "{\n" +
        '      "id": ' + q(r.id) + ",\n" +
        '      "name": ' + q(r.name) + ",\n" +
        '      "text": ' + list(toLines(r.text).map(q), 6) + "\n" +
        "    }"
    );
    const keys = Object.keys(c.layout).sort();
    const layout = keys.length
      ? "{\n" + keys.map((k) => "    " + q(k) + ": " + q(c.layout[k])).join(",\n") + "\n  }"
      : "{}";
    return (
      "{\n" +
      '  "format": ' + FORMAT + ",\n" +
      '  "name": ' + q(c.name) + ",\n" +
      '  "notes": ' + list(toLines(c.notes).map(q), 2) + ",\n" +
      '  "scopeNodes": {\n' +
      SCOPE_KEYS.map((k) => "    " + q(k) + ": " + q((c.scopeNodes && c.scopeNodes[k]) || "")).join(",\n") +
      "\n  },\n" +
      '  "nodes": ' + list(c.nodes.map((n) => tuple([n.id, n.string])), 2) + ",\n" +
      '  "links": ' +
      list(c.links.map((l) => tuple([l.id, l.element1, l.descriptor, l.element2])), 2) + ",\n" +
      '  "rules": ' + list(rules, 2) + ",\n" +
      '  "layout": ' + layout + "\n" +
      "}\n"
    );
  }

  // Old SQL text as comments in Hypha.
  function oldSql(explanation, sql) {
    const lines = explanation.split("\n").concat([""]).concat(sql.split("\n"));
    return lines.map((l) => ("-- " + l).trimEnd()).join("\n");
  }

  function parse(text) {
    let raw;
    try {
      raw = JSON.parse(text);
    } catch (e) {
      throw new Error("This is not a JSON file: " + e.message);
    }
    if (!raw || typeof raw !== "object" || Array.isArray(raw) || !Array.isArray(raw.nodes)) {
      throw new Error("This is not a metaschema candidate file.");
    }
    if (raw.format !== FORMAT && raw.format !== 3 && raw.format !== 2 && raw.format !== 1) {
      throw new Error("Unknown file format " + q(raw.format) + "; this tool reads formats 1 to " + FORMAT + ".");
    }
    const c = empty();
    // Rules could be switched off until 1 December 2026. A rule that was off
    // runs now; c.switchedOff says how many there were, so the page can say so.
    c.switchedOff = 0;
    c.name = fromLines(raw.name) || "untitled";
    c.notes = fromLines(raw.notes);
    if (raw.scopeNodes && typeof raw.scopeNodes === "object") {
      for (const k of SCOPE_KEYS) {
        if (typeof raw.scopeNodes[k] === "string") c.scopeNodes[k] = raw.scopeNodes[k].trim();
      }
    }
    // "scope" (until 1 December 2026: the name of the derivation that said
    // which rules apply) is read and dropped: the scope engine now knows its
    // nodes by fixed ids, as in Mycelium.
    const seen = new Set();
    const take = function (row, length, what) {
      if (!Array.isArray(row) || row.length !== length) {
        throw new Error("A " + what + " must be a list of " + length + " texts: " + q(row));
      }
      const values = row.map(String);
      if (values[0] === "") throw new Error("A " + what + " has an empty id.");
      if (seen.has(values[0])) throw new Error('The id "' + values[0] + '" occurs more than once.');
      seen.add(values[0]);
      return values;
    };
    for (const row of raw.nodes) {
      const v = take(row, 2, "node");
      c.nodes.push({ id: v[0], string: v[1] });
    }
    for (const row of raw.links || []) {
      const v = take(row, 4, "link");
      if (raw.format >= 3) c.links.push({ id: v[0], element1: v[1], descriptor: v[2], element2: v[3] });
      else c.links.push({ id: v[0], element1: v[2], descriptor: v[1], element2: v[3] });
    }
    for (const r of raw.rules || []) {
      if (raw.format !== 1 || r.kind === "logic") {
        const text = raw.format !== 1 ? r.text : r.sql;
        const id = raw.format === FORMAT && typeof r.id === "string" ? r.id : "";
        if (id !== "" && seen.has(id)) throw new Error('The id "' + id + '" occurs more than once.');
        seen.add(id);
        if (r.on === false) c.switchedOff++;
        c.rules.push({ id: id, name: fromLines(r.name), text: fromLines(text) });
      } else {
        // A rule of format 1 written in SQL: kept as comments, which do nothing.
        c.rules.push({
          id: "",
          name: fromLines(r.name),
          text: oldSql("This rule was written in SQL. Rules are now written only in Hypha;\n" +
            "rewrite it.", fromLines(r.sql)),
        });
      }
    }
    if (raw.format === 1 && fromLines(raw.helpers).trim() !== "") {
      c.rules.push({
        id: "",
        name: "former SQL helpers",
        text: oldSql("SQL helpers of format 1, kept for reference. Rules are now written only in Hypha,\n" +
          "and derivations take the place of helper views.", fromLines(raw.helpers)),
      });
    }
    const layout = raw.layout && typeof raw.layout === "object" ? raw.layout : {};
    for (const id of Object.keys(layout)) {
      const p = layout[id];
      if (Array.isArray(p) && isFinite(p[0]) && isFinite(p[1])) {
        c.layout[id] = p[2] ? [Number(p[0]), Number(p[1]), 1] : [Number(p[0]), Number(p[1])];
      }
    }
    // Formats 1 to 3: local ids, replaced by fixed ones. c.fixedIds says how
    // many were made, so the page can say that the file should be saved.
    c.fixedIds = fixIds(c);
    return c;
  }

  Lab.model = {
    FORMAT, REF_FIELDS, SCOPE_KEYS,
    empty, index, exists, newId, fixIds,
    addNode, addLink, remove, setField,
    label, shortId, resolveRef, usedBy,
    serialize, parse,
  };
})((globalThis.Lab = globalThis.Lab || {}));
