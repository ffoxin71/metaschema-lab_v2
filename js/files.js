// Opening and saving candidate files.
//
// Chrome and Edge can write back into the file that was opened, so "Save"
// updates the file in your repository. Other browsers (Firefox, Safari) can
// only read a chosen file and save by downloading a new one.
(function (Lab) {
  "use strict";

  const TYPES = [{ description: "Metaschema candidate", accept: { "application/json": [".json"] } }];

  function canPick() {
    return typeof window.showOpenFilePicker === "function";
  }

  function openWithInput() {
    return new Promise(function (resolve) {
      const input = document.getElementById("file-input");
      input.value = "";
      input.onchange = async function () {
        const file = input.files[0];
        resolve(file ? { text: await file.text(), name: file.name, handle: null } : null);
      };
      input.click();
    });
  }

  // Returns { text, name, handle } or null when nothing was chosen.
  async function open() {
    if (!canPick()) return openWithInput();
    let handle;
    try {
      handle = (await window.showOpenFilePicker({ types: TYPES }))[0];
    } catch (e) {
      if (e.name === "AbortError") return null;
      return openWithInput();
    }
    const file = await handle.getFile();
    return { text: await file.text(), name: file.name, handle: handle };
  }

  function download(text, name) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([text], { type: "application/json" }));
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    return { handle: null, name: name };
  }

  // Returns { handle, name } or null when the dialog was closed.
  async function save(text, handle, suggestedName, pickNew) {
    if (!canPick()) return download(text, suggestedName);
    if (!handle || pickNew) {
      try {
        handle = await window.showSaveFilePicker({ suggestedName: suggestedName, types: TYPES });
      } catch (e) {
        if (e.name === "AbortError") return null;
        return download(text, suggestedName);
      }
    }
    const writable = await handle.createWritable();
    await writable.write(text);
    await writable.close();
    return { handle: handle, name: handle.name };
  }

  Lab.files = { open, save };
})((globalThis.Lab = globalThis.Lab || {}));
