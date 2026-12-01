import * as THREE from "three";

/**
 * EngineeringScene
 * A blueprint-style 3D "system diagram": one wireframe module per section,
 * wired together by circuit traces carrying data pulses. The camera travels
 * between module stations as the page scrolls.
 *
 * Layers (back to front) move at different rates for parallax:
 *   1. blueprint grid floor + back grid   (slowest)
 *   2. module wireframes + traces         (camera-locked)
 *   3. drifting measurement dust          (fastest, reacts to cursor)
 */

const COLORS = {
  bg: 0x07131f,
  line: 0x5ec8ff,
  amber: 0xffb547,
  ok: 0x6dffc0,
  grid: 0x174463,
  gridFine: 0x0e2c44,
};

const SPACING = 26; // distance between modules along -Z

export class EngineeringScene {
  constructor(canvas, { reducedMotion = false, onFrame } = {}) {
    this.canvas = canvas;
    this.reduced = reducedMotion;
    this.onFrame = onFrame;
    this.progress = 0;           // 0 .. modules-1 (float)
    this.pointer = new THREE.Vector2(0, 0);
    this.pointerSmooth = new THREE.Vector2(0, 0);
    this.clock = new THREE.Clock();
    this.running = false;
    this.needsRender = true;
    this.modules = [];
    this.pulses = [];

    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
    this.renderer.setClearColor(COLORS.bg, 1);

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.Fog(COLORS.bg, 18, 70);

    this.camera = new THREE.PerspectiveCamera(48, 1, 0.1, 200);
    this.lookTarget = new THREE.Vector3();
    this.lookCurrent = new THREE.Vector3();

    this.#buildBackdrop();
    this.#buildModules();
    this.#buildTraces();
    this.#buildDust();

    this.resize();
    this.#placeCameraInstant();

    this._onResize = () => this.resize();
    this._onVisibility = () => (document.hidden ? this.stop() : this.start());
    window.addEventListener("resize", this._onResize);
    document.addEventListener("visibilitychange", this._onVisibility);
  }

  /* ------------------------------------------------------------------ */
  /* Public API                                                          */
  /* ------------------------------------------------------------------ */
  setProgress(p) {
    this.progress = THREE.MathUtils.clamp(p, 0, this.modules.length - 1);
    this.needsRender = true;
  }
  setPointer(nx, ny) {
    // nx, ny in [-1, 1]
    this.pointer.set(nx, ny);
    this.needsRender = true;
  }
  setReducedMotion(on) {
    this.reduced = on;
    if (on) this.#placeCameraInstant();
    this.needsRender = true;
  }
  start() {
    if (this.running) return;
    this.running = true;
    this.clock.getDelta();
    const loop = () => {
      if (!this.running) return;
      this.#tick();
      this.raf = requestAnimationFrame(loop);
    };
    this.raf = requestAnimationFrame(loop);
  }
  stop() {
    this.running = false;
    cancelAnimationFrame(this.raf);
  }
  resize() {
    const w = window.innerWidth, h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    // Narrow screens: pull the camera back and centre the module behind the panel.
    this.compact = w < 820;
    this.camera.fov = this.compact ? 58 : 48;
    this.camera.updateProjectionMatrix();
    this.needsRender = true;
  }
  dispose() {
    this.stop();
    window.removeEventListener("resize", this._onResize);
    document.removeEventListener("visibilitychange", this._onVisibility);
    this.scene.traverse((o) => {
      o.geometry?.dispose?.();
      if (o.material) [].concat(o.material).forEach((m) => m.dispose());
    });
    this.renderer.dispose();
  }

  /* ------------------------------------------------------------------ */
  /* Construction                                                        */
  /* ------------------------------------------------------------------ */
  #mat(color = COLORS.line, opacity = 1) {
    return new THREE.LineBasicMaterial({ color, transparent: true, opacity, fog: true });
  }
  #edges(geometry, color, opacity) {
    const l = new THREE.LineSegments(new THREE.EdgesGeometry(geometry), this.#mat(color, opacity));
    geometry.dispose();
    return l;
  }
  #polyline(points, color, opacity) {
    const g = new THREE.BufferGeometry().setFromPoints(points);
    return new THREE.Line(g, this.#mat(color, opacity));
  }
  #circle(r, color, opacity, seg = 96) {
    const pts = [];
    for (let i = 0; i <= seg; i++) {
      const a = (i / seg) * Math.PI * 2;
      pts.push(new THREE.Vector3(Math.cos(a) * r, 0, Math.sin(a) * r));
    }
    return this.#polyline(pts, color, opacity);
  }
  #dots(points, color, size = 0.12) {
    const g = new THREE.BufferGeometry().setFromPoints(points);
    return new THREE.Points(g, new THREE.PointsMaterial({ color, size, sizeAttenuation: true, transparent: true, opacity: 1 }));
  }

  #buildBackdrop() {
    const floor = new THREE.GridHelper(420, 210, COLORS.gridFine, COLORS.gridFine);
    floor.position.set(0, -5, -SPACING * 3);
    floor.material.transparent = true; floor.material.opacity = 0.55;
    const major = new THREE.GridHelper(420, 42, COLORS.grid, COLORS.grid);
    major.position.copy(floor.position).add(new THREE.Vector3(0, 0.01, 0));
    major.material.transparent = true; major.material.opacity = 0.7;
    this.backdrop = new THREE.Group();
    this.backdrop.add(floor, major);

    // A distant vertical "drawing sheet" grid gives depth when looking ahead.
    const back = new THREE.GridHelper(240, 60, COLORS.gridFine, COLORS.gridFine);
    back.rotation.x = Math.PI / 2;
    back.position.set(0, 20, -SPACING * 7 - 40);
    back.material.transparent = true; back.material.opacity = 0.35;
    this.backdrop.add(back);
    this.scene.add(this.backdrop);
  }

  #modulePosition(i) {
    // Weave left/right as the system recedes, like a routed schematic.
    const xs = [3, -2, 3.5, -1.5, 3, -2, 3];
    const ys = [0.6, 0.2, 0.6, 0.4, 0.5, 0.3, 0.6];
    return new THREE.Vector3(xs[i], ys[i], -i * SPACING);
  }

  #buildModules() {
    const builders = [
      this.#modCore, this.#modLayers, this.#modCluster, this.#modSheet,
      this.#modEnvelope, this.#modCommitGraph, this.#modNetwork,
    ];
    builders.forEach((build, i) => {
      const group = new THREE.Group();
      group.position.copy(this.#modulePosition(i));
      const spin = build.call(this, group);
      // Base plate + label ticks: every module sits on a "mount".
      const plate = this.#circle(3.6, COLORS.line, 0.25);
      plate.position.y = -3.2;
      const ticks = [];
      for (let k = 0; k < 24; k++) {
        const a = (k / 24) * Math.PI * 2, r1 = 3.6, r2 = k % 6 === 0 ? 4.1 : 3.85;
        ticks.push(new THREE.Vector3(Math.cos(a) * r1, -3.2, Math.sin(a) * r1), new THREE.Vector3(Math.cos(a) * r2, -3.2, Math.sin(a) * r2));
      }
      const tickLines = new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(ticks), this.#mat(COLORS.line, 0.35));
      group.add(plate, tickLines);
      this.scene.add(group);
      this.modules.push({ group, spin: spin || (() => {}), focus: 0 });
    });
  }

  // 00 About — a reactor-like core: icosahedron shell, amber kernel, orbit rings.
  #modCore(g) {
    const shell = this.#edges(new THREE.IcosahedronGeometry(2.3, 1), COLORS.line, 0.9);
    const kernel = this.#edges(new THREE.OctahedronGeometry(0.9, 0), COLORS.amber, 1);
    const rings = new THREE.Group();
    [3.0, 3.4].forEach((r, k) => {
      const c = this.#circle(r, k ? COLORS.amber : COLORS.line, 0.55);
      c.rotation.x = k ? 1.1 : -0.5; c.rotation.z = k ? 0.4 : -0.3;
      rings.add(c);
    });
    const sats = this.#dots([new THREE.Vector3(3.0, 0, 0), new THREE.Vector3(-3.4, 0, 0)], COLORS.amber, 0.25);
    rings.add(sats);
    g.add(shell, kernel, rings);
    return (t, dt) => {
      shell.rotation.y += dt * 0.25; shell.rotation.x += dt * 0.08;
      kernel.rotation.y -= dt * 0.9; kernel.rotation.z += dt * 0.4;
      rings.rotation.y += dt * 0.35;
    };
  }

  // 01 Experience — four stacked PCB layers joined by vias; top layer in amber.
  #modLayers(g) {
    const layers = [];
    for (let k = 0; k < 4; k++) {
      const plate = this.#edges(new THREE.BoxGeometry(5.4, 0.12, 3.6), k === 3 ? COLORS.amber : COLORS.line, k === 3 ? 1 : 0.75);
      plate.position.y = -2 + k * 1.25;
      // circuit traces etched on each layer
      const traces = [];
      for (let s = 0; s < 4; s++) {
        const z = -1.4 + s * 0.9;
        traces.push(new THREE.Vector3(-2.4, 0.07, z), new THREE.Vector3(-0.4 + s * 0.3, 0.07, z),
                    new THREE.Vector3(-0.4 + s * 0.3, 0.07, z), new THREE.Vector3(0.3 + s * 0.3, 0.07, z + 0.4),
                    new THREE.Vector3(0.3 + s * 0.3, 0.07, z + 0.4), new THREE.Vector3(2.4, 0.07, z + 0.4));
      }
      plate.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(traces), this.#mat(COLORS.line, 0.35)));
      layers.push(plate); g.add(plate);
    }
    const vias = [];
    [[-2.2, -1.4], [2.2, -1.4], [-2.2, 1.4], [2.2, 1.4], [0, 0]].forEach(([x, z]) => {
      vias.push(new THREE.Vector3(x, -2, z), new THREE.Vector3(x, 1.75, z));
    });
    g.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(vias), this.#mat(COLORS.line, 0.4)));
    return (t) => {
      layers.forEach((l, k) => { l.position.y = -2 + k * 1.25 + Math.sin(t * 0.8 + k) * 0.06; });
      g.rotation.y = Math.sin(t * 0.2) * 0.35 + 0.5;
    };
  }

  // 02 Projects — five units of different footprints wired to a hub.
  #modCluster(g) {
    const hub = this.#edges(new THREE.CylinderGeometry(0.7, 0.7, 0.5, 8), COLORS.amber, 1);
    g.add(hub);
    const units = [];
    const sizes = [[1.4, 1.4, 1.4], [1.1, 1.9, 1.1], [1.7, 0.9, 1.2], [1.0, 1.0, 1.6], [1.3, 1.2, 1.0]];
    const wires = [];
    sizes.forEach((s, k) => {
      const a = (k / 5) * Math.PI * 2;
      const u = this.#edges(new THREE.BoxGeometry(...s), COLORS.line, 0.9);
      u.position.set(Math.cos(a) * 3, Math.sin(k * 1.7) * 0.6, Math.sin(a) * 3);
      units.push(u); g.add(u);
      wires.push(new THREE.Vector3(0, 0, 0), new THREE.Vector3(u.position.x, 0, 0),
                 new THREE.Vector3(u.position.x, 0, 0), u.position.clone());
    });
    g.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(wires), this.#mat(COLORS.line, 0.35)));
    return (t, dt) => {
      g.rotation.y += dt * 0.15;
      units.forEach((u, k) => { u.rotation.y += dt * (0.2 + k * 0.05); u.position.y = Math.sin(t * 0.9 + k * 1.7) * 0.6; });
    };
  }

  // 03 Resume — a document drawn as a blueprint sheet with dimension lines.
  #modSheet(g) {
    const w = 3.4, h = 4.4;
    const sheet = new THREE.Group();
    sheet.add(this.#edges(new THREE.PlaneGeometry(w, h), COLORS.line, 0.95));
    const rows = [];
    for (let k = 0; k < 14; k++) {
      const y = h / 2 - 0.5 - k * 0.28;
      const len = k === 0 ? 2.2 : k % 4 === 0 ? 1.2 : 2.6 - (k % 3) * 0.3;
      rows.push(new THREE.Vector3(-w / 2 + 0.3, y, 0.01), new THREE.Vector3(-w / 2 + 0.3 + len, y, 0.01));
    }
    sheet.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(rows), this.#mat(COLORS.line, 0.45)));
    const header = this.#polyline([new THREE.Vector3(-w / 2 + 0.3, h / 2 - 0.25, 0.02), new THREE.Vector3(w / 2 - 0.3, h / 2 - 0.25, 0.02)], COLORS.amber, 1);
    sheet.add(header);
    // dimension lines with end ticks
    const dims = [
      new THREE.Vector3(-w / 2, h / 2 + 0.35, 0), new THREE.Vector3(w / 2, h / 2 + 0.35, 0),
      new THREE.Vector3(-w / 2, h / 2 + 0.2, 0), new THREE.Vector3(-w / 2, h / 2 + 0.5, 0),
      new THREE.Vector3(w / 2, h / 2 + 0.2, 0), new THREE.Vector3(w / 2, h / 2 + 0.5, 0),
      new THREE.Vector3(w / 2 + 0.35, -h / 2, 0), new THREE.Vector3(w / 2 + 0.35, h / 2, 0),
      new THREE.Vector3(w / 2 + 0.2, -h / 2, 0), new THREE.Vector3(w / 2 + 0.5, -h / 2, 0),
      new THREE.Vector3(w / 2 + 0.2, h / 2, 0), new THREE.Vector3(w / 2 + 0.5, h / 2, 0),
    ];
    sheet.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(dims), this.#mat(COLORS.amber, 0.7)));
    // a second sheet behind, offset: page 2
    const back = this.#edges(new THREE.PlaneGeometry(w, h), COLORS.line, 0.35);
    back.position.set(0.5, -0.4, -0.6);
    g.add(back, sheet);
    return (t) => { g.rotation.y = -0.35 + Math.sin(t * 0.4) * 0.15; sheet.position.y = Math.sin(t * 0.8) * 0.12; };
  }

  // 04 Cover letter — an envelope whose flap opens and closes.
  #modEnvelope(g) {
    const w = 4.4, h = 2.8;
    const body = this.#edges(new THREE.BoxGeometry(w, h, 0.12), COLORS.line, 0.95);
    const v = this.#polyline([new THREE.Vector3(-w / 2, -h / 2, 0.07), new THREE.Vector3(0, -0.1, 0.07), new THREE.Vector3(w / 2, -h / 2, 0.07)], COLORS.line, 0.5);
    const flapPivot = new THREE.Group();
    flapPivot.position.set(0, h / 2, 0.06);
    const flap = this.#polyline([new THREE.Vector3(-w / 2, 0, 0), new THREE.Vector3(0, -1.6, 0), new THREE.Vector3(w / 2, 0, 0)], COLORS.amber, 1);
    flapPivot.add(flap);
    const letter = this.#edges(new THREE.PlaneGeometry(w - 0.6, h - 0.3), COLORS.line, 0.6);
    letter.position.z = -0.02;
    g.add(body, v, flapPivot, letter);
    return (t) => {
      const open = (Math.sin(t * 0.7) + 1) / 2; // 0..1
      flapPivot.rotation.x = -open * Math.PI * 0.95;
      letter.position.y = open * 1.3;
      g.rotation.y = Math.sin(t * 0.3) * 0.3 - 0.2;
    };
  }

  // 05 GitHub — a commit graph: trunk with branches that fork and merge.
  #modCommitGraph(g) {
    const commits = [];
    const lines = [];
    const trunkX = 0;
    for (let k = 0; k < 9; k++) commits.push(new THREE.Vector3(trunkX, -3 + k * 0.75, 0));
    lines.push(this.#polyline(commits, COLORS.line, 0.9));
    const branch = (from, to, dx, dz, color) => {
      const a = commits[from], b = commits[to];
      const pts = [a.clone(), new THREE.Vector3(dx, a.y + 0.4, dz), new THREE.Vector3(dx, b.y - 0.4, dz), b.clone()];
      const mids = [new THREE.Vector3(dx, a.y + 0.9, dz), new THREE.Vector3(dx, (a.y + b.y) / 2, dz)];
      lines.push(this.#polyline(pts, color, 0.85));
      return mids;
    };
    const extra = [
      ...branch(1, 4, 1.6, 0.6, COLORS.amber),
      ...branch(3, 7, -1.5, -0.4, COLORS.ok),
      ...branch(5, 8, 1.2, -1.2, COLORS.line),
    ];
    lines.forEach((l) => g.add(l));
    const dots = this.#dots([...commits, ...extra], COLORS.amber, 0.28);
    g.add(dots);
    return (t, dt) => { g.rotation.y += dt * 0.3; dots.material.size = 0.26 + Math.sin(t * 3) * 0.04; };
  }

  // 06 LinkedIn — a network graph: nearest-neighbour edges around a central node.
  #modNetwork(g) {
    const pts = [];
    let seed = 11;
    const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let k = 0; k < 22; k++) {
      const u = rand() * 2 - 1, th = rand() * Math.PI * 2, r = 2 + rand() * 1.2;
      const s = Math.sqrt(1 - u * u);
      pts.push(new THREE.Vector3(Math.cos(th) * s * r, u * r * 0.8, Math.sin(th) * s * r));
    }
    const edges = [];
    pts.forEach((p, i) => {
      const near = pts.map((q, j) => [j, p.distanceTo(q)]).filter(([j]) => j !== i).sort((a, b) => a[1] - b[1]).slice(0, 2);
      near.forEach(([j]) => edges.push(p, pts[j]));
      if (i % 3 === 0) edges.push(p, new THREE.Vector3(0, 0, 0));
    });
    g.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(edges), this.#mat(COLORS.line, 0.5)));
    g.add(this.#dots(pts, COLORS.line, 0.22));
    const center = this.#edges(new THREE.IcosahedronGeometry(0.55, 0), COLORS.amber, 1);
    g.add(center);
    return (t, dt) => { g.rotation.y += dt * 0.12; center.rotation.y -= dt * 0.8; center.scale.setScalar(1 + Math.sin(t * 2) * 0.08); };
  }

  #buildTraces() {
    // Manhattan-routed traces on a board below the modules, with pulses.
    const boardY = -3.2;
    const pulseGeo = new THREE.SphereGeometry(0.09, 8, 8);
    const pulseMat = new THREE.MeshBasicMaterial({ color: COLORS.amber, fog: true });
    for (let i = 0; i < this.modules.length - 1; i++) {
      const a = this.modules[i].group.position, b = this.modules[i + 1].group.position;
      const midZ = (a.z + b.z) / 2;
      const pts = [
        new THREE.Vector3(a.x, boardY, a.z - 3.6),
        new THREE.Vector3(a.x, boardY, midZ),
        new THREE.Vector3(b.x, boardY, midZ),
        new THREE.Vector3(b.x, boardY, b.z + 3.6),
      ];
      // a parallel second lane, offset, like a differential pair
      const off = new THREE.Vector3(0.35, 0, 0);
      this.scene.add(this.#polyline(pts, COLORS.line, 0.45));
      this.scene.add(this.#polyline(pts.map((p) => p.clone().add(off)), COLORS.line, 0.2));
      // via pads at the corners
      this.scene.add(this.#dots(pts, COLORS.line, 0.2));

      const path = new THREE.CurvePath();
      for (let k = 0; k < pts.length - 1; k++) path.add(new THREE.LineCurve3(pts[k], pts[k + 1]));
      for (let k = 0; k < 3; k++) {
        const m = new THREE.Mesh(pulseGeo, pulseMat);
        this.scene.add(m);
        this.pulses.push({ mesh: m, path, t: k / 3, speed: 0.12 + k * 0.02 });
      }
    }
  }

  #buildDust() {
    const n = 700, arr = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      arr[i * 3] = (Math.random() - 0.5) * 60;
      arr[i * 3 + 1] = (Math.random() - 0.3) * 24;
      arr[i * 3 + 2] = 10 - Math.random() * (SPACING * 7 + 20);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(arr, 3));
    this.dust = new THREE.Points(g, new THREE.PointsMaterial({ color: COLORS.line, size: 0.06, transparent: true, opacity: 0.55, fog: true }));
    this.scene.add(this.dust);
  }

  /* ------------------------------------------------------------------ */
  /* Camera                                                              */
  /* ------------------------------------------------------------------ */
  #station(i, out = new THREE.Vector3(), look = new THREE.Vector3()) {
    const p = this.modules[i].group.position;
    // Desktop: frame the module on the right so the panel can sit on the left.
    const side = this.compact ? 0 : -5.2;
    out.set(p.x + side, p.y + 2.2, p.z + (this.compact ? 17 : 14));
    look.set(p.x + side, p.y + 0.2, p.z);
    return out;
  }
  #targetFor(progress, pos, look) {
    const i = Math.floor(progress), f = progress - i;
    const j = Math.min(i + 1, this.modules.length - 1);
    const e = f * f * (3 - 2 * f); // smoothstep: holds at stations, glides between
    const pa = new THREE.Vector3(), la = new THREE.Vector3(), pb = new THREE.Vector3(), lb = new THREE.Vector3();
    this.#station(i, pa, la); this.#station(j, pb, lb);
    pos.lerpVectors(pa, pb, e);
    look.lerpVectors(la, lb, e);
    // Lift the camera mid-flight for a mechanical "crane" move.
    pos.y += Math.sin(e * Math.PI) * 2.5;
  }
  #placeCameraInstant() {
    const pos = new THREE.Vector3(), look = new THREE.Vector3();
    const p = this.reduced ? Math.round(this.progress) : this.progress;
    this.#targetFor(p, pos, look);
    this.camera.position.copy(pos);
    this.lookCurrent.copy(look);
    this.camera.lookAt(look);
  }

  /* ------------------------------------------------------------------ */
  /* Frame                                                               */
  /* ------------------------------------------------------------------ */
  #tick() {
    const dt = Math.min(this.clock.getDelta(), 0.05);
    const t = this.clock.elapsedTime;

    if (this.reduced) {
      // Static drawing: snap to the current section, no ambient motion.
      if (!this.needsRender) return;
      this.#placeCameraInstant();
      this.#updateFocus(1);
      this.renderer.render(this.scene, this.camera);
      this.needsRender = false;
      this.onFrame?.(this.camera.position, 0);
      return;
    }

    // Smooth cursor input, then use it at three depths for parallax.
    this.pointerSmooth.lerp(this.pointer, 1 - Math.exp(-dt * 5));
    const px = this.pointerSmooth.x, py = this.pointerSmooth.y;

    const pos = new THREE.Vector3(), look = new THREE.Vector3();
    this.#targetFor(this.progress, pos, look);
    pos.x += px * 1.4; pos.y += py * 0.8;
    const k = 1 - Math.exp(-dt * 4);
    this.camera.position.lerp(pos, k);
    this.lookCurrent.lerp(look, k);
    this.camera.lookAt(this.lookCurrent);

    this.backdrop.position.x = -px * 0.6;           // far layer: slow
    this.dust.position.set(px * 1.8, py * 1.2, 0);  // near layer: fast
    this.dust.rotation.y = t * 0.01;

    this.modules.forEach((m) => {
      m.spin(t, dt);
      // modules lean toward the cursor, like a gimbal
      m.group.rotation.x = THREE.MathUtils.lerp(m.group.rotation.x, -py * 0.15, k);
    });
    this.#updateFocus(k);

    this.pulses.forEach((p) => {
      p.t = (p.t + dt * p.speed) % 1;
      p.path.getPointAt(p.t, p.mesh.position);
    });

    this.renderer.render(this.scene, this.camera);
    this.onFrame?.(this.camera.position, dt);
  }

  #updateFocus(k) {
    // The active module is drawn at full strength; others recede.
    const active = Math.round(this.progress);
    this.modules.forEach((m, i) => {
      const target = i === active ? 1 : 0.35;
      m.focus = THREE.MathUtils.lerp(m.focus || target, target, k);
      m.group.traverse((o) => {
        if (!o.material) return;
        if (o.userData.baseOpacity === undefined) o.userData.baseOpacity = o.material.opacity;
        o.material.opacity = o.userData.baseOpacity * m.focus;
      });
      const s = 0.92 + m.focus * 0.08;
      m.group.scale.setScalar(s);
    });
  }
}

export function webglAvailable() {
  try {
    const c = document.createElement("canvas");
    return !!(window.WebGLRenderingContext && (c.getContext("webgl2") || c.getContext("webgl")));
  } catch {
    return false;
  }
}
