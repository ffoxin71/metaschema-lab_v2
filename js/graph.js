// The drawing.
//
// A node is a box with its string. A link is a small dot with two lines:
//
//     element 1 ────●──▸── element 2
//
// labelled with what its descriptor stands for. Because a link has a dot of
// its own, another link can end at it, so links between links, and links that
// are descriptors, can be drawn like everything else.
//
// Rules are elements too: a rule that a link names (for example
// `file has_rule <rule>`) is drawn as a dashed tag with its name. A rule that
// no link names is not drawn; it is in the rules tab.
//
// Positions come from a simple simulation: everything pushes everything else
// away, and each link's dot is pulled towards its two elements. A box or dot
// that was dragged stays where it was put ("pinned"); a double click lets it
// go again.
(function (Lab) {
  "use strict";

  const M = Lab.model;
  const esc = Lab.util.esc;
  const short = Lab.util.short;
  const NS = "http://www.w3.org/2000/svg";

  const REPULSION = 900; // how strongly two things push each other away
  const REST = 55; // the length a line from a dot to an element wants to have
  const SPRING = 0.05; // how strongly it pulls towards that length
  const GRAVITY = 0.002; // a weak pull to the middle, so nothing drifts off
  const DAMPING = 0.8;
  const MAX_SPEED = 40;
  const COOLING = 0.99;

  let app, svg, viewport, gEdges, gBodies, hint, filterList;
  const bodies = new Map(); // id -> { id, shape, row, x, y, vx, vy, pinned, visible, dom }
  const view = { x: 0, y: 0, k: 1 };
  const opts = { descriptorLines: false, hidden: new Set() };
  let alpha = 0; // how "hot" the simulation is; 0 means at rest
  let frameId = 0;
  let drag = null;
  let pan = null;
  let fitNext = true;
  let lastClick = { id: null, time: 0 };

  function init(a) {
    app = a;
    svg = document.getElementById("graph");
    viewport = document.getElementById("viewport");
    gEdges = document.getElementById("g-edges");
    gBodies = document.getElementById("g-bodies");
    hint = document.getElementById("graph-hint");
    filterList = document.getElementById("g-filter-list");

    svg.addEventListener("pointerdown", onDown);
    svg.addEventListener("pointermove", onMove);
    svg.addEventListener("pointerup", onUp);
    svg.addEventListener("pointercancel", onUp);
    svg.addEventListener("wheel", onWheel, { passive: false });

    document.getElementById("g-desc").addEventListener("change", function (e) {
      opts.descriptorLines = e.target.checked;
      sync();
    });
    filterList.addEventListener("change", function (e) {
      const d = e.target.dataset.d;
      if (d === undefined) return;
      if (e.target.checked) opts.hidden.delete(d);
      else opts.hidden.add(d);
      sync();
    });
    document.getElementById("g-relayout").addEventListener("click", function () {
      for (const b of bodies.values()) b.pinned = false;
      fitNext = true;
      heat(1);
    });
    document.getElementById("g-fit").addEventListener("click", fit);
  }

  function el(name, attrs, parent) {
    const node = document.createElementNS(NS, name);
    for (const k in attrs) node.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(node);
    return node;
  }

  // Forget everything; the next sync starts from the candidate's saved layout.
  function reset() {
    bodies.clear();
    opts.hidden.clear();
    alpha = 0;
    fitNext = true;
  }

  // Bring the drawing in line with the candidate.
  function sync() {
    const c = app.state.c;
    const idx = M.index(c);
    // The ids that some link names: the rules among them are drawn.
    const named = new Set();
    for (const l of c.links) for (const f of M.REF_FIELDS) named.add(l[f]);
    const drawn = (id) => idx.has(id) && (idx.get(id).shape !== "rule" || named.has(id));

    for (const id of Array.from(bodies.keys())) if (!drawn(id)) bodies.delete(id);

    const fresh = [];
    for (const [id, e] of idx) {
      if (!drawn(id)) continue;
      let b = bodies.get(id);
      if (!b) {
        b = { id: id, x: 0, y: 0, vx: 0, vy: 0, pinned: false, visible: true, dom: null };
        const p = c.layout[id];
        if (p) {
          b.x = p[0];
          b.y = p[1];
          b.pinned = !!p[2];
        } else {
          fresh.push(b);
        }
        bodies.set(id, b);
      }
      b.shape = e.shape;
      b.row = e.row;
    }
    // New nodes go somewhere near the middle, new links between their elements.
    for (const b of fresh) if (b.shape === "node") place(b, null);
    for (const b of fresh) {
      if (b.shape === "link") place(b, [bodies.get(b.row.element1), bodies.get(b.row.element2)]);
    }
    // New rules next to the links that name them.
    for (const b of fresh) {
      if (b.shape !== "rule") continue;
      const near = [];
      for (const l of c.links) {
        if (M.REF_FIELDS.some((f) => l[f] === b.id)) near.push(bodies.get(l.id));
      }
      place(b, near);
    }

    buildFilter(idx);
    build(idx);
    hint.hidden = bodies.size > 0;
    if (fitNext && !fresh.length) {
      fitNext = false;
      fit();
    }
    if (fresh.length) heat(fresh.length > 3 ? 1 : 0.5);
    else draw();
  }

  function place(b, near) {
    const around = (near || []).filter((n) => n && n !== b);
    let x = 0;
    let y = 0;
    if (around.length) {
      for (const n of around) {
        x += n.x;
        y += n.y;
      }
      x /= around.length;
      y /= around.length;
    }
    const spread = around.length ? 30 : 160;
    b.x = x + (Math.random() - 0.5) * spread;
    b.y = y + (Math.random() - 0.5) * spread;
  }

  // The list "links shown": one checkbox per descriptor that is in use.
  function buildFilter(idx) {
    const counts = new Map();
    for (const l of app.state.c.links) counts.set(l.descriptor, (counts.get(l.descriptor) || 0) + 1);
    for (const d of Array.from(opts.hidden)) if (!counts.has(d)) opts.hidden.delete(d);
    if (!counts.size) {
      filterList.innerHTML = '<span class="hint">no links yet</span>';
      return;
    }
    filterList.innerHTML = Array.from(counts)
      .map(
        ([d, n]) =>
          '<label><input type="checkbox" data-d="' + esc(d) + '"' +
          (opts.hidden.has(d) ? "" : " checked") + "> " +
          esc(short(M.label(idx, d), 30)) + ' <span class="n">' + n + "</span></label>"
      )
      .join("");
  }

  // Create the SVG elements of every box, dot and line.
  function build(idx) {
    gEdges.textContent = "";
    gBodies.textContent = "";
    for (const b of bodies.values()) {
      b.dom = null;
      b.visible = !(b.shape === "link" && opts.hidden.has(b.row.descriptor));
      if (!b.visible) continue;
      const g = el("g", { "data-id": b.id }, gBodies);
      if (b.shape === "node") {
        const unnamed = b.row.string === "";
        const text = short(unnamed ? b.id : b.row.string, 26);
        const w = Math.max(30, text.length * 6.8 + 16);
        el("rect", { x: -w / 2, y: -12, width: w, height: 24, rx: 6 }, g);
        el("text", { "text-anchor": "middle", dy: "0.35em" }, g).textContent = text;
        el("title", {}, g).textContent = b.id + " (node): " + b.row.string;
        b.charge = 1.8;
        b.baseClass = "node" + (unnamed ? " unnamed" : "");
        b.dom = { g: g };
      } else if (b.shape === "rule") {
        const unnamed = b.row.name === "";
        const text = short(unnamed ? M.shortId(b.id) : b.row.name, 26);
        const w = Math.max(30, text.length * 6.8 + 22);
        // a tag: a box with a point on the left
        el("path", { d: "M " + (-w / 2) + " 0 L " + (-w / 2 + 8) + " -11 H " + w / 2 + " V 11 H " + (-w / 2 + 8) + " Z" }, g);
        el("text", { "text-anchor": "middle", dy: "0.35em", x: 4 }, g).textContent = text;
        el("title", {}, g).textContent = b.id + " (rule): " + b.row.name;
        b.charge = 1.6;
        b.baseClass = "rule" + (unnamed ? " unnamed" : "");
        b.dom = { g: g };
      } else {
        const dangling = M.REF_FIELDS.some((f) => !idx.has(b.row[f]));
        const seg1 = el("line", {}, gEdges);
        const seg2 = el("polyline", {}, gEdges);
        const desc = opts.descriptorLines ? el("line", {}, gEdges) : null;
        el("circle", { r: 4.5 }, g);
        el("text", { "text-anchor": "middle", dy: -9 }, g).textContent = short(
          M.label(idx, b.row.descriptor),
          24
        );
        el("title", {}, g).textContent = b.id + " (link): " + M.label(idx, b.id);
        b.charge = 1;
        b.baseClass = "link" + (dangling ? " dangling" : "");
        b.dom = { g: g, seg1: seg1, seg2: seg2, desc: desc };
      }
    }
    highlight();
  }

  // Mark the selected thing, and the links that name it.
  function highlight() {
    const sel = app.state.selected;
    for (const b of bodies.values()) {
      if (!b.dom) continue;
      const isSel = b.id === sel;
      const uses = b.shape === "link" && sel !== null && M.REF_FIELDS.some((f) => b.row[f] === sel);
      b.dom.g.setAttribute(
        "class",
        b.baseClass + (isSel ? " sel" : "") + (uses && !isSel ? " uses-sel" : "") + (b.pinned ? " pinned" : "")
      );
      if (b.shape === "link") {
        const hot = isSel || uses ? " hot" : "";
        b.dom.seg1.setAttribute("class", "seg" + hot);
        b.dom.seg2.setAttribute("class", "seg arrow" + hot);
        if (b.dom.desc) b.dom.desc.setAttribute("class", "desc" + hot);
      }
    }
  }

  // ---- positions -----------------------------------------------------------------

  function shown(id) {
    const b = bodies.get(id);
    return b && b.visible ? b : null;
  }

  function setLine(line, from, to) {
    if (!from || !to || from === to) {
      line.setAttribute("display", "none");
      return;
    }
    line.removeAttribute("display");
    line.setAttribute("x1", from.x.toFixed(1));
    line.setAttribute("y1", from.y.toFixed(1));
    line.setAttribute("x2", to.x.toFixed(1));
    line.setAttribute("y2", to.y.toFixed(1));
  }

  // Put every element where its body is.
  function draw() {
    for (const b of bodies.values()) {
      if (!b.dom) continue;
      b.dom.g.setAttribute("transform", "translate(" + b.x.toFixed(1) + "," + b.y.toFixed(1) + ")");
      if (b.shape !== "link") continue;
      setLine(b.dom.seg1, shown(b.row.element1), b);
      const to = shown(b.row.element2);
      if (to && to !== b) {
        // Three points, so that the arrowhead can sit on the middle one.
        b.dom.seg2.removeAttribute("display");
        b.dom.seg2.setAttribute(
          "points",
          b.x.toFixed(1) + "," + b.y.toFixed(1) + " " +
            ((b.x + to.x) / 2).toFixed(1) + "," + ((b.y + to.y) / 2).toFixed(1) + " " +
            to.x.toFixed(1) + "," + to.y.toFixed(1)
        );
      } else {
        b.dom.seg2.setAttribute("display", "none");
      }
      if (b.dom.desc) setLine(b.dom.desc, b, shown(b.row.descriptor));
    }
  }

  // One step of the simulation.
  function step() {
    const list = [];
    for (const b of bodies.values()) if (b.visible) list.push(b);

    for (let i = 0; i < list.length; i++) {
      const a = list[i];
      for (let j = i + 1; j < list.length; j++) {
        const b = list[j];
        let dx = a.x - b.x;
        let dy = a.y - b.y;
        let d2 = dx * dx + dy * dy;
        if (d2 > 160000) continue; // more than 400 apart: no push
        if (d2 < 1) {
          dx = Math.random() - 0.5;
          dy = Math.random() - 0.5;
          d2 = 1;
        }
        const d = Math.sqrt(d2);
        const f = (a.charge * b.charge * REPULSION) / d2;
        a.vx += (dx / d) * f;
        a.vy += (dy / d) * f;
        b.vx -= (dx / d) * f;
        b.vy -= (dy / d) * f;
      }
    }

    for (const link of list) {
      if (link.shape !== "link") continue;
      for (const field of ["element1", "element2"]) {
        const e = shown(link.row[field]);
        if (!e || e === link) continue;
        const dx = e.x - link.x;
        const dy = e.y - link.y;
        const d = Math.sqrt(dx * dx + dy * dy) || 1;
        const f = (d - REST) * SPRING;
        link.vx += (dx / d) * f;
        link.vy += (dy / d) * f;
        e.vx -= (dx / d) * f;
        e.vy -= (dy / d) * f;
      }
    }

    for (const b of list) {
      b.vx = (b.vx - b.x * GRAVITY) * DAMPING;
      b.vy = (b.vy - b.y * GRAVITY) * DAMPING;
      if (b.pinned || (drag && drag.b === b)) {
        b.vx = 0;
        b.vy = 0;
        continue;
      }
      const speed = Math.sqrt(b.vx * b.vx + b.vy * b.vy);
      if (speed > MAX_SPEED) {
        b.vx *= MAX_SPEED / speed;
        b.vy *= MAX_SPEED / speed;
      }
      b.x += b.vx * alpha;
      b.y += b.vy * alpha;
    }
    alpha *= COOLING;
  }

  function heat(amount) {
    alpha = Math.max(alpha, amount);
    if (!frameId) frameId = requestAnimationFrame(frame);
  }

  function frame() {
    frameId = 0;
    step();
    step();
    draw();
    if (alpha > 0.02) {
      frameId = requestAnimationFrame(frame);
    } else {
      alpha = 0;
      if (fitNext) {
        fitNext = false;
        fit();
      }
      writeLayout();
      app.persist();
    }
  }

  // Copy the positions into the candidate, so that they are saved with it.
  function writeLayout() {
    const layout = {};
    for (const b of bodies.values()) {
      layout[b.id] = b.pinned ? [Math.round(b.x), Math.round(b.y), 1] : [Math.round(b.x), Math.round(b.y)];
    }
    app.state.c.layout = layout;
  }

  // ---- view: moving and zooming ------------------------------------------------------

  function applyView() {
    viewport.setAttribute(
      "transform",
      "translate(" + view.x.toFixed(1) + "," + view.y.toFixed(1) + ") scale(" + view.k.toFixed(3) + ")"
    );
  }

  function fit() {
    const r = svg.getBoundingClientRect();
    const w = r.width || 600;
    const h = r.height || 400;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const b of bodies.values()) {
      if (!b.visible) continue;
      x0 = Math.min(x0, b.x);
      y0 = Math.min(y0, b.y);
      x1 = Math.max(x1, b.x);
      y1 = Math.max(y1, b.y);
    }
    if (x0 === Infinity) {
      view.k = 1;
      view.x = w / 2;
      view.y = h / 2;
    } else {
      view.k = Math.min(1.4, w / (x1 - x0 + 220), h / (y1 - y0 + 120));
      view.x = w / 2 - (view.k * (x0 + x1)) / 2;
      view.y = h / 2 - (view.k * (y0 + y1)) / 2;
    }
    applyView();
  }

  function toWorld(e) {
    const r = svg.getBoundingClientRect();
    return { x: (e.clientX - r.left - view.x) / view.k, y: (e.clientY - r.top - view.y) / view.k };
  }

  function onDown(e) {
    if (e.button !== 0) return;
    const g = e.target.closest("[data-id]");
    const b = g ? bodies.get(g.getAttribute("data-id")) : null;
    if (b) {
      const p = toWorld(e);
      drag = { b: b, dx: b.x - p.x, dy: b.y - p.y, sx: e.clientX, sy: e.clientY, moved: false };
    } else {
      pan = { x: e.clientX - view.x, y: e.clientY - view.y };
    }
    svg.setPointerCapture(e.pointerId);
  }

  function onMove(e) {
    if (drag) {
      if (!drag.moved && Math.abs(e.clientX - drag.sx) + Math.abs(e.clientY - drag.sy) < 4) return;
      drag.moved = true;
      const p = toWorld(e);
      drag.b.x = p.x + drag.dx;
      drag.b.y = p.y + drag.dy;
      heat(0.3);
    } else if (pan) {
      view.x = e.clientX - pan.x;
      view.y = e.clientY - pan.y;
      applyView();
    }
  }

  function onUp(e) {
    if (drag) {
      const b = drag.b;
      if (drag.moved) {
        b.pinned = true;
        highlight();
        writeLayout();
        app.persist();
      } else {
        const now = Date.now();
        if (lastClick.id === b.id && now - lastClick.time < 400) {
          b.pinned = false; // double click: let it go
          highlight();
          heat(0.5);
        }
        lastClick = { id: b.id, time: now };
        app.select(b.id, true);
      }
    }
    drag = null;
    pan = null;
    if (svg.hasPointerCapture && svg.hasPointerCapture(e.pointerId)) svg.releasePointerCapture(e.pointerId);
  }

  function onWheel(e) {
    e.preventDefault();
    const r = svg.getBoundingClientRect();
    const px = e.clientX - r.left;
    const py = e.clientY - r.top;
    const k = Math.min(4, Math.max(0.15, view.k * Math.exp(-e.deltaY * 0.0015)));
    view.x = px - ((px - view.x) / view.k) * k;
    view.y = py - ((py - view.y) / view.k) * k;
    view.k = k;
    applyView();
  }

  Lab.graph = { init, reset, sync, highlight, writeLayout, fit };
})((globalThis.Lab = globalThis.Lab || {}));
