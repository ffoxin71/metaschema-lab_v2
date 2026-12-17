// Small helpers used by every other file.
(function (Lab) {
  "use strict";

  // Make a text safe to put into HTML.
  function esc(s) {
    return String(s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  // Cut a text to at most n characters.
  function short(s, n) {
    s = String(s);
    return s.length > n ? s.slice(0, n - 1) + "…" : s;
  }

  // Call fn only after ms milliseconds without a new call.
  function debounce(fn, ms) {
    let timer = 0;
    return function () {
      clearTimeout(timer);
      timer = setTimeout(fn, ms);
    };
  }

  Lab.util = { esc, short, debounce };
})((globalThis.Lab = globalThis.Lab || {}));
