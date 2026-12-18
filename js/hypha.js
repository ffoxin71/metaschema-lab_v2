// Hypha, the language of Mycelium's rules and queries: derivations,
// constraints and queries over nodes and links.
//
//   derive  A below C        if  A chain(subclass) C
//   derive  X instance_of C  if  X instance D  and  D below_or_same C
//   forbid  C below C
//           "{C} is below itself"
//
// A program is read in three steps:
//
//   parse     text -> statements
//   compile   names -> ids, variables -> numbers, conditions put into an order
//             in which every variable is bound before it is needed
//   evaluate  derivations bottom-up until nothing new follows (semi-naive
//             evaluation, one group of mutually recursive derivations at a
//             time), then every constraint is run once
//
// The evaluation always finishes: a derivation can only combine elements that
// exist, never create new ones, and a derivation may not depend on its own
// negation or count.
//
// Rules are elements too (they share the id space with nodes and links, so a
// link can name a rule): rule(X) holds for a rule, and a rule is labelled by
// its name. Long ids are shown by their last 8 characters in messages. With
// the id of an element, evaluate() binds Self for the rule checker. Mycelium's
// agent/src/hypha.cpp is a port of this file and gives the same answers.
(function (Lab) {
  "use strict";

  const M = Lab.model;

  const KEYWORDS = new Set(["derive", "if", "and", "not", "forbid", "warn", "where"]);
  const GENERATORS = new Set(["node", "link", "rule"]); // can bind their variable
  const FILTERS = new Set(["is_number", "is_date"]); // need their variable bound
  const FUNCTIONS = new Set(["as_number", "string"]);
  const CHAINS = new Set(["chain", "chain_or_self"]);
  const EXPLICIT = new Set(["explicit"]);
  const COUNT = new Set(["count"]);
  const CMP = new Set(["=", "!=", "<", ">", "<=", ">="]);
  const NEGATE = { "=": "!=", "!=": "=", "<": ">=", ">": "<=", "<=": ">", ">=": "<" };
  const SEP = "\u0001";
  const MAX_REPORTS = 2000;
  const MAX_FACTS = 500000;
  // An explanation of a derived fact (evaluate's opts.explain) stops after
  // this many steps in all, or this deep.
  const MAX_STEPS = 300;
  const MAX_DEPTH = 40;
  const MAX_WAYS = 1000; // ways of one derive looked at to choose the one shown

  function fail(message, pos) {
    const e = new Error(message);
    e.pos = pos;
    throw e;
  }

  function at(pos) {
    return pos ? "line " + pos.line + ": " : "";
  }

  // ---- tokens ------------------------------------------------------------------------

  const RE_NUMBER = /-?\d+(?:\.\d+)?/y;
  const RE_WORD = /[A-Za-z_][A-Za-z0-9_]*(?:-[A-Za-z0-9_]+)*/y;
  const RE_OP = /!=|<=|>=|[(),:=<>]/y;
  const RE_ID = /#([^\s(),:]+)/y;

  function tokenize(text) {
    const out = [];
    let i = 0;
    let line = 1;
    let col = 1;
    function step(k) {
      for (let j = 0; j < k; j++) {
        if (text[i] === "\n") {
          line++;
          col = 1;
        } else {
          col++;
        }
        i++;
      }
    }
    function match(re) {
      re.lastIndex = i;
      return re.exec(text);
    }
    while (i < text.length) {
      const ch = text[i];
      const pos = { line: line, col: col };
      if (ch === " " || ch === "\t" || ch === "\n" || ch === "\r") {
        step(1);
        continue;
      }
      if (ch === "-" && text[i + 1] === "-") {
        while (i < text.length && text[i] !== "\n") step(1);
        continue;
      }
      if (ch === "`") {
        const end = text.indexOf("`", i + 1);
        const nl = text.indexOf("\n", i + 1);
        if (end < 0 || (nl >= 0 && nl < end)) fail("a name in backticks is not closed", pos);
        out.push({ t: "name", v: text.slice(i + 1, end), bare: false, pos: pos });
        step(end - i + 1);
        continue;
      }
      if (ch === '"') {
        let v = "";
        let j = i + 1;
        for (;;) {
          if (j >= text.length || text[j] === "\n") fail("a text in quotes is not closed", pos);
          if (text[j] === "\\" && j + 1 < text.length) {
            v += text[j + 1];
            j += 2;
            continue;
          }
          if (text[j] === '"') break;
          v += text[j];
          j++;
        }
        out.push({ t: "str", v: v, pos: pos });
        step(j - i + 1);
        continue;
      }
      let m;
      if (ch === "#") {
        m = match(RE_ID);
        if (!m) fail("an id must follow #", pos);
        out.push({ t: "id", v: m[1], pos: pos });
        step(m[0].length);
        continue;
      }
      if ((ch >= "0" && ch <= "9") || (ch === "-" && /[0-9]/.test(text[i + 1] || ""))) {
        m = match(RE_NUMBER);
        out.push({ t: "num", v: Number(m[0]), pos: pos });
        step(m[0].length);
        continue;
      }
      m = match(RE_WORD);
      if (m) {
        const w = m[0];
        if (w === "_") out.push({ t: "any", pos: pos });
        else if (KEYWORDS.has(w)) out.push({ t: "kw", v: w, pos: pos });
        else if (w[0] >= "A" && w[0] <= "Z") out.push({ t: "var", v: w, pos: pos });
        else out.push({ t: "name", v: w, bare: true, pos: pos });
        step(w.length);
        continue;
      }
      m = match(RE_OP);
      if (m) {
        out.push({ t: "op", v: m[0], pos: pos });
        step(m[0].length);
        continue;
      }
      fail("unexpected character " + JSON.stringify(ch), pos);
    }
    out.push({ t: "eof", pos: { line: line, col: col } });
    return out;
  }

  function show(tok) {
    if (tok.t === "eof") return "the end";
    if (tok.t === "str") return JSON.stringify(tok.v);
    if (tok.t === "id") return "#" + tok.v;
    if (tok.t === "any") return "_";
    if (tok.t === "name" && !tok.bare) return "`" + tok.v + "`";
    return String(tok.v);
  }

  // ---- parser -------------------------------------------------------------------------

  function Parser(tokens) {
    this.t = tokens;
    this.i = 0;
  }

  Parser.prototype.peek = function (k) {
    return this.t[Math.min(this.i + (k || 0), this.t.length - 1)];
  };
  Parser.prototype.next = function () {
    const tok = this.t[this.i];
    if (tok.t !== "eof") this.i++;
    return tok;
  };
  Parser.prototype.is = function (t, v, k) {
    const x = this.peek(k);
    return x.t === t && (v === undefined || x.v === v);
  };
  // a built-in such as node(…): a bare name followed by "("
  Parser.prototype.isCall = function (names) {
    const x = this.peek();
    return x.t === "name" && x.bare && names.has(x.v) && this.is("op", "(", 1);
  };
  Parser.prototype.expect = function (t, v, what) {
    const x = this.next();
    if (x.t !== t || (v !== undefined && x.v !== v)) fail("expected " + what + ", found " + show(x), x.pos);
    return x;
  };

  Parser.prototype.program = function () {
    const out = [];
    while (!this.is("eof")) out.push(this.statement());
    return out;
  };

  Parser.prototype.statement = function () {
    const x = this.next();
    if (x.t === "kw" && x.v === "derive") {
      const s = this.term();
      const d = this.term();
      if (d.type !== "const") {
        fail("the conclusion of derive needs a name in the middle, as in: derive A below C if …", d.pos);
      }
      const o = this.term();
      this.expect("kw", "if", "if");
      return { kind: "derive", head: { s: s, d: d, o: o }, body: this.body(), pos: x.pos };
    }
    if (x.t === "kw" && (x.v === "forbid" || x.v === "warn")) {
      const body = this.body();
      const message = this.is("str") ? this.next().v : null;
      return {
        kind: "constraint",
        severity: x.v === "forbid" ? "error" : "warning",
        body: body,
        message: message,
        pos: x.pos,
      };
    }
    fail("a statement starts with derive, forbid or warn, found " + show(x), x.pos);
  };

  Parser.prototype.body = function () {
    const out = [this.literal()];
    while (this.is("kw", "and")) {
      this.next();
      out.push(this.literal());
    }
    return out;
  };

  Parser.prototype.literal = function () {
    const start = this.peek();
    if (this.is("kw", "not")) {
      this.next();
      const inner = this.literal();
      if (inner.kind === "cmp") {
        inner.op = NEGATE[inner.op];
        return inner;
      }
      if (inner.kind === "not") fail("not not … is the same as leaving both out", start.pos);
      return { kind: "not", atom: inner, pos: start.pos };
    }
    if (this.isCall(GENERATORS) || this.isCall(FILTERS)) {
      const fn = this.next().v;
      this.next();
      const arg = this.term();
      this.expect("op", ")", "a closing bracket");
      return { kind: "unary", fn: fn, arg: arg, pos: start.pos };
    }
    const left = this.expr();
    const x = this.peek();
    if (x.t === "op" && CMP.has(x.v)) {
      this.next();
      return { kind: "cmp", op: x.v, left: left, right: this.expr(), pos: start.pos };
    }
    if (left.type !== "var" && left.type !== "any" && left.type !== "const") {
      fail("expected a comparison after this value", start.pos);
    }
    let link = null;
    let subject = left;
    if (this.is("op", ":")) {
      if (left.type !== "var") fail("only a variable can name a link, as in L: X d Y", start.pos);
      this.next();
      link = left;
      subject = this.term();
    }
    const desc = this.desc();
    const object = this.term();
    return { kind: "triple", link: link, s: subject, d: desc, o: object, pos: start.pos };
  };

  Parser.prototype.expr = function () {
    const x = this.peek();
    if (x.t === "num") {
      this.next();
      return { type: "num", v: x.v, pos: x.pos };
    }
    if (x.t === "str") {
      this.next();
      return { type: "str", v: x.v, pos: x.pos };
    }
    if (this.isCall(COUNT)) {
      this.next();
      this.next();
      const v = this.expect("var", undefined, "the variable to count, as in count(L where …)");
      this.expect("kw", "where", "where");
      const body = this.body();
      this.expect("op", ")", "a closing bracket");
      return { type: "count", v: v.v, body: body, pos: x.pos };
    }
    if (this.isCall(FUNCTIONS)) {
      const fn = this.next().v;
      this.next();
      const arg = this.term();
      this.expect("op", ")", "a closing bracket");
      return { type: "fn", fn: fn, arg: arg, pos: x.pos };
    }
    return this.term();
  };

  Parser.prototype.term = function () {
    const x = this.next();
    if (x.t === "var") return { type: "var", v: x.v, pos: x.pos };
    if (x.t === "any") return { type: "any", pos: x.pos };
    if (x.t === "name") return { type: "const", name: x.v, pos: x.pos };
    if (x.t === "id") return { type: "const", id: x.v, pos: x.pos };
    fail("expected a variable, a name or an #id, found " + show(x), x.pos);
  };

  Parser.prototype.desc = function () {
    // explicit(d): only the written-down links with descriptor d, not the
    // facts derived for d (FF, 16 December)
    if (this.isCall(EXPLICIT)) {
      this.next();
      this.next();
      const x = this.next();
      if (x.t !== "name" && x.t !== "id") fail("explicit(…) needs the name of a descriptor", x.pos);
      this.expect("op", ")", "a closing bracket");
      const c = x.t === "id" ? { type: "const", id: x.v, pos: x.pos } : { type: "const", name: x.v, pos: x.pos };
      return { type: "explicit", c: c, pos: x.pos };
    }
    if (this.isCall(CHAINS)) {
      const fn = this.next().v;
      this.next();
      const x = this.next();
      if (x.t !== "name" && x.t !== "id") fail(fn + "(…) needs the name of a descriptor", x.pos);
      this.expect("op", ")", "a closing bracket");
      const c = x.t === "id" ? { type: "const", id: x.v, pos: x.pos } : { type: "const", name: x.v, pos: x.pos };
      return { type: "chain", self: fn === "chain_or_self", c: c, pos: x.pos };
    }
    return this.term();
  };

  function parseProgram(text) {
    return new Parser(tokenize(text)).program();
  }

  function parseQuery(text) {
    const p = new Parser(tokenize(text));
    const body = p.body();
    if (!p.is("eof")) fail("expected and or the end, found " + show(p.peek()), p.peek().pos);
    return body;
  }

  // ---- names --------------------------------------------------------------------------

  // How a name is written so that the parser reads it back as the same name.
  function nameRef(name) {
    const bare = /^[a-z_][A-Za-z0-9_]*(?:-[A-Za-z0-9_]+)*$/.test(name) && name !== "_";
    return bare && !KEYWORDS.has(name) ? name : "`" + name + "`";
  }

  function Context(c) {
    this.c = c;
    this.byString = new Map();
    for (const n of c.nodes) {
      const list = this.byString.get(n.string);
      if (list) list.push(n.id);
      else this.byString.set(n.string, [n.id]);
    }
    this.derived = new Set(); // relation keys that have derivations
    this.chains = new Map(); // chain key -> key of the relation it follows
    this.synthetic = []; // the derivations behind chain(…)
  }

  // A descriptor: "@id" for a node, "$name" for a name that is only derived.
  Context.prototype.key = function (t) {
    if (t.id !== undefined) return "@" + t.id;
    const hits = this.byString.get(t.name) || [];
    if (hits.length > 1) {
      fail(hits.length + " nodes are called " + nameRef(t.name) + "; write one of " +
        hits.map((h) => "#" + h).join(", ") + " instead", t.pos);
    }
    return hits.length === 1 ? "@" + hits[0] : "$" + t.name;
  };

  Context.prototype.known = function (key, t) {
    if (key[0] === "$" && !this.derived.has(key)) {
      fail("nothing is called " + nameRef(t.name) + ": no node has this string, and no derive defines it", t.pos);
    }
  };

  // A constant in the place of an element: the id of the node with that name.
  Context.prototype.value = function (t) {
    if (t.id !== undefined) return t.id;
    const hits = this.byString.get(t.name) || [];
    if (hits.length === 1) return hits[0];
    if (hits.length > 1) {
      fail(hits.length + " nodes are called " + nameRef(t.name) + "; write one of " +
        hits.map((h) => "#" + h).join(", ") + " instead", t.pos);
    }
    fail("no node is called " + nameRef(t.name) +
      (/\s/.test(t.name) ? "" : " (a name with spaces is written in backticks)"), t.pos);
  };

  // chain(d) is a derived relation of its own, with two derivations:
  //   A chain(d) B  if  A d B
  //   A chain(d) C  if  A d B  and  B chain(d) C
  Context.prototype.chain = function (base) {
    const key = "chain:" + base;
    if (this.chains.has(key)) return key;
    this.chains.set(key, base);
    this.derived.add(key);
    const A = { v: 0 };
    const B = { v: 1 };
    const C = { v: 2 };
    const one = [{ op: "rel", key: base, s: A, o: B }];
    const more = [{ op: "rel", key: base, s: A, o: B }, { op: "rel", key: key, s: B, o: C }];
    const back = [more[1], more[0]]; // from the far end, when only it is known
    this.synthetic.push(
      { head: { key: key, s: A, o: B }, plan: one, nvars: 2, res: null, replan: () => one },
      {
        head: { key: key, s: A, o: C },
        plan: more,
        nvars: 3,
        res: null,
        replan: (sKnown, oKnown) => (!sKnown && oKnown ? back : more),
      }
    );
    return key;
  };

  Context.prototype.keyLabel = function (key) {
    if (key[0] === "$") return key.slice(1);
    if (key[0] === "@") {
      const id = key.slice(1);
      const n = this.c.nodes.find((x) => x.id === id);
      return n ? n.string : "#" + id;
    }
    return "chain(" + this.keyLabel(this.chains.get(key)) + ")";
  };

  // How to write the relation in a query.
  Context.prototype.keyRef = function (key) {
    if (key[0] === "$") return nameRef(key.slice(1));
    const id = key.slice(1);
    const n = this.c.nodes.find((x) => x.id === id);
    return n && (this.byString.get(n.string) || []).length === 1 ? nameRef(n.string) : "#" + id;
  };

  // ---- compiling ------------------------------------------------------------------------
  //
  // A compiled term is { v: number } (a variable) or { c: value } (a constant).

  function Scope(ctx) {
    this.ctx = ctx;
    this.vars = new Map();
    this.names = [];
    this.anon = new Set();
  }

  Scope.prototype.term = function (t) {
    if (t.type === "var") {
      if (!this.vars.has(t.v)) {
        this.vars.set(t.v, this.names.length);
        this.names.push(t.v);
      }
      return { v: this.vars.get(t.v) };
    }
    if (t.type === "any") {
      const v = this.names.length;
      this.names.push("_");
      this.anon.add(v);
      return { v: v };
    }
    return { c: this.ctx.value(t) };
  };

  function compileLit(scope, a) {
    const ctx = scope.ctx;
    if (a.kind === "not") {
      if (a.atom.kind !== "triple" && a.atom.kind !== "unary") fail("not can only stand before a link or a test", a.pos);
      return { op: "not", inner: compileLit(scope, a.atom) };
    }
    if (a.kind === "unary") {
      // "element" (node, link or rule) is not in the language: the checker puts it in (guardSelf)
      return { op: GENERATORS.has(a.fn) || a.fn === "element" ? "gen" : "filter", fn: a.fn, a: scope.term(a.arg) };
    }
    if (a.kind === "cmp") {
      return { op: "cmp", cmp: a.op, left: compileExpr(scope, a.left), right: compileExpr(scope, a.right) };
    }
    // a triple; variables are numbered in the order they are written
    const l = a.link ? scope.term(a.link) : null;
    const s = scope.term(a.s);
    const d = a.d;
    const dv = d.type === "var" || d.type === "any" ? scope.term(d) : null;
    const o = scope.term(a.o);
    if (d.type === "explicit") {
      const key = ctx.key(d.c);
      ctx.known(key, d.c);
      if (key[0] !== "@") fail("explicit(…) needs a node; " + nameRef(ctx.keyLabel(key)) + " is only derived", a.pos);
      return { op: "base", desc: key.slice(1), l: l, s: s, o: o };
    }
    if (d.type === "chain") {
      if (l) fail("L: can only name a stored link, not a chain", a.pos);
      const base = ctx.key(d.c);
      ctx.known(base, d.c);
      const key = ctx.chain(base);
      return { op: d.self ? "chainself" : "rel", key: key, s: s, o: o };
    }
    if (d.type === "const") {
      const key = ctx.key(d);
      ctx.known(key, d);
      if (l) {
        if (key[0] !== "@" || ctx.derived.has(key)) {
          fail("L: can only name a stored link; " + nameRef(ctx.keyLabel(key)) + " is derived" +
            (key[0] === "@" ? " (its written-down links: L: X explicit(" + ctx.keyLabel(key) + ") Y)" : ""), a.pos);
        }
        return { op: "base", desc: key.slice(1), l: l, s: s, o: o };
      }
      return { op: "rel", key: key, s: s, o: o };
    }
    // a variable or _ as descriptor: any stored link
    return { op: "any", l: l, d: dv, s: s, o: o };
  }

  function compileExpr(scope, e) {
    if (e.type === "num") return { num: e.v };
    if (e.type === "str") return { str: e.v };
    if (e.type === "fn") return { fn: e.fn, arg: scope.term(e.arg) };
    if (e.type === "count") {
      const v = scope.term({ type: "var", v: e.v }).v;
      return { count: true, v: v, lits: e.body.map((x) => compileLit(scope, x)), pos: e.pos };
    }
    return scope.term(e);
  }

  function isVar(t) {
    return t && t.v !== undefined && t.c === undefined && !t.count;
  }

  function termVars(t, s) {
    if (isVar(t)) s.add(t.v);
    return s;
  }

  function exprVars(e, s) {
    if (e.num !== undefined || e.str !== undefined) return s;
    if (e.fn) return termVars(e.arg, s);
    if (e.count) {
      s.add(e.v);
      for (const l of e.lits) litVars(l, s);
      return s;
    }
    return termVars(e, s);
  }

  function litVars(l, s) {
    switch (l.op) {
      case "rel":
      case "chainself":
        termVars(l.s, s);
        termVars(l.o, s);
        break;
      case "base":
      case "any":
        if (l.l) termVars(l.l, s);
        if (l.d) termVars(l.d, s);
        termVars(l.s, s);
        termVars(l.o, s);
        break;
      case "gen":
      case "filter":
        termVars(l.a, s);
        break;
      case "not":
        litVars(l.inner, s);
        break;
      case "cmp":
        exprVars(l.left, s);
        exprVars(l.right, s);
        break;
    }
    return s;
  }

  // Put the conditions in an order in which every variable is bound before a
  // condition needs it. A variable that occurs only under one not means
  // "any". outside: variables that occur outside these conditions.
  // preferBound (goal-directed evaluation only): among the conditions that
  // are ready, take one with a known value first, so that a walk starts from
  // what is known; otherwise the first ready one, in the order written.
  function planBody(scope, lits, boundIn, outside, pos, preferBound) {
    const bound = new Set(boundIn);
    const known = (t) => t && (t.c !== undefined || (t.v !== undefined && bound.has(t.v)));
    const generator = (l) => l.op === "rel" || l.op === "chainself" || l.op === "base" || l.op === "any" || l.op === "gen";
    const hasKnown = (l) => (l.op === "gen" ? known(l.a) : known(l.s) || known(l.o) || known(l.l));
    const sets = lits.map((l) => litVars(l, new Set()));
    const elsewhere = (v, k) => outside.has(v) || sets.some((s, j) => j !== k && s.has(v));

    function exprNeeds(e, other, k) {
      if (e.count) {
        const inside = new Set();
        for (const l of e.lits) litVars(l, inside);
        const otherVars = exprVars(other, new Set());
        return Array.from(inside).filter((v) => v !== e.v && (elsewhere(v, k) || otherVars.has(v)));
      }
      return Array.from(exprVars(e, new Set()));
    }

    function needs(l, k) {
      if (l.op === "not") return Array.from(litVars(l.inner, new Set())).filter((v) => elsewhere(v, k));
      if (l.op === "filter") return Array.from(termVars(l.a, new Set()));
      if (l.op === "cmp") return exprNeeds(l.left, l.right, k).concat(exprNeeds(l.right, l.left, k));
      return [];
    }

    function readiness(l, k) {
      if (l.op !== "not" && l.op !== "filter" && l.op !== "cmp") return { ready: true };
      const n = needs(l, k);
      if (n.every((v) => bound.has(v))) return { ready: true };
      if (l.op === "cmp" && l.cmp === "=") {
        const pairs = [[l.left, l.right], [l.right, l.left]];
        for (const [side, other] of pairs) {
          if (!isVar(side) || bound.has(side.v)) continue;
          if (exprVars(other, new Set()).has(side.v)) continue;
          if (exprNeeds(other, side, k).every((v) => bound.has(v))) return { ready: true, assign: { v: side.v, from: other } };
        }
      }
      return { ready: false, missing: n.filter((v) => !bound.has(v)) };
    }

    const remaining = lits.map((l, k) => k);
    const order = [];
    while (remaining.length) {
      let chosen = -1;
      let assign = null;
      if (preferBound) {
        for (let r = 0; r < remaining.length; r++) {
          const l = lits[remaining[r]];
          if (generator(l) && hasKnown(l)) {
            chosen = r;
            break;
          }
        }
      }
      for (let r = 0; chosen < 0 && r < remaining.length; r++) {
        const res = readiness(lits[remaining[r]], remaining[r]);
        if (res.ready) {
          chosen = r;
          assign = res.assign || null;
          break;
        }
      }
      if (chosen < 0) {
        const res = readiness(lits[remaining[0]], remaining[0]);
        const names = res.missing.map((v) => scope.names[v]).join(", ");
        fail(names + " must be bound by a link, node(…) or link(…) before it can be used under not, " +
          "in a comparison, in is_number or in is_date", pos);
      }
      const k = remaining.splice(chosen, 1)[0];
      const l = lits[k];
      if (l.op === "cmp") {
        if (assign) {
          l.assign = assign.v;
          l.assignFrom = assign.from;
        }
        for (const [side, other] of [[l.left, l.right], [l.right, l.left]]) {
          if (!side.count) continue;
          const out2 = new Set(outside);
          sets.forEach((s, j) => {
            if (j !== k) s.forEach((v) => out2.add(v));
          });
          exprVars(other, out2);
          const sub = planBody(scope, side.lits, bound, out2, side.pos || pos);
          if (!sub.bound.has(side.v)) fail("count(" + scope.names[side.v] + " where …): " + scope.names[side.v] +
            " is not bound by the conditions after where", side.pos || pos);
          side.plan = sub.order;
        }
        if (assign) bound.add(assign.v);
      } else if (l.op !== "not" && l.op !== "filter") {
        litVars(l, bound);
      }
      order.push(l);
    }
    return { order: order, bound: bound };
  }

  const PLACEHOLDER = /\{([A-Za-z_][A-Za-z0-9_]*)\}/g;

  function compileDerive(ctx, st) {
    const scope = new Scope(ctx);
    for (const t of [st.head.s, st.head.o]) {
      if (t.type === "any") fail("the conclusion of derive cannot contain _", t.pos);
    }
    const head = { key: st.key, s: scope.term(st.head.s), o: scope.term(st.head.o) };
    const lits = st.body.map((a) => compileLit(scope, a));
    const outside = new Set();
    termVars(head.s, outside);
    termVars(head.o, outside);
    const pristine = structuredClone(lits); // the planner writes into the conditions
    const p = planBody(scope, lits, new Set(), outside, st.pos);
    for (const t of [head.s, head.o]) {
      if (isVar(t) && !p.bound.has(t.v)) fail(scope.names[t.v] + " in the conclusion is not bound by a condition", st.pos);
    }
    // For goal-directed evaluation: the conditions in an order for known
    // values of the conclusion (which of s and o are known), planned once.
    const plans = new Map();
    const replan = function (sKnown, oKnown) {
      const k = (sKnown ? "b" : "f") + (oKnown ? "b" : "f");
      if (!plans.has(k)) {
        const boundIn = new Set();
        if (sKnown) termVars(head.s, boundIn);
        if (oKnown) termVars(head.o, boundIn);
        plans.set(k, planBody(scope, structuredClone(pristine), boundIn, outside, st.pos, true).order);
      }
      return plans.get(k);
    };
    return { head: head, plan: p.order, nvars: scope.names.length, names: scope.names, pos: st.pos, replan: replan };
  }

  // A constraint, or a query (which has no severity and no message).
  function compileCheck(ctx, body, message, pos) {
    const scope = new Scope(ctx);
    const lits = body.map((a) => compileLit(scope, a));
    const wanted = [];
    if (message) {
      let m;
      PLACEHOLDER.lastIndex = 0;
      while ((m = PLACEHOLDER.exec(message))) {
        if (!scope.vars.has(m[1])) fail("the message uses {" + m[1] + "}, but " + m[1] + " does not occur in the conditions", pos);
        wanted.push(scope.vars.get(m[1]));
      }
    }
    const p = planBody(scope, lits, new Set(), new Set(wanted), pos);
    const report = [];
    scope.names.forEach((name, v) => {
      if (!scope.anon.has(v) && p.bound.has(v)) report.push([name, v]);
    });
    return { plan: p.order, nvars: scope.names.length, report: report, message: message, pos: pos };
  }

  // ---- evaluating ---------------------------------------------------------------------------

  function Rel() {
    this.set = new Set();
    this.byA = new Map();
    this.byB = new Map();
    this.pairs = [];
    this.rank = new Map(); // derived facts only: the round in which each was first derived
  }

  Rel.prototype.has = function (a, b) {
    return this.set.has(a + SEP + b);
  };

  Rel.prototype.add = function (a, b) {
    const k = a + SEP + b;
    if (this.set.has(k)) return false;
    this.set.add(k);
    let l = this.byA.get(a);
    if (!l) this.byA.set(a, (l = []));
    l.push(b);
    l = this.byB.get(b);
    if (!l) this.byB.set(b, (l = []));
    l.push(a);
    this.pairs.push([a, b]);
    return true;
  };

  function push(map, key, value) {
    const l = map.get(key);
    if (l) l.push(value);
    else map.set(key, [value]);
  }

  function isNumber(s) {
    return typeof s === "string" && s.trim() !== "" && isFinite(Number(s));
  }

  // A date written YYYYMMDD that exists in the calendar: a year from 1000 to
  // 9999, a month from 1 to 12, a day the month has (29 February only in a
  // leap year) (FF, 17 December).
  function isDate(s) {
    if (typeof s !== "string" || !/^[0-9]{8}$/.test(s)) return false;
    const y = Number(s.slice(0, 4)), m = Number(s.slice(4, 6)), d = Number(s.slice(6, 8));
    if (y < 1000 || m < 1 || m > 12 || d < 1) return false;
    const leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
    const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1];
    return d <= days;
  }

  function val(t, b) {
    return t.c !== undefined ? t.c : b[t.v];
  }

  // 0: does not fit, 1: fits as it is, 2: fits and was bound now
  function bindT(t, x, b) {
    if (t.c !== undefined) return t.c === x ? 1 : 0;
    const cur = b[t.v];
    if (cur === undefined) {
      b[t.v] = x;
      return 2;
    }
    return cur === x || String(cur) === x ? 1 : 0;
  }

  function compare(op, x, y) {
    if (x === undefined || x === null || y === undefined || y === null) return op === "!=" && x !== y;
    let a, c;
    if (typeof x === "number" || typeof y === "number") {
      a = Number(x);
      c = Number(y);
      if (isNaN(a) || isNaN(c)) return op === "!=";
    } else {
      a = String(x);
      c = String(y);
    }
    switch (op) {
      case "=": return a === c;
      case "!=": return a !== c;
      case "<": return a < c;
      case ">": return a > c;
      case "<=": return a <= c;
      case ">=": return a >= c;
    }
    return false;
  }

  function Engine(c) {
    this.nodeString = new Map();
    this.nodeIds = [];
    for (const n of c.nodes) {
      this.nodeString.set(n.id, n.string);
      this.nodeIds.push(n.id);
    }
    this.links = c.links;
    this.linkById = new Map();
    this.byDesc = new Map();
    this.byE1 = new Map();
    this.byE2 = new Map();
    for (const l of c.links) {
      this.linkById.set(l.id, l);
      push(this.byDesc, l.descriptor, l);
      push(this.byE1, l.element1, l);
      push(this.byE2, l.element2, l);
    }
    this.ruleIds = c.rules.map((r) => r.id).filter((id) => id);
    this.ruleSet = new Set(this.ruleIds);
    this.allIds = this.nodeIds.concat(c.links.map((l) => l.id), this.ruleIds);
    this.rels = new Map();
    this.facts = 0;
    this.round = 0; // counts the rounds of every group, for the rank of a derived fact
  }

  // The facts of a relation. A relation named by a node starts with the
  // stored links that have that node as descriptor.
  Engine.prototype.rel = function (key) {
    let R = this.rels.get(key);
    if (!R) {
      R = new Rel();
      this.rels.set(key, R);
      if (key[0] === "@") for (const l of this.byDesc.get(key.slice(1)) || []) R.add(l.element1, l.element2);
    }
    return R;
  };

  // Give the terms the values of one link (or one pair), then go on.
  Engine.prototype.bindAll = function (terms, values, b, next) {
    const undo = [];
    let ok = true;
    for (let i = 0; i < terms.length && ok; i++) {
      if (!terms[i]) continue;
      const r = bindT(terms[i], values[i], b);
      if (r === 2) undo.push(terms[i].v);
      ok = r !== 0;
    }
    const stop = ok ? next() : false;
    for (const v of undo) b[v] = undefined;
    return stop;
  };

  Engine.prototype.matchPairs = function (R, s, o, b, next) {
    const sv = val(s, b);
    const ov = val(o, b);
    if (sv !== undefined && ov !== undefined) return R.has(String(sv), String(ov)) ? next() : false;
    if (sv !== undefined) {
      for (const x of R.byA.get(String(sv)) || []) if (this.bindAll([o], [x], b, next)) return true;
      return false;
    }
    if (ov !== undefined) {
      for (const x of R.byB.get(String(ov)) || []) if (this.bindAll([s], [x], b, next)) return true;
      return false;
    }
    for (const p of R.pairs) if (this.bindAll([s, o], p, b, next)) return true;
    return false;
  };

  Engine.prototype.matchLinks = function (lit, b, next) {
    const lv = lit.l ? val(lit.l, b) : undefined;
    const sv = val(lit.s, b);
    const ov = val(lit.o, b);
    const dv = lit.desc !== undefined ? lit.desc : lit.d ? val(lit.d, b) : undefined;
    let cands;
    if (lv !== undefined) {
      const l = this.linkById.get(lv);
      cands = l ? [l] : [];
    } else if (sv !== undefined) {
      cands = this.byE1.get(sv) || [];
    } else if (ov !== undefined) {
      cands = this.byE2.get(ov) || [];
    } else if (dv !== undefined) {
      cands = this.byDesc.get(dv) || [];
    } else {
      cands = this.links;
    }
    const terms = [lit.l, lit.d || null, lit.s, lit.o];
    for (const l of cands) {
      if (lit.desc !== undefined && l.descriptor !== lit.desc) continue;
      if (this.bindAll(terms, [l.id, l.descriptor, l.element1, l.element2], b, next)) return true;
    }
    return false;
  };

  Engine.prototype.evalExpr = function (e, b) {
    if (e.num !== undefined) return e.num;
    if (e.str !== undefined) return e.str;
    if (e.fn) {
      const s = this.nodeString.get(val(e.arg, b));
      if (e.fn === "string") return s;
      return isNumber(s) ? Number(s) : NaN;
    }
    if (e.count) {
      const seen = new Set();
      this.solve(e.plan, 0, b, function () {
        seen.add(String(b[e.v]));
        return false;
      }, -1, null);
      return seen.size;
    }
    return val(e, b);
  };

  // Find every way to meet plan[k…], calling done() for each. done() returns
  // true to stop. dk: the position that reads from delta instead of all facts.
  Engine.prototype.solve = function (plan, k, b, done, dk, delta) {
    if (k === plan.length) return done();
    const lit = plan[k];
    const self = this;
    const next = function () {
      return self.solve(plan, k + 1, b, done, dk, delta);
    };
    const fromDelta = k === dk;
    switch (lit.op) {
      case "rel": {
        if (this.demand && !fromDelta) this.need(lit.key, val(lit.s, b), val(lit.o, b));
        const R = fromDelta ? delta.get(lit.key) : this.rel(lit.key);
        return R ? this.matchPairs(R, lit.s, lit.o, b, next) : false;
      }
      case "chainself": {
        if (!fromDelta) {
          const sv = val(lit.s, b);
          const ov = val(lit.o, b);
          if (sv !== undefined) {
            if (this.bindAll([lit.o], [sv], b, next)) return true;
          } else if (ov !== undefined) {
            if (this.bindAll([lit.s], [ov], b, next)) return true;
          } else {
            for (const id of this.allIds) if (this.bindAll([lit.s, lit.o], [id, id], b, next)) return true;
          }
        }
        if (this.demand && !fromDelta) this.need(lit.key, val(lit.s, b), val(lit.o, b));
        const R = fromDelta ? delta.get(lit.key) : this.rel(lit.key);
        return R ? this.matchPairs(R, lit.s, lit.o, b, next) : false;
      }
      case "base":
      case "any":
        return this.matchLinks(lit, b, next);
      case "gen": {
        const v = val(lit.a, b);
        if (v !== undefined) {
          const is = lit.fn === "node" ? this.nodeString.has(v) : lit.fn === "link" ? this.linkById.has(v)
            : lit.fn === "element" ? this.nodeString.has(v) || this.linkById.has(v) || this.ruleSet.has(v) : this.ruleSet.has(v);
          return is ? next() : false;
        }
        const list = lit.fn === "node" ? this.nodeIds : lit.fn === "link" ? this.links.map((l) => l.id)
          : lit.fn === "element" ? this.allIds : this.ruleIds;
        for (const id of list) if (this.bindAll([lit.a], [id], b, next)) return true;
        return false;
      }
      case "filter":
        return (lit.fn === "is_date" ? isDate : isNumber)(this.nodeString.get(val(lit.a, b))) ? next() : false;
      case "not": {
        const found = this.solve([lit.inner], 0, b, function () {
          return true;
        }, -1, null);
        return found ? false : next();
      }
      case "cmp": {
        if (lit.assign !== undefined) {
          const x = this.evalExpr(lit.assignFrom, b);
          if (x === undefined || (typeof x === "number" && isNaN(x))) return false;
          b[lit.assign] = x;
          const stop = next();
          b[lit.assign] = undefined;
          return stop;
        }
        return compare(lit.cmp, this.evalExpr(lit.left, b), this.evalExpr(lit.right, b)) ? next() : false;
      }
    }
    return false;
  };

  // New facts into their relations, as one round: each keeps the number of
  // the round in which it was first derived (its rank). Returns how many.
  Engine.prototype.merge = function (D) {
    let n = 0;
    this.round++;
    for (const [key, R] of D) {
      const full = this.rel(key);
      for (const p of R.pairs) {
        if (full.add(p[0], p[1])) {
          full.rank.set(p[0] + SEP + p[1], this.round);
          n++;
        }
      }
    }
    return n;
  };

  // ---- goal-directed evaluation (SPEC-hypha.md 10.2) ----------------------------------
  //
  // Instead of deriving everything first, only what a question needs. A
  // condition on a derived relation with some values known (a "demand":
  // the relation, and which of element 1 and element 2 are known, with
  // their values) is answered completely before it is read:
  //   - the relation's group (the derivations that depend on each other) is
  //     run for the demand: every derive of a relation of the group, with the
  //     known values put into its conclusion, its conditions in an order
  //     for them (replan); a condition on a relation of the same group adds
  //     a demand of its own, and the group runs again until no new fact and
  //     no new demand comes;
  //   - a condition on a relation of a lower group (also under not and in
  //     count, which only read lower groups) is a demand answered completely
  //     first, as a question of its own.
  // A demand answered once is not answered again; one with fewer known
  // values covers it. The facts found are true facts of their relations,
  // and each keeps its rank, as in the bottom-up evaluation.

  function demandKey(s, o) {
    return (s === undefined ? "-" : "+" + s) + SEP + (o === undefined ? "-" : "+" + o);
  }

  Engine.prototype.goal = function (groupList, byHead) {
    const groupOf = new Map();
    groupList.forEach((g, i) => {
      for (const k of g.keys) groupOf.set(k, i);
    });
    this.demand = { groups: groupList, groupOf: groupOf, byHead: byHead, done: new Map(), current: -1, pending: null, grew: false };
  };

  // Makes sure every fact of `key` with these known values is there (s, o:
  // a value, or undefined where it is not known).
  Engine.prototype.need = function (key, s, o) {
    const D = this.demand;
    if (!D) return;
    const g = D.groupOf.get(key);
    if (g === undefined || D.groups[g].negative) return; // not derived, or not evaluated at all
    s = s === undefined ? undefined : String(s);
    o = o === undefined ? undefined : String(o);
    const done = D.done.get(key);
    if (done && (done.has(demandKey(undefined, undefined)) || done.has(demandKey(s, o)) ||
        (s !== undefined && done.has(demandKey(s, undefined))) || (o !== undefined && done.has(demandKey(undefined, o))))) return;
    const k = demandKey(s, o);
    if (g === D.current) {
      let m = D.pending.get(key);
      if (!m) D.pending.set(key, (m = new Map()));
      if (!m.has(k)) {
        m.set(k, { s: s, o: o });
        D.grew = true;
      }
      return;
    }
    this.answer(g, key, k, { s: s, o: o });
  };

  // Runs group g for a demand on `key`, and for every demand of the group it
  // leads to, until nothing new comes.
  Engine.prototype.answer = function (g, key, k, w0) {
    const D = this.demand;
    const saved = [D.current, D.pending, D.grew];
    D.current = g;
    D.pending = new Map([[key, new Map([[k, w0]])]]);
    const self = this;
    try {
      for (;;) {
        D.grew = false;
        const fresh = new Map();
        for (const [hk, demands] of Array.from(D.pending)) {
          for (const w of Array.from(demands.values())) {
            for (const r of D.byHead.get(hk) || []) {
              const b = new Array(r.nvars);
              if (w.s !== undefined && bindT(r.head.s, w.s, b) === 0) continue;
              if (w.o !== undefined && bindT(r.head.o, w.o, b) === 0) continue;
              this.solve(r.replan(w.s !== undefined, w.o !== undefined), 0, b, function () {
                const a = String(val(r.head.s, b));
                const c = String(val(r.head.o, b));
                if (self.rel(hk).has(a, c)) return false;
                let R = fresh.get(hk);
                if (!R) fresh.set(hk, (R = new Rel()));
                if (R.add(a, c) && ++self.facts > MAX_FACTS) {
                  throw new Error("more than " + MAX_FACTS + " derived facts; check the derivations of " +
                    Array.from(D.groups[g].keys).join(", "));
                }
                return false;
              }, -1, null);
            }
          }
        }
        const n = this.merge(fresh);
        if (!n && !D.grew) break;
      }
      for (const [hk, demands] of D.pending) {
        let d = D.done.get(hk);
        if (!d) D.done.set(hk, (d = new Set()));
        for (const dk of demands.keys()) d.add(dk);
      }
    } finally {
      D.current = saved[0];
      D.pending = saved[1];
      D.grew = saved[2];
    }
  };

  // Every relation a rule reads, and whether it reads it under not or count.
  function deps(plan, neg, f) {
    for (const l of plan) {
      if (l.op === "rel" || l.op === "chainself") f(l.key, neg);
      else if (l.op === "not") deps([l.inner], true, f);
      else if (l.op === "cmp") {
        for (const side of [l.left, l.right]) if (side.count) deps(side.plan, true, f);
      }
    }
  }

  // Groups of derived relations that depend on each other, in an order in
  // which each group comes after the groups it reads (Tarjan's algorithm).
  function groups(rules) {
    const edges = new Map();
    for (const r of rules) {
      if (!edges.has(r.head.key)) edges.set(r.head.key, []);
    }
    for (const r of rules) {
      const list = edges.get(r.head.key);
      deps(r.plan, false, function (key, neg) {
        if (edges.has(key)) list.push({ to: key, neg: neg });
      });
    }
    const index = new Map();
    const low = new Map();
    const stack = [];
    const onStack = new Set();
    const out = [];
    let counter = 0;
    function visit(v) {
      index.set(v, counter);
      low.set(v, counter);
      counter++;
      stack.push(v);
      onStack.add(v);
      for (const e of edges.get(v)) {
        if (!index.has(e.to)) {
          visit(e.to);
          low.set(v, Math.min(low.get(v), low.get(e.to)));
        } else if (onStack.has(e.to)) {
          low.set(v, Math.min(low.get(v), index.get(e.to)));
        }
      }
      if (low.get(v) === index.get(v)) {
        const group = new Set();
        let w;
        do {
          w = stack.pop();
          onStack.delete(w);
          group.add(w);
        } while (w !== v);
        let negative = false;
        for (const k of group) for (const e of edges.get(k)) if (e.neg && group.has(e.to)) negative = true;
        out.push({ keys: group, negative: negative });
      }
    }
    for (const v of edges.keys()) if (!index.has(v)) visit(v);
    return out;
  }

  // Semi-naive evaluation of one group: after the first round, a rule runs
  // again only with one of its recursive conditions reading the facts that are
  // new since the round before.
  Engine.prototype.runGroup = function (rules, keys) {
    const self = this;
    const add = function (D, key, a, b) {
      a = String(a);
      b = String(b);
      if (self.rel(key).has(a, b)) return;
      let R = D.get(key);
      if (!R) D.set(key, (R = new Rel()));
      if (R.add(a, b) && ++self.facts > MAX_FACTS) {
        throw new Error("more than " + MAX_FACTS + " derived facts; check the derivations of " +
          Array.from(keys).join(", "));
      }
    };
    const merge = (D) => self.merge(D);
    for (const r of rules) {
      r.recursive = [];
      r.plan.forEach((l, k) => {
        if ((l.op === "rel" || l.op === "chainself") && keys.has(l.key)) r.recursive.push(k);
      });
    }
    let delta = new Map();
    for (const r of rules) {
      const b = new Array(r.nvars);
      this.solve(r.plan, 0, b, function () {
        add(delta, r.head.key, val(r.head.s, b), val(r.head.o, b));
        return false;
      }, -1, null);
    }
    merge(delta);
    while (delta.size) {
      const fresh = new Map();
      for (const r of rules) {
        for (const k of r.recursive) {
          if (!delta.has(r.plan[k].key)) continue;
          const b = new Array(r.nvars);
          this.solve(r.plan, 0, b, function () {
            add(fresh, r.head.key, val(r.head.s, b), val(r.head.o, b));
            return false;
          }, k, delta);
        }
      }
      merge(fresh);
      delta = fresh;
    }
  };

  // ---- the whole run ----------------------------------------------------------------------

  // --- Self, for the rule checker ---------------------------------------------

  // Whether the variable `name` occurs anywhere in a condition (also under not
  // and inside count).
  function usesVar(x, name) {
    if (!x || typeof x !== "object") return false;
    if (Array.isArray(x)) return x.some((y) => usesVar(y, name));
    if ((x.type === "var" || x.type === "count") && x.v === name) return true;
    for (const k in x) if (k !== "pos" && usesVar(x[k], name)) return true;
    return false;
  }

  // The body of a constraint checked for one element: `Self = #id` in front,
  // if the body uses Self (js/run.js). Without Self it stays as it is.
  function withSelf(body, self, pos) {
    if (self === null || self === undefined || !usesVar(body, "Self")) return body;
    const is = {
      kind: "cmp", op: "=", pos: pos,
      left: { type: "var", v: "Self", pos: pos },
      right: { type: "const", id: self, pos: pos },
    };
    return [is].concat(body);
  }

  // For "check all" (opts.check, mode "all"): Self runs over every element
  // (a node, a link or a rule), as when every element is checked by itself;
  // and a constraint of a rule that is not general holds only where the rule
  // is in scope: `#rule <in_scope_of> Self` in front. The guard is put last,
  // so that the conditions bind Self first and the guard only tests it.
  function guardSelf(body, ruleId, scopeNode, pos) {
    const self = { type: "var", v: "Self", pos: pos };
    const scoped = ruleId ? [{
      kind: "triple", link: null, pos: pos,
      s: { type: "const", id: ruleId, pos: pos }, d: { type: "const", id: scopeNode, pos: pos }, o: self,
    }] : [];
    return scoped.concat(body, [{ kind: "unary", fn: "element", arg: self, pos: pos }]);
  }

  // --- the whole run -----------------------------------------------------------

  // sources: [{ i, text }], the rules to run.
  // query:   the text of a logic query, or null.
  // self:    the id of the element being checked (js/run.js), or nothing:
  //          every constraint that uses the variable Self gets `Self = #id`
  //          put in front, so that it looks only around that element. In a
  //          derivation Self stays an ordinary variable, so that scope rules
  //          can follow it along the graph. As Mycelium's Hypha.
  // opts:    optional extras, as Mycelium's Hypha:
  //          about:   an id: every derived fact (not written down) with this
  //                   element at either end, in result.facts;
  //          explain: [[relation node id, element 1, element 2], …]: why each
  //                   of these facts holds, in result.why (null where it does
  //                   not hold);
  //          checks:  false: the constraints are compiled (mistakes in them are
  //                   reported) but not run, for a caller that only asks (the
  //                   scope engine);
  //          check:   for the rule checker (js/run.js; SPEC-hypha.md 9.2, 12):
  //                   { mode, scopeNode, ruleOf }, ruleOf: Map(source → rule
  //                   id) for the sources that are not general rules. A
  //                   constraint without Self there is a mistake and does not
  //                   run. mode "all": Self free, guarded (guardSelf);
  //                   "element": Self = self, as before; "one": Self = self,
  //                   and a constraint without Self (of a general rule) does
  //                   not run: it runs only in "check all" (card.skipped);
  //          goal:    true: goal-directed (SPEC-hypha.md 10.2): nothing is
  //                   derived in advance; the constraints, the query and the
  //                   extras derive what they need. The answers are the same;
  //                   a derive's count is then only what was needed.
  // Returns { cards: Map(i -> result), query: result or null, facts, why }.
  function evaluate(c, sources, query, self, opts) {
    const ctx = new Context(c);
    const idx = M.index(c);
    const label = (v) => (typeof v === "string" && idx.has(v) ? M.label(idx, v) : String(v));
    const cards = new Map();
    const parsed = [];

    for (const src of sources) {
      const res = { errors: [], derives: [], reports: [], constraints: 0, skipped: 0, truncated: false };
      cards.set(src.i, res);
      try {
        parsed.push({ res: res, i: src.i, stmts: parseProgram(src.text) });
      } catch (e) {
        res.errors.push(at(e.pos) + e.message);
      }
    }

    // First the names of everything derived, so that bodies can use them.
    for (const p of parsed) {
      for (const st of p.stmts) {
        if (st.kind !== "derive") continue;
        try {
          st.key = ctx.key(st.head.d);
          ctx.derived.add(st.key);
        } catch (e) {
          st.bad = true;
          p.res.errors.push(at(e.pos) + e.message);
        }
      }
    }

    const rules = [];
    const checks = [];
    for (const p of parsed) {
      const derives = new Set();
      for (const st of p.stmts) {
        if (st.bad) continue;
        try {
          if (st.kind === "derive") {
            const r = compileDerive(ctx, st);
            r.res = p.res;
            r.src = p.i;
            rules.push(r);
            derives.add(st.key);
          } else {
            const chk = opts && opts.check;
            const usesSelf = usesVar(st.body, "Self");
            const ruleId = chk && chk.ruleOf ? chk.ruleOf.get(p.i) : undefined;
            if (chk && !usesSelf && ruleId !== undefined) {
              p.res.errors.push(at(st.pos) + "a constraint without Self must be in a general rule");
              continue;
            }
            let body = withSelf(st.body, self, st.pos);
            if (chk && chk.mode === "all" && usesSelf) body = guardSelf(body, ruleId, chk.scopeNode, st.pos);
            const k = compileCheck(ctx, body, st.message, st.pos);
            p.res.constraints++;
            if (chk && !usesSelf && chk.mode === "one") {
              p.res.skipped++; // runs only in "check all"
              continue;
            }
            k.res = p.res;
            k.severity = st.severity;
            checks.push(k);
          }
        } catch (e) {
          p.res.errors.push(at(e.pos || st.pos) + e.message);
        }
      }
      p.derives = derives;
    }

    let compiledQuery = null;
    let queryError = null;
    if (query !== null && query !== undefined && query.trim() !== "") {
      try {
        compiledQuery = compileCheck(ctx, parseQuery(query), null, null);
      } catch (e) {
        queryError = at(e.pos) + e.message;
      }
    }

    const engine = new Engine(c);
    const all = rules.concat(ctx.synthetic);
    const byHead = new Map();
    for (const r of all) push(byHead, r.head.key, r);
    const goal = !!(opts && opts.goal);
    const groupList = groups(all);
    if (goal) engine.goal(groupList, byHead);
    for (const g of groupList) {
      const members = [];
      for (const key of g.keys) for (const r of byHead.get(key)) members.push(r);
      const blame = (message) => {
        const seen = new Set();
        for (const r of members) {
          if (r.res && !seen.has(r.res)) {
            seen.add(r.res);
            r.res.errors.push(at(r.pos) + message);
          }
        }
      };
      if (g.negative) {
        blame(Array.from(g.keys).map((k) => ctx.keyLabel(k)).join(", ") +
          " depends on its own negation or count; these derivations were not evaluated");
        continue;
      }
      if (goal) continue; // derived when needed
      try {
        engine.runGroup(members, g.keys);
      } catch (e) {
        blame(e.message);
      }
    }

    for (const p of parsed) {
      for (const key of p.derives) {
        p.res.derives.push({ name: ctx.keyLabel(key), ref: ctx.keyRef(key), count: engine.rel(key).pairs.length });
      }
    }

    for (const k of opts && opts.checks === false ? [] : checks) {
      const seen = new Set();
      const b = new Array(k.nvars);
      try {
        engine.solve(k.plan, 0, b, function () {
          const values = k.report.map((r) => b[r[1]]);
          const key = JSON.stringify(values);
          if (seen.has(key)) return false;
          seen.add(key);
          if (k.res.reports.length >= MAX_REPORTS) {
            k.res.truncated = true;
            return true;
          }
          const named = k.report.map((r, j) => [r[0], values[j]]);
          const byName = new Map(named);
          const message = k.message
            ? k.message.replace(PLACEHOLDER, (m, name) => label(byName.get(name)))
            : "violated: " + named.map((p) => p[0] + " = " + label(p[1])).join(", ");
          k.res.reports.push({ severity: k.severity, message: message, values: named, line: k.pos.line });
          return false;
        }, -1, null);
      } catch (e) {
        k.res.errors.push(at(k.pos) + e.message);
      }
    }

    let q = null;
    if (queryError) {
      q = { error: queryError };
    } else if (compiledQuery) {
      const rows = [];
      const seen = new Set();
      const b = new Array(compiledQuery.nvars);
      let truncated = false;
      try {
      engine.solve(compiledQuery.plan, 0, b, function () {
        const row = compiledQuery.report.map((r) => b[r[1]]);
        const key = JSON.stringify(row);
        if (seen.has(key)) return false;
        seen.add(key);
        if (rows.length >= MAX_REPORTS) {
          truncated = true;
          return true;
        }
        rows.push(row);
        return false;
      }, -1, null);
      } catch (e) {
        q = { error: e.message };
      }
      if (!q) q = { columns: compiledQuery.report.map((r) => r[0]), rows: rows, truncated: truncated };
    }

    const extras = explainer(engine, ctx, byHead, label);
    let facts = [];
    let factsTruncated = false;
    if (opts && opts.about !== undefined && opts.about !== null) {
      const all = extras.about(String(opts.about));
      factsTruncated = all.length > MAX_REPORTS;
      facts = all.slice(0, MAX_REPORTS);
    }
    const why = opts && opts.explain ? opts.explain.map((e) => extras.explain(e[0], e[1], e[2])) : [];

    return { cards: cards, query: q, facts: facts, factsTruncated: factsTruncated, why: why };
  }

  // ---- why a derived fact holds -----------------------------------------------------------
  //
  // A step is { kind: "fact", s, rel, relId, o, written, source, line,
  // children, cut } or { kind: "test", text }. A derived fact is explained by
  // one derivation that gives it: the rule's conditions, with the values
  // that made them true (source: the rule's source, -1 for chain(…); line:
  // the derive's line). Each condition that is itself a derived fact is
  // explained in turn, down to written links. Only facts derived in an
  // earlier round may explain a fact, so an explanation never goes in a
  // circle. It stops after MAX_STEPS steps or MAX_DEPTH levels (cut: true).
  function explainer(engine, ctx, byHead, label) {
    const relId = (key) => (key[0] === "@" ? key.slice(1) : "");
    const show = (v) => (v === undefined ? "_" : label(v));
    const relLabel = (lit) => {
      const l = ctx.keyLabel(lit.key);
      return lit.op === "chainself" ? "chain_or_self(" + l.slice("chain(".length) : l;
    };
    const rankOf = (key, a, b) => {
      const R = engine.rels.get(key);
      return R ? R.rank.get(a + SEP + b) : undefined;
    };
    const exprText = (e, b) => {
      if (e.num !== undefined) return String(e.num);
      if (e.str !== undefined) return JSON.stringify(e.str);
      if (e.fn) return e.fn + "(" + show(val(e.arg, b)) + ")";
      if (e.count) return "count(…)";
      return show(val(e, b));
    };
    const litText = (lit, b) => {
      if (lit.op === "gen" || lit.op === "filter") return lit.fn + "(" + show(val(lit.a, b)) + ")";
      const s = show(val(lit.s, b));
      const o = show(val(lit.o, b));
      if (lit.op === "rel" || lit.op === "chainself") return s + " " + relLabel(lit) + " " + o;
      const d = lit.desc !== undefined ? lit.desc : val(lit.d, b);
      return s + " " + (lit.op === "base" ? "explicit(" + show(d) + ")" : show(d)) + " " + o;
    };
    // One condition of a derivation, with the values it was met with.
    const describe = (lit, b, r) => {
      switch (lit.op) {
        case "rel":
        case "chainself": {
          const x = String(val(lit.s, b));
          const y = String(val(lit.o, b));
          if (lit.op === "chainself" && x === y) return { kind: "test", text: litText(lit, b) + ": the element itself" };
          return { kind: "fact", s: x, rel: relLabel(lit), relId: relId(lit.key), o: y, key: lit.key };
        }
        case "base":
        case "any": {
          const d = String(lit.desc !== undefined ? lit.desc : val(lit.d, b));
          return { kind: "fact", s: String(val(lit.s, b)), rel: label(d), relId: d, o: String(val(lit.o, b)), written: true };
        }
        case "gen":
        case "filter":
          return { kind: "test", text: litText(lit, b) };
        case "not":
          return { kind: "test", text: "not " + litText(lit.inner, b) };
        case "cmp":
          if (lit.assign !== undefined) return { kind: "test", text: r.names[lit.assign] + " = " + show(b[lit.assign]) };
          return { kind: "test", text: exprText(lit.left, b) + " " + lit.cmp + " " + exprText(lit.right, b) };
      }
      return { kind: "test", text: "" };
    };
    const fact = (key, lit, a, b) => ({
      kind: "fact", s: a, rel: lit ? lit.rel : ctx.keyLabel(key), relId: relId(key), o: b,
      written: true, source: -1, line: 0, children: [], cut: false,
    });
    function explainKey(key, a, b, rel, depth, budget) {
      const R = engine.rels.get(key);
      if (!R || !R.has(a, b)) return null;
      budget.n++;
      const step = fact(key, rel ? { rel: rel } : null, a, b);
      const rank = R.rank.get(a + SEP + b);
      if (rank === undefined) return step; // written down
      step.written = false;
      if (depth >= MAX_DEPTH || budget.n >= MAX_STEPS) {
        step.cut = true;
        return step;
      }
      for (const r of byHead.get(key) || []) {
        const bb = new Array(r.nvars);
        if (bindT(r.head.s, a, bb) === 0 || bindT(r.head.o, b, bb) === 0) continue;
        // Of the ways this derive gives the fact, the one whose conditions
        // sort first, so that the explanation does not depend on the order
        // the links are stored in (as Mycelium's); at most MAX_WAYS are looked at.
        let found = null;
        let foundKey = null;
        let ways = 0;
        engine.solve(r.plan, 0, bb, function () {
          for (const lit of r.plan) {
            if (lit.op !== "rel" && lit.op !== "chainself") continue;
            const x = String(val(lit.s, bb));
            const y = String(val(lit.o, bb));
            if (lit.op === "chainself" && x === y) continue;
            const rk = rankOf(lit.key, x, y);
            if (rk !== undefined && rk >= rank) return false;
          }
          const ds = r.plan.map((lit) => describe(lit, bb, r));
          const k = ds.map((d) => (d.kind === "fact" ? d.s + SEP + d.rel + SEP + d.o : d.text)).join("\u0002");
          if (foundKey === null || k < foundKey) {
            found = ds;
            foundKey = k;
          }
          return ++ways >= MAX_WAYS;
        }, -1, null);
        if (!found) continue;
        step.source = r.src === undefined ? -1 : r.src;
        step.line = r.pos ? r.pos.line : 0;
        for (const d of found) {
          if (budget.n >= MAX_STEPS) {
            step.cut = true;
            break;
          }
          if (d.kind === "fact" && d.key) {
            step.children.push(explainKey(d.key, d.s, d.o, d.rel, depth + 1, budget) || fact(d.key, d, d.s, d.o));
          } else if (d.kind === "fact") {
            budget.n++;
            step.children.push(fact("@" + d.relId, d, d.s, d.o));
          } else {
            budget.n++;
            step.children.push(d);
          }
        }
        return step;
      }
      return step;
    }
    return {
      // Every derived fact with the element at either end, except the facts
      // of chain(…), which only help to write a chain in place. Sorted by
      // relation, then element 1, then element 2.
      about(id) {
        const out = [];
        if (engine.demand) {
          for (const key of engine.demand.groupOf.keys()) {
            if (key.startsWith("chain:")) continue;
            engine.need(key, id, undefined);
            engine.need(key, undefined, id);
          }
        }
        for (const [key, R] of engine.rels) {
          if (key.startsWith("chain:")) continue;
          for (const k of R.rank.keys()) {
            const [a, b] = k.split(SEP);
            if (a === id || b === id) out.push({ s: a, rel: ctx.keyLabel(key), relId: relId(key), o: b });
          }
        }
        const cmp = (x, y) => (x < y ? -1 : x > y ? 1 : 0);
        out.sort((x, y) => cmp(x.rel, y.rel) || cmp(x.s, y.s) || cmp(x.o, y.o));
        return out;
      },
      explain(relNode, a, b) {
        engine.need("@" + relNode, String(a), String(b));
        return explainKey("@" + relNode, String(a), String(b), null, 0, { n: 0 });
      },
    };
  }

  // ---- rules stored with ids, shown with names (SPEC-hypha.md 7.1) -------------------
  //
  // A rule's text is stored with every node it names written as #id, and the
  // editor shows each such #id as the node's string. Only names and ids are
  // touched: variables, keywords, the built-ins (a name followed by "("),
  // texts in quotes and comments stay as written. A text that cannot be read
  // into tokens stays as it is (Hypha reports the mistake).

  // The names and ids of a text, with where each starts and ends.
  function namesAndIds(text) {
    let tokens;
    try {
      tokens = tokenize(text);
    } catch (e) {
      return null;
    }
    const lineStart = [0];
    for (let i = 0; i < text.length; i++) if (text[i] === "\n") lineStart.push(i + 1);
    const out = [];
    for (let k = 0; k < tokens.length; k++) {
      const tok = tokens[k];
      if (tok.t !== "name" && tok.t !== "id") continue;
      const next = tokens[k + 1];
      if (tok.t === "name" && tok.bare && next && next.t === "op" && next.v === "(") continue; // a built-in
      const start = lineStart[tok.pos.line - 1] + tok.pos.col - 1;
      const length = tok.t === "id" ? tok.v.length + 1 : tok.bare ? tok.v.length : tok.v.length + 2;
      out.push({ tok: tok, start: start, end: start + length });
    }
    return out;
  }

  function replaced(text, edits) {
    let out = "";
    let at = 0;
    for (const e of edits) {
      out += text.slice(at, e.start) + e.with;
      at = e.end;
    }
    return out + text.slice(at);
  }

  function nodesByString(nodes) {
    const by = new Map();
    for (const n of nodes) {
      const list = by.get(n.string);
      if (list) list.push(n.id);
      else by.set(n.string, [n.id]);
    }
    return by;
  }

  // For storing: each name that exactly one node has becomes that node's #id.
  // A name that several nodes have becomes the #id chosen for it, if
  // `chosen` (name -> id) names one of them (the editor asked which one is
  // meant); else it stays, and is listed in `ambiguous` (Hypha reports it,
  // with the ids to choose from). A name no node has stays (a relation the
  // rules derive, or a mistake Hypha reports).
  function toIds(text, nodes, chosen) {
    const found = namesAndIds(text);
    if (!found) return { text: text, ambiguous: [] };
    const by = nodesByString(nodes);
    const edits = [];
    const ambiguous = [];
    for (const f of found) {
      if (f.tok.t !== "name") continue;
      const hits = by.get(f.tok.v) || [];
      const pick = chosen && Object.prototype.hasOwnProperty.call(chosen, f.tok.v) ? chosen[f.tok.v] : null;
      if (hits.length === 1) edits.push({ start: f.start, end: f.end, with: "#" + hits[0] });
      else if (hits.length > 1 && hits.includes(pick)) edits.push({ start: f.start, end: f.end, with: "#" + pick });
      else if (hits.length > 1 && !ambiguous.includes(f.tok.v)) ambiguous.push(f.tok.v);
    }
    return { text: replaced(text, edits), ambiguous: ambiguous };
  }

  // For showing: each #id of a node whose string no other node has becomes
  // that string, written so that it reads back as the same name. Every other
  // #id stays (a link, a rule, an id that names nothing, a string two nodes
  // share, or one that cannot be written as a name).
  function toNames(text, nodes) {
    const found = namesAndIds(text);
    if (!found) return text;
    const by = nodesByString(nodes);
    const byId = new Map(nodes.map((n) => [n.id, n.string]));
    const edits = [];
    for (const f of found) {
      if (f.tok.t !== "id" || !byId.has(f.tok.v)) continue;
      const name = byId.get(f.tok.v);
      if (name === "" || /[`\n\r]/.test(name) || by.get(name).length !== 1) continue;
      edits.push({ start: f.start, end: f.end, with: nameRef(name) });
    }
    return replaced(text, edits);
  }

  Lab.hypha = { evaluate, parseProgram, parseQuery, tokenize, nameRef, toIds, toNames };
})((globalThis.Lab = globalThis.Lab || {}));
