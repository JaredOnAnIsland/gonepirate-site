"use strict";
// Files, loading bar and saves for the copy of the game on gonepirate.com.
// The save stays in this browser (localStorage) and is never sent anywhere.
(() => {
  const KEY = "gonepirate.play";
  const SIZES = {"game.wasm": 2343886, "face.png": 266226, "lines.png": 516811, "mask.png": 55331, "skin.png": 305401, "hair.png": 328854, "cloth.png": 536898};
  const all = Object.values(SIZES).reduce((a, b) => a + b, 0);
  let got = 0;
  let can = false;
  try {
    localStorage.setItem(KEY + ".try", "1");
    localStorage.removeItem(KEY + ".try");
    can = true;
  } catch {}
  window.gemroom = Object.freeze({
    async asset(path) {
      const name = path.replace("./", "");
      const answer = await fetch(path + "?v=389b34c596");
      if (!answer.ok) throw new Error("Could not load " + name);
      const bytes = new Uint8Array(SIZES[name]);
      const reader = answer.body.getReader();
      let at = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        bytes.set(value, at);
        at += value.length;
        got += value.length;
        document.querySelector("#loading b").style.width = (got / all) * 100 + "%";
      }
      if (at !== bytes.length) throw new Error("Only part of " + name + " came");
      return bytes.buffer;
    },
    canSave: can,
    load() {
      try {
        return localStorage.getItem(KEY);
      } catch {
        return null;
      }
    },
    async save(text) {
      try {
        localStorage.setItem(KEY, text);
        return true;
      } catch {
        return false;
      }
    },
  });
})();
