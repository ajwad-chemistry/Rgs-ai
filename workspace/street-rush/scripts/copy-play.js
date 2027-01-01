/** Copies the single-file build to the workspace deliverable path. */
import { copyFileSync } from "node:fs";
copyFileSync(new URL("../dist/index.html", import.meta.url), new URL("../../street-rush-play.html", import.meta.url));
console.log("play.html updated");
