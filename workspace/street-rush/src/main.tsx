import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import App from "./App";

// Self-heal stale caches: if this bundle is newer than the one the browser
// cached its HTML from, reload once so HTML, JS and CSS always ship as a set.
declare const __SR_BUILD__: string;
try {
  const key = "sr-build";
  const seen = sessionStorage.getItem("sr-build-reloaded");
  if (localStorage.getItem(key) && localStorage.getItem(key) !== __SR_BUILD__ && !seen) {
    sessionStorage.setItem("sr-build-reloaded", "1");
    localStorage.setItem(key, __SR_BUILD__);
    location.reload();
  } else {
    sessionStorage.removeItem("sr-build-reloaded");
    localStorage.setItem(key, __SR_BUILD__);
  }
} catch {
  /* storage blocked — plain load */
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>
);
