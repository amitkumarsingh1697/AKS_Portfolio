import "@fontsource/inter/400.css";
import "@fontsource/inter/600.css";
import "@fontsource/inter/800.css";
import "@fontsource/jetbrains-mono/400.css";
import "@fontsource/jetbrains-mono/600.css";
import "./styles.css";

import { gsap } from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";

gsap.registerPlugin(ScrollTrigger);

const root = document.documentElement;
root.classList.add("js");

/* ------------------------------------------------------------------ */
/* Motion preference: OS setting, overridable by the on-page toggle    */
/* ------------------------------------------------------------------ */
const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
const stored = (() => { try { return localStorage.getItem("aks-motion"); } catch { return null; } })();
let reduced = stored ? stored === "off" : mq.matches;
const motionBtn = document.getElementById("motionToggle");

function applyMotion() {
  root.classList.toggle("reduce-motion", reduced);
  motionBtn.setAttribute("aria-pressed", String(reduced));
  motionBtn.querySelector(".motion-toggle__label").textContent = reduced ? "Motion: off" : "Motion: on";
  scene?.setReducedMotion(reduced);
  if (reduced) gsap.set(".panel", { clearProps: "all" });
}
motionBtn.addEventListener("click", () => {
  reduced = !reduced;
  try { localStorage.setItem("aks-motion", reduced ? "off" : "on"); } catch {}
  applyMotion();
  if (!reduced) setupReveals();
});
mq.addEventListener?.("change", (e) => { if (!stored) { reduced = e.matches; applyMotion(); } });

/* ------------------------------------------------------------------ */
/* 3D scene (lazy-loaded; falls back to a CSS blueprint without WebGL) */
/* ------------------------------------------------------------------ */
let scene = null;
const hud = {
  module: document.getElementById("hudModule"),
  progress: document.getElementById("hudProgress"),
  bar: document.getElementById("hudBar"),
  cam: document.getElementById("hudCam"),
  fps: document.getElementById("hudFps"),
};
let fpsAcc = 0, fpsFrames = 0;

async function initScene() {
  const { EngineeringScene, webglAvailable } = await import("./scene.js");
  if (!webglAvailable()) { root.classList.add("no-webgl"); return; }
  try {
    scene = new EngineeringScene(document.getElementById("scene"), {
      reducedMotion: reduced,
      onFrame: (cam, dt) => {
        if (dt) { fpsAcc += dt; fpsFrames++; }
        if (fpsAcc > 0.5) { hud.fps.textContent = `${Math.round(fpsFrames / fpsAcc)} fps`; fpsAcc = 0; fpsFrames = 0; }
        hud.cam.textContent = `${cam.x.toFixed(1)} ${cam.y.toFixed(1)} ${cam.z.toFixed(1)}`;
      },
    });
    scene.setProgress(currentProgress());
    scene.start();
  } catch (err) {
    console.warn("WebGL scene failed, using fallback:", err);
    root.classList.add("no-webgl");
  }
}

/* ------------------------------------------------------------------ */
/* Scroll → section progress                                           */
/* ------------------------------------------------------------------ */
const sections = [...document.querySelectorAll(".module")];
const navLinks = [...document.querySelectorAll(".bus a")];

function currentProgress() {
  // Section i is "docked" when its top reaches the top of the viewport.
  const y = window.scrollY + 1;
  const maxScroll = document.documentElement.scrollHeight - window.innerHeight;
  if (window.scrollY >= maxScroll - 2) return sections.length - 1; // last section may be shorter than the viewport
  for (let i = 0; i < sections.length - 1; i++) {
    const a = sections[i].offsetTop, b = sections[i + 1].offsetTop;
    if (y < b) return i + Math.max(0, Math.min(1, (y - a) / (b - a)));
  }
  return sections.length - 1;
}

let activeIdx = -1;
function onScroll() {
  const p = currentProgress();
  scene?.setProgress(p);
  const total = sections.length - 1;
  hud.progress.textContent = String(Math.round((p / total) * 100)).padStart(3, "0") + "%";
  hud.bar.style.width = `${(p / total) * 100}%`;
  const idx = Math.round(p);
  if (idx !== activeIdx) {
    activeIdx = idx;
    hud.module.textContent = String(idx).padStart(2, "0");
    navLinks.forEach((a, i) => a.setAttribute("aria-current", i === idx ? "true" : "false"));
    const link = navLinks[idx];
    link?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  }
}
let ticking = false;
window.addEventListener("scroll", () => {
  if (ticking) return;
  ticking = true;
  requestAnimationFrame(() => { onScroll(); ticking = false; });
}, { passive: true });
window.addEventListener("resize", () => { onScroll(); ScrollTrigger.refresh(); });

/* ------------------------------------------------------------------ */
/* Pointer → parallax + card tilt                                      */
/* ------------------------------------------------------------------ */
window.addEventListener("pointermove", (e) => {
  if (reduced) return;
  scene?.setPointer((e.clientX / window.innerWidth) * 2 - 1, -((e.clientY / window.innerHeight) * 2 - 1));
}, { passive: true });

document.querySelectorAll("[data-tilt]").forEach((card) => {
  card.addEventListener("pointermove", (e) => {
    if (reduced || e.pointerType !== "mouse") return;
    const r = card.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width - 0.5, y = (e.clientY - r.top) / r.height - 0.5;
    gsap.to(card, { rotateY: x * 8, rotateX: -y * 8, transformPerspective: 700, duration: 0.4, ease: "power2.out" });
  });
  card.addEventListener("pointerleave", () => gsap.to(card, { rotateX: 0, rotateY: 0, duration: 0.6, ease: "power3.out" }));
});

/* ------------------------------------------------------------------ */
/* Keyboard navigation: 0–6 jump to module, J/K next/previous          */
/* ------------------------------------------------------------------ */
function goTo(i) {
  const idx = Math.max(0, Math.min(sections.length - 1, i));
  const target = sections[idx];
  target.scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "start" });
  // Move focus to the heading for screen-reader and keyboard users.
  const h = target.querySelector("h1, h2");
  if (h) { h.setAttribute("tabindex", "-1"); h.focus({ preventScroll: true }); }
  history.replaceState(null, "", `#${target.id}`);
}
window.addEventListener("keydown", (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const tag = (e.target.tagName || "").toLowerCase();
  if (["input", "textarea", "select"].includes(tag) || e.target.isContentEditable) return;
  if (/^[0-6]$/.test(e.key)) { e.preventDefault(); goTo(Number(e.key)); }
  else if (e.key === "j" || e.key === "J") { e.preventDefault(); goTo(Math.round(currentProgress()) + 1); }
  else if (e.key === "k" || e.key === "K") { e.preventDefault(); goTo(Math.round(currentProgress()) - 1); }
});
navLinks.forEach((a) => a.addEventListener("click", (e) => { e.preventDefault(); goTo(Number(a.dataset.idx)); }));

/* ------------------------------------------------------------------ */
/* Panel reveals                                                       */
/* ------------------------------------------------------------------ */
let revealsSet = false;
function setupReveals() {
  if (reduced || revealsSet) return;
  revealsSet = true;
  document.querySelectorAll(".module .panel").forEach((panel) => {
    panel.classList.add("will-reveal");
    gsap.to(panel, {
      opacity: 1, y: 0, duration: 0.9, ease: "power3.out",
      scrollTrigger: { trigger: panel, start: "top 85%", once: true },
      onComplete: () => panel.classList.remove("will-reveal"),
    });
    const items = panel.querySelectorAll(".layer, .card, .ninety li, .spec-grid div");
    if (items.length) {
      gsap.from(items, {
        opacity: 0, y: 18, duration: 0.6, stagger: 0.06, ease: "power2.out",
        scrollTrigger: { trigger: panel, start: "top 75%", once: true },
      });
    }
  });
}

/* ------------------------------------------------------------------ */
/* Typed role line (About)                                             */
/* ------------------------------------------------------------------ */
function typeRoles() {
  const el = document.getElementById("typeRole");
  const roles = ["Senior Java Full Stack Engineer", "AI & Agentic Software Development", "Cloud & System Design", "Tech Lead · 10+ team"];
  if (reduced) { el.textContent = roles[0]; return; }
  let r = 0, c = roles[0].length, deleting = true;
  const step = () => {
    if (reduced) { el.textContent = roles[0]; return; }
    const word = roles[r];
    if (deleting) { c--; if (c <= 0) { deleting = false; r = (r + 1) % roles.length; } }
    else { c++; if (c >= roles[r].length) { deleting = true; setTimeout(step, 1800); el.textContent = roles[r]; return; } }
    el.textContent = roles[r].slice(0, Math.max(c, 0)) || " ";
    setTimeout(step, deleting ? 28 : 55);
  };
  setTimeout(step, 2400);
}

/* ------------------------------------------------------------------ */
/* Boot sequence                                                       */
/* ------------------------------------------------------------------ */
function boot() {
  const el = document.getElementById("boot");
  const seen = (() => { try { return sessionStorage.getItem("aks-booted"); } catch { return null; } })();
  if (reduced || seen) { root.classList.add("boot-seen"); return Promise.resolve(); }
  const log = document.getElementById("bootLog");
  const lines = [
    ["[ 0.000] AKS/sys bootloader v2026.11", ""],
    ["[ 0.112] mounting /experience ............... ", "ok", "4 layers"],
    ["[ 0.241] linking /projects .................. ", "ok", "5 units"],
    ["[ 0.388] loading jvm runtime java-21 ........ ", "ok", ""],
    ["[ 0.502] attaching llm gateway (fallback) ... ", "ok", ""],
    ["[ 0.640] routing traces between modules ..... ", "ok", ""],
    ["[ 0.771] calibrating camera rig ............. ", "ok", ""],
    ["[ 0.900] system online. welcome.", "warn"],
  ];
  return new Promise((resolve) => {
    let i = 0, done = false;
    const finish = () => {
      if (done) return; done = true;
      el.classList.add("is-done");
      try { sessionStorage.setItem("aks-booted", "1"); } catch {}
      window.removeEventListener("keydown", finish); el.removeEventListener("click", finish);
      setTimeout(() => { root.classList.add("boot-seen"); resolve(); }, 600);
    };
    window.addEventListener("keydown", finish, { once: true });
    el.addEventListener("click", finish, { once: true });
    const next = () => {
      if (done) return;
      if (i >= lines.length) { setTimeout(finish, 450); return; }
      const [text, cls, note] = lines[i++];
      const row = document.createElement("div");
      row.textContent = text;
      if (cls === "ok") { const s = document.createElement("span"); s.className = "ok"; s.textContent = `[ OK ]${note ? "  " + note : ""}`; row.append(s); }
      if (cls === "warn") row.className = "warn";
      log.append(row);
      setTimeout(next, 170);
    };
    next();
  });
}

/* ------------------------------------------------------------------ */
/* Start                                                               */
/* ------------------------------------------------------------------ */
document.getElementById("year").textContent = new Date().getFullYear();
applyMotion();
onScroll();
initScene();
boot().then(() => { setupReveals(); typeRoles(); });
