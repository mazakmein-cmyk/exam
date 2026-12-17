/**
 * customTestsScreen.mjs — MOUNT A REAL CUSTOM-TEST SCREEN IN JSDOM
 *
 * Not a test file. The jsdom + esbuild harness of custom-tests-kit.test.mjs in
 * a reusable form: the REAL sources (pages, components, hooks) are bundled with
 * esbuild into one file, jsdom stands in for the browser, and React 18 renders
 * without act(), so every assertion waits for the DOM. The one seam is the
 * Supabase client: "@/integrations/supabase/client" becomes a module whose
 * `supabase` forwards every access to globalThis.__ctSupabase — normally a
 * client from customTestsWorld.mjs, so the screen talks to the real SQL.
 *
 * HOW TO USE IT (a whole test, more or less)
 *
 *     import { createWorld } from "./helpers/customTestsWorld.mjs";
 *     import { bundleScreens, mountScreen } from "./helpers/customTestsScreen.mjs";
 *     const bundle = await bundleScreens({ name: "hub", entries: { Hub: "src/pages/CustomTests.tsx" } });
 *     const world = bundle && (await createWorld());
 *     if (!bundle || !world) { console.log("  ⏭  SKIP — needs esbuild, jsdom and PGlite"); process.exit(0); }
 *     const ui = mountScreen(bundle, { supabase: world.supabase("studentA"), url: "/custom-tests", routes: { "/custom-tests": "Hub" } });
 *     await ui.waitFor(() => ui.text().includes("Build a test"));
 *     ui.click(ui.getByRole("button", { name: /Build a test/ }));
 *     await ui.waitFor(() => ui.location().startsWith("/custom-tests/new"));
 *     ui.unmount(); await world.close(); process.exit(0);   // exit: the toast timer
 *
 * bundleScreens({ name, entries }) -> bundle | null (null = esbuild or jsdom missing: print SKIP)
 *   name      a word of your own; the bundle is written to .ct-screen-<name>.bundle.mjs
 *             at the repo root (so parallel test files never collide) and removed on exit
 *   entries   { EntryName: source }, source being one of
 *               "src/pages/CustomTests.tsx"              its default export
 *               "src/hooks/use-custom-tests.ts#useCtBank" a named export
 *               "src/lib/customTests/tree.ts#*"           the whole module namespace
 *               { path, export }                          the same, spelled out
 *               { code: "export default function P() {…}" }  an inline TSX module
 *                                                         ("@/…" imports resolve)
 *   stubs     { "import specifier": "TSX source" or { contents, loader } } — stands in for a module, matched by
 *             the specifier exactly as the importing file spells it (e.g. a neighbour
 *             slice's "@/components/customTests/test/TestActions" not on disk yet)
 *   bundle.entries[EntryName] is what was taken; bundle.React, bundle.flushSync,
 *   bundle.QueryClient, bundle.ctRoutes, bundle.CT_ROUTE_PATTERNS are there too.
 *   Installs jsdom on globalThis (once per process) before the bundle loads.
 *
 * mountScreen(bundle, options) -> ui
 *   supabase   the client the screen talks to (sets globalThis.__ctSupabase;
 *              ui.setSupabase(c) switches user mid-test)
 *   url        the first entry of the MemoryRouter            default "/"
 *   routes     { pattern: EntryName | { entry, props } }     default { "*": first entry }
 *              Every pattern of CT_ROUTE_PATTERNS you do not give, plus /marketplace,
 *              /student-auth, /dashboard and "*", renders a marker
 *              <div data-ct-route=pattern data-ct-path=path>; ui.route() reads it.
 *   width      window.innerWidth (matchMedia's min/max-width follow it)   default 360
 *   storage    { key: value } put in localStorage before mounting (it is cleared first)
 *   share      a navigator.share implementation; absent by default (ShareButton's popover)
 *   Rendered as QueryClientProvider (a fresh client, retries off, retryDelay 1 ms) >
 *   TooltipProvider > MemoryRouter > Routes, plus the house <Toaster/>. The
 *   app_settings memo is reset on every mount, so world.setSettings shows on the next one.
 *   NOTE a query hook may set its own retry (use-custom-tests.ts retries a failed
 *   read once): client.failNext(name, error, 2) to keep a read failed.
 *
 * ui
 *   window, document, container, queryClient
 *   location()            current path + search          navigate(to)
 *   route()               { pattern, path } when a marker is showing, else null
 *   waitFor(fn, { timeout = 4000, label })   polls until fn() is truthy (throws are retried);
 *                         on timeout throws with the label, fn's last error and the page text.
 *                         Every poll first ends the exit animations jsdom never runs, so a
 *                         closed vaul drawer or Radix dialog leaves the DOM as in a browser
 *   finishExitAnimations() the same, on demand
 *   CSS.escape            defined globally (jsdom has none); tests need no shim of their own
 *   click(el)             a mouse click in a browser's order: pointerdown, mousedown, focus,
 *                         pointerup, mouseup, click (detail 1) — with flushSync in a one-shot
 *                         click listener, so React's post-click render lands before the
 *                         default action, as in a browser. Accepts an element or a text/regex
 *                         (the button or link with that name).
 *   keyClick(el)          a keyboard activation (click with detail 0, no pointer)
 *   type(input, text)     native value setter + input event (textarea too)
 *   press(key, target?)   keydown + keyup (cancelable) on target or the focused element
 *   text()                the visible text, spaces collapsed: no .sr-only, .invisible, [hidden], script or
 *                         style, and Tailwind's "hidden" / "sm:inline" / "md:hidden"… read
 *                         against the viewport width (jsdom applies no CSS; nothing else is)
 *   allText()             every text node, screen-reader text included
 *   getByRole(role, { name }) / queryByRole / getAllByRole   implicit roles of the common
 *                         elements; name = aria-label, aria-labelledby, label, alt or text
 *   getByText(textOrRegex) / queryByText / getAllByText      the innermost element holding it
 *   getByLabel(textOrRegex)  the control a label / aria-label names
 *   buttons()             every button's name, for a failing step's message
 *   setViewport(width)    window.innerWidth, a resize event, and matchMedia "change" for each
 *                         query the new width crosses (a phone turned to landscape)
 *   setVisibility(hidden) · setOnline(online)
 *   clipboard             every string written to navigator.clipboard
 *   scrolls               every scrollTo / scrollIntoView call: { target, args }
 *   sleep(ms) · html() · unmount()
 */

import { rmSync } from "fs";
import { createRequire } from "module";
import { dirname, resolve } from "path";
import { fileURLToPath, pathToFileURL } from "url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const require = createRequire(resolve(ROOT, "package.json"));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ─── jsdom, installed once, before React DOM loads ──────────────────────────

let installed = null;

function installDom(JSDOM) {
  if (installed) return installed;
  const dom = new JSDOM("<!doctype html><html><body></body></html>", { url: "http://localhost/", pretendToBeVisual: true });
  const { window } = dom;
  for (const key of Object.getOwnPropertyNames(window)) {
    if (key in globalThis) continue;
    try {
      globalThis[key] = window[key];
    } catch {}
  }
  // Node 24 ships its own Event classes; jsdom's dispatchEvent refuses them
  // ("parameter 1 is not of type 'Event'"), deep inside Radix. Force jsdom's.
  const FORCE = [
    "Event", "CustomEvent", "EventTarget", "UIEvent", "FocusEvent", "KeyboardEvent",
    "MouseEvent", "PointerEvent", "InputEvent", "CompositionEvent", "ClipboardEvent",
    "DragEvent", "WheelEvent", "AnimationEvent", "TransitionEvent", "MutationObserver",
    "getComputedStyle", "requestAnimationFrame", "cancelAnimationFrame", "Blob", "File",
    "FileReader", "FormData", "Node", "Element", "HTMLElement", "Text", "Document",
    "DocumentFragment", "Range", "Selection", "HTMLInputElement", "HTMLTextAreaElement",
  ];
  const forced = { window, document: window.document, navigator: window.navigator, localStorage: window.localStorage, sessionStorage: window.sessionStorage };
  for (const k of FORCE) if (window[k] !== undefined) forced[k] = window[k];
  for (const [k, v] of Object.entries(forced)) {
    Object.defineProperty(globalThis, k, { value: v, configurable: true, writable: true });
  }

  const state = { width: 360, scrolls: [], clipboard: [] };

  // matchMedia that answers min-/max-width against the viewport the test set.
  const mediaMatches = (query) => {
    const width = state.width;
    const parts = String(query).split(/\band\b/).map((p) => p.trim());
    return parts.every((p) => {
      let m = /min-width:\s*([\d.]+)px/.exec(p);
      if (m) return width >= Number(m[1]);
      m = /max-width:\s*([\d.]+)px/.exec(p);
      if (m) return width <= Number(m[1]);
      return /^\(?\s*(all|screen)\s*\)?$/.test(p);
    });
  };
  // Its "change" listeners are told when ui.setViewport moves the width across the query
  // (a phone turned to landscape), as a browser tells them.
  state.media = new Set();
  state.mediaMatches = mediaMatches;
  window.matchMedia = (query) => {
    const mql = {
      media: query,
      get matches() {
        return mediaMatches(query);
      },
      onchange: null,
      addListener(fn) {
        mql.addEventListener("change", fn);
      },
      removeListener(fn) {
        mql.removeEventListener("change", fn);
      },
      addEventListener(type, fn) {
        if (type === "change") state.media.add({ mql, fn, was: mediaMatches(query) });
      },
      removeEventListener(type, fn) {
        for (const l of state.media) if (l.mql === mql && l.fn === fn) state.media.delete(l);
      },
      dispatchEvent: () => false,
    };
    return mql;
  };
  globalThis.matchMedia = window.matchMedia;

  // Everything observed is reported in view at once, so lazy lists and images
  // behave as on a long phone screen.
  class IntersectionObserverStub {
    constructor(callback) {
      this.callback = callback;
      this.targets = new Set();
    }
    observe(target) {
      this.targets.add(target);
      queueMicrotask(() => {
        if (!this.targets.has(target)) return;
        this.callback([{ target, isIntersecting: true, intersectionRatio: 1, boundingClientRect: target.getBoundingClientRect(), time: Date.now() }], this);
      });
    }
    unobserve(target) {
      this.targets.delete(target);
    }
    disconnect() {
      this.targets.clear();
    }
    takeRecords() {
      return [];
    }
  }
  window.IntersectionObserver = IntersectionObserverStub;
  globalThis.IntersectionObserver = IntersectionObserverStub;
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
  window.ResizeObserver ??= globalThis.ResizeObserver;

  window.scrollTo = (...args) => state.scrolls.push({ target: window, args });
  globalThis.scrollTo = window.scrollTo;
  window.Element.prototype.scrollTo = function (...args) {
    state.scrolls.push({ target: this, args });
  };
  window.Element.prototype.scrollIntoView = function (...args) {
    state.scrolls.push({ target: this, args });
  };
  // jsdom has no CSS global; accessibleName below and Radix both reach for
  // CSS.escape. The CSSOM spec's algorithm, enough for ids and attribute values.
  const cssEscape = (value) => {
    const s = String(value);
    let out = "";
    for (let i = 0; i < s.length; i++) {
      const ch = s[i];
      const code = s.charCodeAt(i);
      if (code === 0) out += "�";
      else if ((code >= 1 && code <= 31) || code === 127 || (i === 0 && /[0-9]/.test(ch)) || (i === 1 && /[0-9]/.test(ch) && s[0] === "-")) {
        out += `\\${code.toString(16)} `;
      } else if (i === 0 && ch === "-" && s.length === 1) out += "\\-";
      else if (code >= 128 || /[A-Za-z0-9_-]/.test(ch)) out += ch;
      else out += `\\${ch}`;
    }
    return out;
  };
  if (!globalThis.CSS || typeof globalThis.CSS.escape !== "function") {
    globalThis.CSS = { ...(globalThis.CSS ?? {}), escape: cssEscape, supports: globalThis.CSS?.supports ?? (() => false) };
  }
  if (!window.CSS || typeof window.CSS.escape !== "function") window.CSS = globalThis.CSS;

  window.HTMLElement.prototype.hasPointerCapture ??= function () { return false; };
  window.HTMLElement.prototype.setPointerCapture ??= function () {};
  window.HTMLElement.prototype.releasePointerCapture ??= function () {};
  Object.defineProperty(window.navigator, "clipboard", {
    configurable: true,
    value: {
      writeText: async (t) => {
        state.clipboard.push(String(t));
      },
      readText: async () => state.clipboard[state.clipboard.length - 1] ?? "",
    },
  });

  // Noise that is not any screen's business.
  const realError = console.error;
  console.error = (...args) => {
    if (typeof args[0] === "string" && args[0].includes("React does not recognize") && args.includes("fetchPriority")) return;
    realError(...args);
  };
  const realWarn = console.warn;
  console.warn = (...args) => {
    if (typeof args[0] === "string" && args[0].includes("React Router Future Flag Warning")) return;
    realWarn(...args);
  };

  installed = { dom, window, state };
  return installed;
}

// ─── The bundle ─────────────────────────────────────────────────────────────

const SUPABASE_STUB = `
  function current() {
    const c = globalThis.__ctSupabase;
    if (!c) throw new Error("customTestsScreen: no Supabase client — pass { supabase } to mountScreen");
    return c;
  }
  export const supabase = new Proxy({}, {
    get(_t, key) {
      const c = current();
      const v = c[key];
      return typeof v === "function" ? v.bind(c) : v;
    },
    has(_t, key) {
      return key in current();
    },
  });
`;

const escapeRegExp = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function parseSource(source) {
  if (source && typeof source === "object") {
    if (typeof source.code === "string") return { code: source.code };
    return { path: source.path, exportName: source.export ?? "default" };
  }
  const [path, exportName = "default"] = String(source).split("#");
  return { path, exportName };
}

const bundles = new Set();
process.on("exit", () => {
  for (const file of bundles) {
    try {
      rmSync(file, { force: true });
    } catch {}
  }
});

export async function bundleScreens({ name, entries, stubs = {} }) {
  let build;
  let JSDOM;
  try {
    ({ build } = require("esbuild"));
    ({ JSDOM } = require("jsdom"));
  } catch {
    return null;
  }
  if (!name || !/^[\w-]+$/.test(name)) throw new Error(`bundleScreens: name must be a plain word, got ${JSON.stringify(name)}`);
  if (!entries || !Object.keys(entries).length) throw new Error("bundleScreens: entries is empty");

  const inline = new Map();
  const imports = [];
  const names = [];
  Object.entries(entries).forEach(([entry, source], i) => {
    if (!/^[A-Za-z_$][\w$]*$/.test(entry)) throw new Error(`bundleScreens: entry name ${entry} is not an identifier`);
    const parsed = parseSource(source);
    const local = `__entry${i}`;
    if (parsed.code !== undefined) {
      inline.set(entry, parsed.code);
      imports.push(`import ${local} from "ct-inline:${entry}";`);
    } else {
      const file = JSON.stringify(resolve(ROOT, parsed.path).replace(/\\/g, "/"));
      if (parsed.exportName === "*") imports.push(`import * as ${local} from ${file};`);
      else if (parsed.exportName === "default") imports.push(`import ${local} from ${file};`);
      else imports.push(`import { ${parsed.exportName} as ${local} } from ${file};`);
    }
    names.push(`${entry}: ${local}`);
  });

  const outfile = resolve(ROOT, `.ct-screen-${name}.bundle.mjs`);
  bundles.add(outfile);
  await build({
    stdin: {
      contents: `
        import * as React from "react";
        import { createRoot } from "react-dom/client";
        import { flushSync } from "react-dom";
        import { MemoryRouter, Routes, Route, useLocation, useNavigate } from "react-router-dom";
        import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
        import { TooltipProvider } from "@/components/ui/tooltip";
        import { Toaster } from "@/components/ui/toaster";
        import { __resetAppSettingsCache } from "@/lib/appSettings";
        import { CT_ROUTE_PATTERNS, ctRoutes } from "@/lib/customTests/routes";
        ${imports.join("\n")}
        export const entries = { ${names.join(", ")} };
        export { React, createRoot, flushSync, MemoryRouter, Routes, Route, useLocation, useNavigate,
                 QueryClient, QueryClientProvider, TooltipProvider, Toaster, __resetAppSettingsCache,
                 CT_ROUTE_PATTERNS, ctRoutes };`,
      resolveDir: ROOT,
      loader: "tsx",
    },
    bundle: true,
    format: "esm",
    platform: "node",
    jsx: "automatic",
    outfile,
    alias: { "@": resolve(ROOT, "src") },
    define: {
      "process.env.NODE_ENV": '"development"',
      "import.meta.env": JSON.stringify({
        MODE: "test",
        DEV: true,
        PROD: false,
        SSR: false,
        BASE_URL: "/",
        VITE_SUPABASE_URL: "http://localhost:54321",
        VITE_SUPABASE_PUBLISHABLE_KEY: "test-key",
      }),
    },
    loader: { ".png": "dataurl", ".jpg": "dataurl", ".jpeg": "dataurl", ".webp": "dataurl", ".svg": "dataurl", ".gif": "dataurl" },
    logLevel: "error",
    plugins: [
      {
        name: "ct-screen",
        setup(b) {
          b.onResolve({ filter: /\.css$/ }, (args) => ({ path: args.path, namespace: "ct-no-css" }));
          b.onLoad({ filter: /.*/, namespace: "ct-no-css" }, () => ({ contents: "", loader: "js" }));
          b.onResolve({ filter: /integrations\/supabase\/client(\.ts)?$/ }, () => ({ path: "supabase-client", namespace: "ct-supabase" }));
          b.onLoad({ filter: /.*/, namespace: "ct-supabase" }, () => ({ contents: SUPABASE_STUB, loader: "js" }));
          const stubKeys = Object.keys(stubs);
          if (stubKeys.length) {
            const filter = new RegExp("^(" + stubKeys.map(escapeRegExp).join("|") + ")$");
            b.onResolve({ filter }, (args) => ({ path: args.path, namespace: "ct-stub" }));
            // A stub is TSX source, or { contents, loader } for a plain .ts module (TSX cannot parse `<T>(x) =>`).
            b.onLoad({ filter: /.*/, namespace: "ct-stub" }, (args) => {
              const s = stubs[args.path];
              return typeof s === "string" ? { contents: s, loader: "tsx", resolveDir: ROOT } : { contents: s.contents, loader: s.loader ?? "tsx", resolveDir: ROOT };
            });
          }
          b.onResolve({ filter: /^ct-inline:/ }, (args) => ({ path: args.path.slice("ct-inline:".length), namespace: "ct-inline" }));
          b.onLoad({ filter: /.*/, namespace: "ct-inline" }, (args) => ({ contents: inline.get(args.path), loader: "tsx", resolveDir: ROOT }));
        },
      },
    ],
  });

  const { window } = installDom(JSDOM);
  const mod = await import(`${pathToFileURL(outfile).href}?t=${Date.now()}`);
  return { ...mod, window, file: outfile };
}

// ─── Reading the page ───────────────────────────────────────────────────────

const squash = (s) => String(s ?? "").replace(/\s+/g, " ").trim();

// Tailwind's breakpoints. jsdom applies no CSS, so "hidden sm:inline" is read
// from the class list against the viewport width the test set.
const BREAKPOINTS = [["sm", 640], ["md", 768], ["lg", 1024], ["xl", 1280], ["2xl", 1536]];
const SHOWN = /^(block|inline|inline-block|flex|inline-flex|grid|inline-grid|table|table-cell|table-row|contents|list-item)$/;

function hiddenByClass(el, width) {
  const list = el.classList;
  if (!list || !list.length) return false;
  let hidden = list.contains("hidden");
  for (const [bp, min] of BREAKPOINTS) {
    if (width < min) break;
    for (const c of list) {
      if (!c.startsWith(`${bp}:`)) continue;
      const rule = c.slice(bp.length + 1);
      if (rule === "hidden") hidden = true;
      else if (SHOWN.test(rule)) hidden = false;
    }
  }
  return hidden;
}

function visibleText(node, width) {
  if (node.nodeType === 3) return node.nodeValue;
  if (node.nodeType !== 1) return "";
  const el = node;
  const tag = el.tagName;
  if (tag === "SCRIPT" || tag === "STYLE" || tag === "TEMPLATE") return "";
  // "invisible" is visibility: hidden — it keeps its place, but nobody sees or hears it.
  if (el.hidden || el.classList?.contains("sr-only") || el.classList?.contains("invisible") || hiddenByClass(el, width)) return "";
  let out = "";
  for (const child of el.childNodes) out += visibleText(child, width);
  // Block-ish elements read as separate words.
  return /^(DIV|P|LI|H[1-6]|SECTION|HEADER|FOOTER|MAIN|NAV|TR|TD|TH|UL|OL|BUTTON|LABEL|DT|DD|ARTICLE|ASIDE|FORM|FIELDSET|LEGEND)$/.test(tag) ? ` ${out} ` : out;
}

function implicitRole(el) {
  const explicit = el.getAttribute("role");
  if (explicit) return explicit.split(/\s+/)[0];
  const tag = el.tagName.toLowerCase();
  const type = (el.getAttribute("type") || "text").toLowerCase();
  switch (tag) {
    case "button":
      return "button";
    case "a":
      return el.hasAttribute("href") ? "link" : null;
    case "input":
      if (["button", "submit", "reset", "image"].includes(type)) return "button";
      if (type === "checkbox") return "checkbox";
      if (type === "radio") return "radio";
      if (type === "number") return "spinbutton";
      if (type === "range") return "slider";
      if (type === "search") return "searchbox";
      if (type === "hidden") return null;
      return "textbox";
    case "textarea":
      return "textbox";
    case "select":
      return el.multiple ? "listbox" : "combobox";
    case "h1": case "h2": case "h3": case "h4": case "h5": case "h6":
      return "heading";
    case "ul": case "ol":
      return "list";
    case "li":
      return "listitem";
    case "nav":
      return "navigation";
    case "main":
      return "main";
    case "dialog":
      return "dialog";
    case "img":
      return "img";
    case "progress":
      return "progressbar";
    case "fieldset":
      return "group";
    case "table":
      return "table";
    case "form":
      return "form";
    default:
      return null;
  }
}

function accessibleName(el) {
  const doc = el.ownerDocument;
  const label = el.getAttribute("aria-label");
  if (label) return squash(label);
  const by = el.getAttribute("aria-labelledby");
  if (by) {
    const text = by.split(/\s+/).map((id) => doc.getElementById(id)?.textContent ?? "").join(" ");
    if (squash(text)) return squash(text);
  }
  if (el.id) {
    const forLabel = doc.querySelector(`label[for="${CSS.escape ? CSS.escape(el.id) : el.id}"]`);
    if (forLabel) return squash(forLabel.textContent);
  }
  const wrapping = el.closest?.("label");
  if (wrapping && wrapping !== el && /^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName)) return squash(wrapping.textContent);
  if (el.tagName === "IMG") return squash(el.getAttribute("alt"));
  const text = squash(el.textContent);
  if (text) return text;
  return squash(el.getAttribute("title") || el.getAttribute("placeholder") || "");
}

const matches = (value, want) => (want instanceof RegExp ? want.test(value) : value === want);

// ─── Mounting ───────────────────────────────────────────────────────────────

const EXTRA_MARKERS = ["/marketplace", "/student-auth", "/dashboard", "*"];

export function mountScreen(bundle, options = {}) {
  if (!bundle) throw new Error("mountScreen: no bundle (bundleScreens returned null — print SKIP instead)");
  const { supabase, url = "/", routes, width = 360, storage = {}, share } = options;
  const {
    React, createRoot, flushSync, MemoryRouter, Routes, Route, useLocation, useNavigate,
    QueryClient, QueryClientProvider, TooltipProvider, Toaster, __resetAppSettingsCache, CT_ROUTE_PATTERNS, entries,
  } = bundle;
  const { window, state } = installed;
  const { document } = window;
  const h = React.createElement;

  if (supabase) globalThis.__ctSupabase = supabase;
  if (!globalThis.__ctSupabase) throw new Error("mountScreen: pass { supabase } (a world.supabase(user) client)");
  __resetAppSettingsCache();

  // A clean browser for every mount.
  state.width = width;
  Object.defineProperty(window, "innerWidth", { configurable: true, writable: true, value: width });
  state.scrolls.length = 0;
  state.clipboard.length = 0;
  try {
    window.localStorage.clear();
    window.sessionStorage.clear();
    for (const [k, v] of Object.entries(storage)) window.localStorage.setItem(k, typeof v === "string" ? v : JSON.stringify(v));
  } catch {}
  if (share) Object.defineProperty(window.navigator, "share", { configurable: true, writable: true, value: share });
  else delete window.navigator.share; // jsdom has none of its own: absent, as on most desktops

  const table = routes ?? { "*": Object.keys(entries)[0] };
  const spy = { loc: null, navigate: null };
  function LocationSpy() {
    spy.loc = useLocation();
    spy.navigate = useNavigate();
    return null;
  }
  function RouteMarker({ pattern }) {
    const loc = useLocation();
    const path = `${loc.pathname}${loc.search}`;
    return h("div", { "data-ct-route": pattern, "data-ct-path": path }, `Route ${pattern}: ${path}`);
  }
  const routeElements = [];
  for (const [pattern, spec] of Object.entries(table)) {
    const entryName = typeof spec === "string" ? spec : spec.entry;
    const Component = entries[entryName];
    if (!Component) throw new Error(`mountScreen: route ${pattern} names ${entryName}, which is not an entry (have: ${Object.keys(entries).join(", ")})`);
    const props = typeof spec === "string" ? {} : spec.props ?? {};
    routeElements.push(h(Route, { key: pattern, path: pattern, element: h(Component, props) }));
  }
  for (const pattern of [...Object.values(CT_ROUTE_PATTERNS), ...EXTRA_MARKERS]) {
    if (pattern in table) continue;
    routeElements.push(h(Route, { key: `marker:${pattern}`, path: pattern, element: h(RouteMarker, { pattern }) }));
  }

  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false, retryDelay: 1, refetchOnWindowFocus: false },
      mutations: { retry: false },
    },
  });
  const container = document.createElement("div");
  container.setAttribute("data-ct-screen", "");
  document.body.appendChild(container);
  const root = createRoot(container);
  root.render(
    h(
      QueryClientProvider,
      { client: queryClient },
      h(
        TooltipProvider,
        null,
        h(MemoryRouter, { initialEntries: [url] }, h(LocationSpy), h(Routes, null, ...routeElements)),
        h(Toaster)
      )
    )
  );

  const text = () => squash(visibleText(document.body, state.width));
  const allText = () => squash(document.body.textContent);

  /**
   * jsdom applies vaul's and Radix's injected keyframes but never runs an
   * animation, so a closing drawer or dialog waits forever for its
   * animationend and stays in the DOM. Fire it, as a browser would when the
   * exit animation ends. waitFor does this on every poll, so a close path
   * needs nothing of its own; it is exported for a test that checks the DOM
   * straight after a close.
   */
  function finishExitAnimations() {
    for (const el of document.querySelectorAll('[data-state="closed"]')) {
      let name = "";
      try {
        name = window.getComputedStyle(el).animationName;
      } catch {}
      if (!name || name === "none") continue;
      const end = new window.Event("animationend", { bubbles: false });
      Object.defineProperty(end, "animationName", { value: name });
      el.dispatchEvent(end);
    }
  }

  async function waitFor(fn, { timeout = 4000, label } = {}) {
    const t0 = Date.now();
    let last;
    while (Date.now() - t0 < timeout) {
      finishExitAnimations();
      try {
        const v = await fn();
        if (v) return v;
        last = null;
      } catch (e) {
        last = e;
      }
      await sleep(10);
    }
    const why = last ? ` (last error: ${last?.message ?? last})` : "";
    throw new Error(`timed out after ${timeout} ms waiting for ${label ?? String(fn).slice(0, 120)}${why}\n       page: ${text().slice(0, 600)}`);
  }

  const all = () => [...document.body.querySelectorAll("*")];
  function getAllByRole(role, { name } = {}) {
    return all().filter((el) => implicitRole(el) === role && (name === undefined || matches(accessibleName(el), name)));
  }
  const queryByRole = (role, opts) => getAllByRole(role, opts)[0] ?? null;
  function getByRole(role, opts = {}) {
    const el = queryByRole(role, opts);
    if (!el) {
      const seen = getAllByRole(role).map((x) => accessibleName(x)).slice(0, 30);
      throw new Error(`no ${role} named ${opts.name ?? "(any)"}; ${role}s on the page: ${JSON.stringify(seen)}`);
    }
    return el;
  }
  function getAllByText(want) {
    const hits = all().filter((el) => {
      const own = squash(el.textContent);
      if (!(want instanceof RegExp ? want.test(own) : own.includes(want))) return false;
      // The innermost: no child element holds it too.
      return ![...el.children].some((c) => {
        const t = squash(c.textContent);
        return want instanceof RegExp ? want.test(t) : t.includes(want);
      });
    });
    return hits;
  }
  const queryByText = (want) => getAllByText(want)[0] ?? null;
  function getByText(want) {
    const el = queryByText(want);
    if (!el) throw new Error(`no element with text ${want}; page: ${text().slice(0, 600)}`);
    return el;
  }
  function getByLabel(want) {
    const controls = all().filter((el) => /^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName) || el.getAttribute("role") === "spinbutton" || el.getAttribute("role") === "textbox");
    const el = controls.find((c) => matches(accessibleName(c), want) || (!(want instanceof RegExp) && accessibleName(c).includes(want)));
    if (!el) throw new Error(`no control labelled ${want}; labels: ${JSON.stringify(controls.map(accessibleName))}`);
    return el;
  }
  const buttons = () => getAllByRole("button").map(accessibleName);

  function resolveTarget(target) {
    if (target && typeof target === "object" && target.nodeType === 1) return target;
    if (typeof target === "string" || target instanceof RegExp) {
      const el = queryByRole("button", { name: target }) ?? queryByRole("link", { name: target }) ??
        (typeof target === "string" ? all().find((x) => ["button", "link"].includes(implicitRole(x)) && accessibleName(x).includes(target)) : null);
      if (!el) throw new Error(`click: no button or link named ${target}; buttons: ${JSON.stringify(buttons())}`);
      return el;
    }
    throw new Error(`click: not an element: ${target}`);
  }

  /**
   * A click in a browser's order. React 18 re-renders after a click in a
   * microtask; a real click reaches that microtask BEFORE the element's
   * default action, a scripted one only after. Flushing on the way out of the
   * dispatch puts jsdom in the browser's order.
   */
  function click(target) {
    const el = resolveTarget(target);
    const pointer = { bubbles: true, cancelable: true, composed: true, button: 0, buttons: 1, pointerId: 1, pointerType: "mouse", isPrimary: true };
    el.dispatchEvent(new window.PointerEvent("pointerdown", pointer));
    const down = new window.MouseEvent("mousedown", { bubbles: true, cancelable: true, button: 0, buttons: 1, detail: 1 });
    el.dispatchEvent(down);
    if (!down.defaultPrevented && el.isConnected) {
      const focusable = el.closest?.("button, a[href], input, select, textarea, [tabindex]");
      focusable?.focus?.();
    }
    if (el.isConnected) el.dispatchEvent(new window.PointerEvent("pointerup", { ...pointer, buttons: 0 }));
    if (el.isConnected) el.dispatchEvent(new window.MouseEvent("mouseup", { bubbles: true, cancelable: true, button: 0, detail: 1 }));
    if (!el.isConnected) return el;
    const flush = () => flushSync(() => {});
    window.addEventListener("click", flush, { once: true });
    try {
      el.dispatchEvent(new window.MouseEvent("click", { bubbles: true, cancelable: true, composed: true, button: 0, detail: 1 }));
    } finally {
      window.removeEventListener("click", flush);
    }
    return el;
  }

  function keyClick(target) {
    const el = resolveTarget(target);
    el.focus?.();
    const flush = () => flushSync(() => {});
    window.addEventListener("click", flush, { once: true });
    try {
      el.dispatchEvent(new window.MouseEvent("click", { bubbles: true, cancelable: true, detail: 0 }));
    } finally {
      window.removeEventListener("click", flush);
    }
    return el;
  }

  function type(input, value) {
    const proto = input.tagName === "TEXTAREA" ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, "value").set.call(input, value);
    input.dispatchEvent(new window.Event("input", { bubbles: true }));
    return input;
  }

  function press(key, target = document.activeElement ?? document.body, init = {}) {
    const down = new window.KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...init });
    target.dispatchEvent(down);
    target.dispatchEvent(new window.KeyboardEvent("keyup", { key, bubbles: true, cancelable: true, ...init }));
    return down;
  }

  function setViewport(next) {
    state.width = next;
    Object.defineProperty(window, "innerWidth", { configurable: true, writable: true, value: next });
    window.dispatchEvent(new window.Event("resize"));
    for (const l of [...(state.media ?? [])]) {
      const now = state.mediaMatches(l.mql.media);
      if (now === l.was) continue;
      l.was = now;
      l.fn({ matches: now, media: l.mql.media });
    }
  }
  function setVisibility(hidden) {
    Object.defineProperty(document, "hidden", { configurable: true, get: () => hidden });
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => (hidden ? "hidden" : "visible") });
    document.dispatchEvent(new window.Event("visibilitychange"));
  }
  function setOnline(online) {
    Object.defineProperty(window.navigator, "onLine", { configurable: true, get: () => online });
    window.dispatchEvent(new window.Event(online ? "online" : "offline"));
  }

  let unmounted = false;
  function unmount() {
    if (unmounted) return;
    unmounted = true;
    try {
      root.unmount();
    } catch {}
    container.remove();
    queryClient.clear();
    delete document.hidden;
    delete document.visibilityState;
    delete window.navigator.onLine;
    // Radix portals live outside the container.
    document.body.innerHTML = "";
    document.body.removeAttribute("style");
    document.body.removeAttribute("data-scroll-locked");
  }

  return {
    window,
    document,
    container,
    queryClient,
    location: () => (spy.loc ? `${spy.loc.pathname}${spy.loc.search}` : null),
    navigate: (to) => flushSync(() => spy.navigate(to)),
    route: () => {
      const el = document.querySelector("[data-ct-route]");
      return el ? { pattern: el.getAttribute("data-ct-route"), path: el.getAttribute("data-ct-path") } : null;
    },
    setSupabase: (client) => {
      globalThis.__ctSupabase = client;
    },
    waitFor,
    finishExitAnimations,
    click,
    keyClick,
    type,
    press,
    text,
    allText,
    getByRole,
    queryByRole,
    getAllByRole,
    getByText,
    queryByText,
    getAllByText,
    getByLabel,
    buttons,
    setViewport,
    setVisibility,
    setOnline,
    clipboard: state.clipboard,
    scrolls: state.scrolls,
    sleep,
    html: () => container.innerHTML,
    unmount,
  };
}
