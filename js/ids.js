// Fixed ids: every node, link and rule gets a UUIDv7 when it is made, and
// keeps it. It is the same kind of id Mycelium makes, so a candidate can be
// imported into Mycelium with its ids (Mycelium's lab import), and importing
// it again finds the same elements.
//
// A UUIDv7 starts with the time it was made (in milliseconds), then random
// bits, so two ids practically never collide.
(function (Lab) {
  "use strict";

  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

  function randomBytes(n) {
    const b = new Uint8Array(n);
    globalThis.crypto.getRandomValues(b);
    return b;
  }

  function uuidv7() {
    const b = randomBytes(16);
    let ms = Date.now();
    for (let i = 5; i >= 0; i--) {
      b[i] = ms % 256;
      ms = Math.floor(ms / 256);
    }
    b[6] = 0x70 | (b[6] & 0x0f); // version 7
    b[8] = 0x80 | (b[8] & 0x3f); // variant 10
    const hex = Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
    return hex.slice(0, 8) + "-" + hex.slice(8, 12) + "-" + hex.slice(12, 16) + "-" + hex.slice(16, 20) + "-" + hex.slice(20);
  }

  function isUuid(id) {
    return UUID.test(id);
  }

  // The end of an id, for places where the whole id does not fit: the start
  // of a UUIDv7 is its time, the same for ids made close together.
  function short(id) {
    return isUuid(id) ? "…" + id.slice(-8) : id;
  }

  Lab.ids = { uuidv7, isUuid, short };
})((globalThis.Lab = globalThis.Lab || {}));
