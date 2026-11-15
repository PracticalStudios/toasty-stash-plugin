// esbuild plugin: scales every .css file it loads (see tools/stashRoot.cjs). Node only (page.tsx imports stashRoot.cjs, not this).
const fs = require("fs");
const path = require("path");
const { scaleRem } = require("./stashRoot.cjs");
function scaleRemPlugin() {
  return {
    name: "toasty-scale-rem",
    setup(b) {
      // th-01.shell.css (the theme for Stash's own pages) repeats Stash's own lengths, which are already for Stash's 14 px root
      // (a focus ring of .2rem is 2.8 px there): it is NOT scaled, or its rings grow to 3.2 px (TH-act, fix B).
      b.onLoad({ filter: /\.css$/ }, (a) => {
        const text = fs.readFileSync(a.path, "utf8");
        return { contents: path.basename(a.path) === "th-01.shell.css" ? text : scaleRem(text), loader: "css" };
      });
    },
  };
}
module.exports = { scaleRemPlugin };
