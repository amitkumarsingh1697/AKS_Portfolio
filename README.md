# AKS/sys — 3D engineering portfolio

A motion-layered portfolio for **Amit Kumar Singh**, built as an "engineered system":
every section is a wireframe module in a 3D blueprint diagram, wired together by circuit
traces carrying data pulses. Scrolling (or pressing a key) flies the camera from module to
module, while the content sits in instrument-panel overlays that stay fully readable.

| # | Section | 3D module |
|---|---------|-----------|
| 00 | About | Reactor core: icosahedron shell, amber kernel, orbit rings |
| 01 | Experience | Four stacked PCB layers joined by vias (one per employer) |
| 02 | Projects | Five units of different footprints wired to a hub |
| 03 | Resume | A document drawn as a blueprint sheet with dimension lines |
| 04 | Cover Letter | An envelope whose flap opens and closes |
| 05 | GitHub | A commit graph: trunk with branches that fork and merge |
| 06 | LinkedIn | A network graph around a central node |

## Stack

- [Three.js](https://threejs.org) 0.170: the 3D scene (lines, points, fog; no textures or models to download)
- [GSAP](https://gsap.com) 3.12 + ScrollTrigger: panel reveals and card tilt
- [Vite](https://vitejs.dev) 5: dev server and production build
- Self-hosted fonts via `@fontsource` (Inter, JetBrains Mono): no external font requests

## Run locally

Requires Node.js 18+ (20 or 22 recommended).

```bash
npm install
npm run dev        # http://localhost:5173
```

Production build:

```bash
npm run build      # outputs to dist/
npm run preview    # serves dist/ at http://localhost:4173
```

## Deploy

`dist/` is a static site with relative paths, so it runs on any static host.

- **Netlify:** connect the repo; `netlify.toml` already sets `npm run build` → `dist`.
  Or drag the `dist/` folder onto app.netlify.com/drop.
- **Vercel:** import the repo; it detects Vite automatically (build `npm run build`, output `dist`).
- **GitHub Pages:** run `npm run build` and publish `dist/` (e.g. with the `peaceiris/actions-gh-pages` action).
- **Cloudflare Pages:** build command `npm run build`, output directory `dist`.

## File structure

```
portfolio/
├── index.html            # ALL page content lives here (edit text here)
├── public/
│   └── docs/
│       ├── resume.pdf        # served at /docs/resume.pdf
│       ├── resume.docx
│       └── cover-letter.pdf
├── src/
│   ├── main.js           # scroll → camera, keyboard nav, boot sequence, reveals, motion toggle
│   ├── scene.js          # Three.js scene: modules, traces, pulses, parallax layers, camera rig
│   └── styles.css        # blueprint / instrument-panel theme, responsive + reduced-motion rules
├── netlify.toml
├── vite.config.js
└── package.json
```

## Editing content

- All text is in `index.html`. Anything still to supply is wrapped in
  `<mark class="ph">[PLACEHOLDER: …]</mark>` and shows on the page as an amber dashed tag.
  **Search for `PLACEHOLDER`** to find them all. Current placeholders:
  - Repository URLs for BeatMind, CodeAtlas and ClipForge (Projects)
  - Public/private status of four repos (GitHub terminal)
  - Your typical response time (LinkedIn & contact)
- To update the resume or cover letter, replace the files in `public/docs/` (keep the file names).
- The rotating role line in About is the `roles` array in `src/main.js` (`typeRoles`).
- Boot-log lines are the `lines` array in `src/main.js` (`boot`).
- Module shapes, colours and camera framing are in `src/scene.js` (`COLORS`, `#build…`, `#station`).

Your phone number is deliberately left off this public site; add it in the LinkedIn section if you want it shown.

## Navigation

- Scroll, or use the section bar at the top.
- Keys: `0`–`6` jump to a module, `J` / `K` next / previous. `Tab` moves through every link and button.
- "Skip to content" appears on the first `Tab` press.

## Accessibility & performance

- **Content is plain HTML**, not drawn in WebGL: readable by screen readers, searchable, printable.
  The canvas is `aria-hidden`.
- **Reduced motion:** respects `prefers-reduced-motion`. The *Motion* toggle in the header overrides
  it per visitor (saved in `localStorage`). With motion off, the camera snaps to each section,
  ambient animation, boot sequence, typing effect and reveals are disabled, and the scene renders
  only when something changes.
- **No WebGL:** the page detects it and shows a CSS blueprint grid instead; all content and navigation still work.
- **Keyboard:** visible focus rings, logical tab order, headings receive focus after a jump.
- **Performance:** the 3D code is lazy-loaded in a separate chunk after the page is readable; pixel ratio capped at 1.75;
  line geometry only (no textures); rendering pauses when the tab is hidden; a single
  animation loop drives everything.
- **Mobile:** panels go full width and opaque, the camera centres each module behind the panel,
  and card tilt is mouse-only.

## Browser support

Current Chrome, Edge, Firefox and Safari (desktop and mobile). Older browsers without WebGL get the fallback.
