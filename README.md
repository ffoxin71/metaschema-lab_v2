# Metaschema Lab

A page for trying out metaschemas for Mycelium. It stores Mycelium's three
building blocks and nothing else:

```
nodes(id, string)
links(id, element1, descriptor, element2)
rules(id, name, text)
```

Since 1 December 2026 the lab follows Mycelium's decisions: every element has
a fixed id, rules are elements (a link can name a rule), every rule runs, and
the scope engine is Mycelium's. A candidate can be imported into Mycelium
("Import from lab"). The tool attaches no meaning to the rows. What `instance_of` means, whether a
descriptor has to be a node, whether a class exists at all: none of that is
built in. A metaschema is tried out by entering nodes and links and by writing
**rules** that say what must hold.

## Start

Open `index.html` in a browser. There is nothing to install and nothing to
build, and no server is needed.

The first start shows the floor with its document example (the metaschema
as it stands, `SPEC-metaschema.md` 1.8). `New…` in the top bar starts an empty
candidate.

## The page

| part | what it does |
| --- | --- |
| **nodes**, **links** (left) | The two tables. Type into the last row and press Enter to add a row. A field is saved when you leave it. |
| **graph** (middle) | A node is a box. A link is a dot with a line from element1 and an arrow to element2, labelled with its descriptor. Because a link has a dot of its own, a link can connect links. A rule that a link names is drawn as a dashed tag. |
| **selection** (middle, below) | What the selected id is (a node, a link or a rule), and which links name it as element1, descriptor or element2. |
| **rules** (right) | Rules in Hypha. They run again while you type. The id at the left of a rule selects the rule. |
| **query** (right) | A query in Hypha, to look at the data and at what derivations produce. Not saved with the candidate. |
| **scope** (right) | The rules in the scope of the selected element, each with "why in scope", and the derived facts about the element (see below). |
| **Hypha** (right) | Every building block of Hypha, with examples. |
| **notes** (right) | Free text, saved with the candidate. |

Things worth knowing:

- In a link field you can type an id, the string of a node, the name of a
  rule, or the end of an id as the tables show it (at least 4 characters). If
  exactly one node has that string, its id is filled in; if no node has it and
  exactly one rule has that name, the rule's id; else, if exactly one id ends
  with it, that id.
- Every new node, link and rule gets a **permanent id** by itself: a UUIDv7, the
  same kind of id Mycelium makes, so that a candidate can be imported into
  Mycelium with its ids, and imported again without making everything twice.
  An id is never typed and never changes, as in Mycelium. The tables show the
  last 8 characters of an id (its start is the time it was made, nearly the
  same for ids made together); the whole id is in the tooltip.
- No id is written in the lab's code. The ids of the three scope nodes are
  named in the candidate file, in `scopeNodes` (the candidate's
  configuration, as Mycelium's `.mycelium/settings.json`); the scope tab shows
  them. To change them, save the file, edit the ids, and open it again.
- Deleting a row deletes only that row. Links that named it keep the id, and a
  rule can report them.
- Undo and Redo cover nodes and links. Text fields have the browser's own undo.
- The page keeps its state in the browser, so a reload loses nothing. To put a
  candidate under version control, save it as a file.

## Rules

Every rule is written in Hypha, the language described below. A rule can hold any number
of statements: derivations, which say what follows from the stored links, and
constraints, which report errors and warnings with a message. Rules cannot be
switched off, as in Mycelium.

**The rule checker works as Mycelium's** (FF, 1 December; how it is done,
15 to 17 December): every element (node, link and rule) is checked against
the general rules (those linked to `general_rules`) and the rules in the
element's scope (see below), and nothing else. In a constraint, the variable
`Self` is the element being checked: a rule attached to the class `file`,
written `warn not Self title _ "{Self} has no title"`, checks `file`, each
subclass and each instance that the scope rules give it to. In a derivation
`Self` is an ordinary variable. A rule that is in no element's scope does
not run (its card says so), and without the three scope nodes nothing runs.

The rules run again while you type: **check all** derives once, then checks
(every rule once over the whole graph, each constraint once with `Self`
running over every element, a rule that is not general only where it is in
scope). A constraint without `Self` runs once, and must be in a general
rule; in another rule it is a mistake (17 December). In the scope tab,
**Check this element** runs the rules of the selected element only, with
`Self` = the element, derived from the element upward (a constraint without
`Self` runs only in check all). Derivations from every rule can be used in
the query tab. Click a name after "derives" to see its facts. Rules only
report; they never change the data.

**Rules are stored with ids, shown with names** (FF, 16 December; built 18
December; Mycelium's `docs/SPEC-hypha.md` 7.1). A rule's text, as the file
holds it, names every node by `#id`; its card shows each such `#id` as the
node's current string, and what you type is stored with each name that
exactly one node has turned into its `#id`. So renaming a node breaks no
rule, and the cards show the new name at once. For a name that several
nodes have, the card asks which one is meant, with a button for each (its
short id and its first links); a click stores that node's `#id`. Until then
the name stays a name, and the checker reports it with the ids to choose
from. A string that several nodes share is shown as `#id`. Variables, keywords, the
built-ins, texts in quotes and comments are never touched. Hypha still reads
names, so an older file still runs; `node tools/ids-in-rules.js <file>…`
stores its rules with ids as the card would.

Rules are never written in SQL. SQL may later be a translation of the rule
language, so that a database does the work, but the rules themselves, and
everything stored about them, are in Hypha.

Selecting a node, a link or a rule shows, under the drawing, every report of a
rule that is about it.

The query tab asks the graph in Hypha, with the same conditions
rules use, for example `X instance_of C`. Every way to meet them is one row. It
is the place to try conditions before they become a rule, and to see what a
derivation produces.

## Rules in the graph, and their scope

Rules are elements, as in Mycelium: they share the id space with nodes and
links, a link can name a rule by its id (for example `file has_rule <rule>`),
`rule(X)` in Hypha holds for a rule, and a rule is labelled by its name.

The scope tab is Mycelium's scope engine (`js/scope.js`, written again from
Mycelium's `agent/src/scope.cpp`). It works with three nodes, by the ids the
candidate file names in `scopeNodes` (`inScopeOf`, `readFor`, `generalRules`):

| node | means |
| --- | --- |
| `in_scope_of` | `R in_scope_of X`: rule R is in the scope of X, it concerns X |
| `read_for` | `R read_for X`: while collecting for X, read the text of rule R too |
| `general_rules` | a rule linked to it (in either direction, with any descriptor) is a **general rule** |

What scope means is said by scope rules, which are ordinary rules. To collect
for the selected element, the engine reads every general rule; asks which
rules are to be read for the element (`R read_for X`) and reads them too,
round by round, until nothing new comes (at most 50 rounds); then asks
`R in_scope_of X`. The tab shows the rules in scope, with what they report
about the element, and every rule read on the way, with its round. In the
floor, the general rule "scope" says what scope means:

```
derive  R in_scope_of Self  if  Self has_rule R
derive  R in_scope_of Self  if  Self subclass_of P  and  R in_scope_of P
derive  R in_scope_of Self  if  Self D _  and  D has_rule R
derive  R in_scope_of Self  if  _ D Self  and  D has_rule R
derive  R in_scope_of Self  if  Self chain(instance_of) C  and  C has_instance_rule R
derive  R in_scope_of Self  if  Self instance_of C  and  C has_attribute _
                               and  has_attribute has_rule R
```

A rule attached to an element (`has_rule`) is in its scope and in the scope
of its subclasses; a rule attached to a descriptor (`cites has_rule …`) is
also in the scope of both ends of each of its links, and by convention holds
only derives (18 December); a rule attached with `has_instance_rule` is in the scope of
every instance at every level below; the rules of attributes reach every
element whose classes have attributes.

The rule checker uses this: for each element it runs the general rules and
the rules in scope.

Under each rule in scope, **why in scope** shows the facts that put it
there: the fact `R in_scope_of X`, the derive that gives it (its rule and
line), and that derive's conditions with their values; a condition that is
itself derived is explained in turn, down to the written links. Below the
rules, **derived facts about it** lists every fact the derivations give with
the element at either end, but not the written-down links. Both come from
Hypha (`evaluate(c, sources, query, self, { about, explain })`) and are the
same as in Mycelium's Scope section (17 December). The tab computes all of
it goal-directed (`{ goal: true }`, 17 December): Hypha derives only what the
questions about the selected element need, walking up from it, instead of
deriving everything first; the answers are the same.

## Hypha, the language of rules and queries

```
-- the chain of superclasses
derive  A below C          if  A chain(subclass) C

-- an instance of a class is an instance of every class above it
derive  X instance_of C    if  X instance D  and  D chain_or_self(subclass) C

forbid  C below C
        "{C} is below itself"

forbid  X instance _  and  N = count(L where L: X instance _)  and  N > 1
        "{X} has {N} classes; one is allowed"

warn    node(X)  and  not X instance _
        "{X} has no class"
```

### All building blocks

**Statements**

| written | means |
| --- | --- |
| `derive A rel B if …` | a derivation: `A rel B` holds whenever the conditions hold. Computed, never stored. Several `derive` with the same name in the middle mean "or". |
| `forbid … "message"` | a constraint: every way to meet the conditions is reported as an error. The message is optional. |
| `warn … "message"` | the same, reported as a warning |
| `-- text` | a comment, up to the end of the line |

**Conditions**

| written | means |
| --- | --- |
| `X d Y` | a link with descriptor `d` from `X` (element 1) to `Y` (element 2): a stored link, or a fact derived for `d` |
| `L: X d Y` | the same, and `L` is the link itself; only for stored links (for a name that is also derived: `L: X explicit(d) Y`) |
| `X explicit(d) Y` | only the links someone wrote down with descriptor `d`, not the facts derived for `d` (16 December); `d` must be a node |
| `X D Y` | with a variable (or `_`) in the middle: any stored link, `D` is its descriptor |
| `X chain(d) Y` | one or more `d` steps lead from `X` to `Y` |
| `X chain_or_self(d) Y` | zero or more steps: the same, or `X` and `Y` are the same element |
| `node(X)`, `link(X)`, `rule(X)` | `X` is a node / a link / a rule |
| `is_number(X)` | the string of node `X` is a number |
| `is_date(X)` | the string of node `X` is a date written YYYYMMDD that exists in the calendar (17 December) |
| `A and B` | both hold; the order does not matter |
| `not …` | the condition after it does not hold |
| `=`, `!=`, `<`, `>`, `<=`, `>=` | comparisons; `N = …` with a variable that has no value yet gives it the value on the right |

**Values**

| written | means |
| --- | --- |
| `count(L where …)` | how many different `L` meet the conditions after `where`; variables that also occur outside keep their value inside |
| `as_number(X)` | the string of node `X`, read as a number |
| `string(X)` | the string of node `X` |
| `3`, `"text"` | a number, a text |

**Names**

| written | means |
| --- | --- |
| `X`, `Class` | a variable: starts with a capital letter |
| `_` | anything; never reported; each `_` is a variable of its own |
| `file` | the node whose string is `file`; in the middle of a condition it is the descriptor. If no node has this string, it must be the name of a derivation. |
| `` `attribute's class` `` | a node whose string has spaces or other characters, or starts with a capital letter |
| `#n12` | the element with this id, whatever its string |
| `{X}` in a message | the value of `X`, shown by its label: a node by its string, a rule by its name, a link as "element1 descriptor element2", an id that stands for itself by its last 8 characters (as in Mycelium) |

### What a rule may not do

- Every variable in the conclusion of a `derive`, in a comparison, under `not`
  or in `is_number` or `is_date` must get its value from a link, `node(…)`, `link(…)`,
  `rule(…)` or `N = …`. A variable that occurs only under one `not` means "any".
- A derivation may use itself (recursion), but not under `not` or `count`.
- Evaluation always finishes: derivations combine elements that exist and
  never create new ones.
- Names refer to node strings. Renaming a node breaks the rules that use its
  old name; they then report it. A name that two nodes share has to be written
  as `#id`.

### How it is evaluated

`js/hypha.js` parses the text, turns names into ids, and orders the conditions
of each statement so that every variable has a value before a condition needs
it. Derivations are then computed bottom-up, one group of mutually recursive
derivations at a time, until nothing new follows (semi-naive evaluation). Then
every constraint runs once. For the sizes of a test candidate that is fast;
the translation into SQL from the design notes is a later step.

## A candidate file

`Save` writes one JSON file. It is laid out so that a diff stays small: one
node, one link and one line of a rule per line of the file.

```json
{
  "format": 4,
  "name": "example",
  "notes": ["one line of the notes"],
  "scopeNodes": {
    "inScopeOf": "<id of the node rules name in_scope_of>",
    "readFor": "<id of the node rules name read_for>",
    "generalRules": "<id of the node rules name general_rules>"
  },
  "nodes": [
    ["01a23355-3d82-76bc-93bc-cef27a91a1f1", "is_instance"],
    ["01a23355-3d91-7362-b603-3d1484084e03", "Soliton paper"]
  ],
  "links": [
    ["01a23355-3d9f-7259-8644-23b22f647cdd", "01a23355-3d91-7362-b603-3d1484084e03", "01a23355-3d82-76bc-93bc-cef27a91a1f1", "01a23355-3d8f-7026-837c-03ae047d2650"]
  ],
  "rules": [
    {
      "id": "01a23355-3db9-7e59-966b-b78303e1bfc8",
      "name": "subclass",
      "text": ["forbid  C below C", "        \"{C} is below itself\""]
    }
  ],
  "layout": {
    "01a23355-3d91-7362-b603-3d1484084e03": [120, -40]
  }
}
```

Format 4 (1 December 2026) gives every node, link and rule a fixed id; a
rule stores its `id`. Files of formats 1 to 3 had local ids (`n1`, `l1`,
`is_instance`, …). They still open: every id that is not yet a UUID gets a new
fixed id, everywhere it is used (the rows, the link fields, the layout, and
`#id` in the text of rules), and the page says so. Save the file then, so
that it keeps these ids: opening the old file again would make new ones.
`node tools/fix-ids.js <file>` does the same for a file without opening the
page. Any id in a file that is not a UUID gets a fixed one this way, also in a
file of format 4.

Until 1 December 2026 a rule had `"on"` (rules could be switched off), and a
candidate had `"scope"` (the name of the derivation that said which rules
apply). Both are read and dropped: every rule runs, and the scope engine knows
its nodes by fixed ids. A rule that was off runs after opening, and the page
says so.

A link is stored as `[id, element1, descriptor, element2]`, in the order it is
read: "Soliton paper is_instance pdf-file". Files of format 2 stored it as
`[id, descriptor, element1, element2]`; they still open, and are saved in the
new order.

The text of a rule is in `text`, one line per entry. Files of format 1, from
before rules were written only in Hypha, still open: their SQL
rules and SQL helpers are kept as comments (which do nothing), so nothing is
lost and they can be rewritten.

`layout` holds the positions in the drawing (a third entry `1` means the box
was pinned). It has no other meaning and can be deleted.

In Chrome and Edge, `Save` writes back into the file that was opened. Firefox
and Safari cannot do that; there `Save` downloads the file.

`candidates/` contains the current candidates:

| file | what it is |
| --- | --- |
| `2026-12-12_floor_with_example.json` | the floor (`SPEC-metaschema.md` 1.8) with a document example; also the example of the `New…` menu and of the first start |
| `2026-12-12_floor_dogs.json` | the same floor with a species, breed, dog example (classes of classes) |
| `2026-12-19_floor_files_module.json` | the same floor with the graph side of the files module (proposal; Mycelium's `SPEC-modules.md` 6.1): its binding rule, marked by `instance_of` `files binding`, one class per kind of file (`pdf file`, `markdown file`), and an example with three files |
| `blank.json` | the blank candidate of the `New…` menu: the three scope nodes and the two structure rules |

`candidates/old/` keeps the earlier ones, for reference and for the tests of
the tool itself; their rules use the names of their day:

| file | what it is |
| --- | --- |
| `2026-11-21_schema_with_rules.json` | FF's metaschema of that day with suggested rules; its notes list what the rules report and why |
| `proposal-2026-11-25.json` | Claude's proposed metaschema of 25 November (not accepted) |
| `2026-12-10_schema_with_scope.json`, `2026-12-10_link_classes.json`, `2026-12-11_object_oriented.json` | the steps towards the floor |
| `example-instances.json` | the example of the `New…` menu until 17 December, a small candidate of instances and classes; the tests of the tool itself use it |

## What the tool itself assumes

These are the only decisions the tool makes for you:

1. There are exactly the three shapes above, and every field is text.
2. **An id is used once, across nodes, links and rules together**, and it is
   fixed: made by the lab, never typed, never changed. A link has no field
   that says whether an element is a node, a link or a rule, so the id alone
   has to say it.
3. A link field may hold any text, also an id that does not exist, or nothing.
4. The drawing shows a link as going *from* element1 *to* element2. That is
   only how it is drawn.
5. The scope engine and the checker work with three nodes whose ids the
   candidate names in `scopeNodes`; no id is written in the code. What scope
   means is in the rules.

Changing the shapes (a third element, a node without a string) means changing
`js/model.js` (the shapes and the file format), `js/hypha.js` (how Hypha
reads a link), `js/tables.js` (the columns) and `js/graph.js` (what a
link looks like).

## Things to model in every candidate

A candidate can only be compared with another one if both had to model the
same things. A possible list:

- a class with attributes, and how many of each an instance may have
- a subclass that inherits them
- an instance of that class
- a statement about a link (for example, when it was made)
- a relation with three ends
- deleting something that others point to

For each one, the numbers to compare are: how many rows it took, how many
rules, and how many meanings had to go into the helpers.

## The code

Plain JavaScript in ordinary script files; each file adds one part to the
global object `Lab`.

| file | content |
| --- | --- |
| `js/ids.js` | permanent ids: UUIDv7 |
| `js/model.js` | the candidate, the operations on it, the file format |
| `js/hypha.js` | Hypha: parser, compiler, evaluator |
| `js/run.js` | runs the rules and the query through `js/hypha.js` |
| `js/starter.js` | the candidates of the `New…` menu (the example is put in by `tools/embed-example.js`) |
| `js/tables.js` | the two tables |
| `js/graph.js` | the drawing and its layout |
| `js/selection.js` | the selection box, with the reports about the selected element |
| `js/scope.js` | the scope engine (as Mycelium's) and the scope tab |
| `js/rules.js` | rules, query, language reference, notes |
| `js/files.js` | open and save |
| `js/main.js` | the shared state, undo, and what happens on a change |

Tests of the model, the file format and Hypha (needs Node.js):

```
node test/run.js
```

After changing the blank candidate in `js/starter.js`, write
`candidates/blank.json` again:

```
node tools/write-candidates.js
```

After changing `candidates/2026-12-12_floor_with_example.json`, put it into
`js/starter.js` again, as the example of the `New…` menu (the page opens
without a server, so it cannot read the file itself):

```
node tools/embed-example.js
```

The ids in `js/starter.js` are written there once, so that a new candidate has
the same ids every time.

### Testing a change by comparison

A change of Hypha, the checker or the floor is tested by comparing results:
before and after the change, one way of evaluating against another, and the
lab against Mycelium. The lab and Mycelium must give exactly the same results.
The tools for this (Node.js; nothing to install but for the page check):

| tool | what it does |
| --- | --- |
| `node tools/cases.js write <folder>` | writes 38 test cases as candidate files: 23 on the document example (`d00.json` …: one mistake, or one allowed case, each) and 15 on the dog example (`g00.json` …) |
| `node tools/cases.js reports` | prints what the checker reports for each case; run it before and after a change and compare the two outputs (`diff`) |
| `node tools/ids-in-rules.js <candidate.json>…` | stores the rules of candidate files with ids, as the rule card does (18 December) |
| `node tools/grow.js <n> <out.json>` | a large example: the document example with n more papers (n = 1000: 10,142 elements), to measure speed |
| `node tools/compare.js <candidate.json>…` | inside the lab: goal-directed against bottom-up (scope, read rounds, derived facts of every element; every report; nine queries) and check all against element by element; prints each difference |
| `node tools/dump.js check\|scope\|scope-goal\|one\|names <candidate.json>` | the lab's side of the comparison with Mycelium, which runs it (Mycelium's `tools/parity.sh`) |
| `node tools/pagecheck.js <candidate.json>… [--shots <folder>]` | opens the page in a headless Chrome, opens each candidate, prints the status line, the reports shown and any error of the page; needs `puppeteer-core` and a Chrome (`CHROME=…`) |

A full round, as on 17 December:

```
node test/run.js
node tools/cases.js write /tmp/cases
node tools/compare.js candidates/*.json /tmp/cases/*.json
# in Mycelium's repository, after building the target mycelium_parity:
tools/parity.sh <build dir> <this folder> <this folder>/candidates/*.json /tmp/cases/*.json
```
