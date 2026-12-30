// The lake. Raw WebGL 1: two programs, one full-screen pass for the water and
// one point cloud. Loaded with import() after first paint, so none of this is
// in the first-load bundle.
import { WATER_VERT, WATER_FRAG } from './water.glsl';
import { POINTS_VERT, POINTS_FRAG } from './points.glsl';

export type FailReason = 'lost' | 'slow';

export interface LakeOptions {
  stage: HTMLElement;
  canvas: HTMLCanvasElement;
  mock: HTMLElement;
  labels: HTMLElement[];
  small: boolean;
  // called once per frame with the frame time; returns the eased story progress
  progress: (dt: number) => number;
  fail: (why: FailReason) => void;
}

export interface Lake {
  layout: () => void;
  stop: () => void;
}

type GL = WebGLRenderingContext;

interface Program {
  p: WebGLProgram;
  u: (name: string) => WebGLUniformLocation | null;
  a: (name: string) => number;
}

function program(gl: GL, vert: string, frag: string): Program | null {
  const p = gl.createProgram();
  if (!p) return null;
  for (const [type, src] of [[gl.VERTEX_SHADER, vert], [gl.FRAGMENT_SHADER, frag]] as const) {
    const s = gl.createShader(type);
    if (!s) return null;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    gl.attachShader(p, s);
  }
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) return null;
  const us = new Map<string, WebGLUniformLocation | null>();
  const as = new Map<string, number>();
  return {
    p,
    u: (n) => {
      if (!us.has(n)) us.set(n, gl.getUniformLocation(p, n));
      return us.get(n) ?? null;
    },
    a: (n) => {
      if (!as.has(n)) as.set(n, gl.getAttribLocation(p, n));
      return as.get(n) ?? -1;
    },
  };
}

const ss = (x: number, y: number, v: number): number => {
  v = Math.min(1, Math.max(0, (v - x) / (y - x)));
  return v * v * (3 - 2 * v);
};

// returns null when WebGL or either program isn't available; the page stays still
export function startLake(o: LakeOptions): Lake | null {
  const { stage, canvas: cv, mock, labels, small } = o;
  const ctx = cv.getContext('webgl', { antialias: false, alpha: false, powerPreference: 'high-performance' });
  if (!ctx) return null;
  // typed copies, so the narrowing holds inside the hoisted functions below
  const gl: GL = ctx;
  const water = program(gl, WATER_VERT, WATER_FRAG);
  const points = program(gl, POINTS_VERT, POINTS_FRAG);
  if (!water || !points) return null;
  const Q: Program = water;
  const P: Program = points;

  const N = small ? 3600 : 8000;
  const a = new Float32Array(N * 3);
  const b = new Float32Array(N * 2);
  const c = new Float32Array(N * 2);
  const s = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    // more points near the camera, spread wider with distance so the edges aren't empty
    const z = 1.6 + Math.random() ** 1.3 * 11;
    a[i * 3] = (Math.random() * 2 - 1) * (1.2 + z * (small ? 0.5 : 1.15));
    a[i * 3 + 1] = -0.08 - Math.random() * 1.1;
    a[i * 3 + 2] = z;
    s[i] = Math.random();
  }

  const buf = (d: Float32Array): WebGLBuffer | null => {
    const x = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, x);
    gl.bufferData(gl.ARRAY_BUFFER, d, gl.STATIC_DRAW);
    return x;
  };
  const bq = buf(new Float32Array([-1, -1, 3, -1, -1, 3]));
  const ba = buf(a);
  const bs = buf(s);
  const bb = buf(b);
  const bc = buf(c);

  const F = 0.62;
  // render below device resolution: the water is soft anyway and the shader is per pixel
  const dpr = Math.min(devicePixelRatio || 1, 2);
  let scale = small ? Math.min(dpr, 1.25) : Math.min(dpr, 1.5);
  const minScale = 0.7;
  // a steady 30fps (33ms) is fine at any size: battery savers cap browsers there
  const slowFrame = 45;

  let W = 1;
  let H = 1;
  let box: [number, number, number, number] = [0, 0, 0, 0];
  let h = 0;
  let hh = 0;
  let tx = 0;
  let ts = 1;
  let p = 0;
  const t0 = performance.now();
  const rp = new Float32Array(18).fill(-99);
  let ri = 0;
  let lastRipple = 0;

  const nx = (x: number): number => (x / W) * 2 - 1;
  const ny = (y: number): number => 1 - (y / H) * 2;
  // horizon: lower on the first screen, then it rises to sit just under the app
  const horizon = (): number => hh + (h - hh) * ss(0.08, 0.3, p);

  function layout(): void {
    W = stage.clientWidth;
    H = stage.clientHeight;
    cv.width = Math.round(W * scale);
    cv.height = Math.round(H * scale);
    gl.viewport(0, 0, cv.width, cv.height);

    // measure the app in its assembled position, not mid-separation
    const ee = mock.style.getPropertyValue('--e');
    mock.style.setProperty('--e', '0');
    const so = stage.getBoundingClientRect();
    const m = mock.getBoundingClientRect();
    const narrow = W < 761 && H > 520;
    const A = W / H;
    const X = m.left - so.left;
    const Y = m.top - so.top;
    box = [X, Y, m.width, m.height];
    hh = narrow ? -0.42 : -0.3;
    h = ny(Y + m.height) - 0.05 + 1 / (F * 7);
    tx = (narrow ? 0 : 0.5) * A * F * 7;
    ts = narrow ? Math.min(H < 700 ? 0.46 : 0.62, (A * F * 7) / 2.5) : Math.min(1.12, A * 0.6);

    // the outlines the points settle on: every [data-w] box inside the app, plus the ring
    const R = [...mock.querySelectorAll<HTMLElement>('[data-w]')]
      .map((e) => e.getBoundingClientRect())
      .filter((r) => r.width && r.top < m.bottom && r.bottom <= m.bottom + 2);
    const ring = mock.querySelector('[data-o]')?.getBoundingClientRect();
    const per = R.map((r) => (r.width + r.height) * 2);
    const rr = ring ? (ring.width / 2) * 0.85 : 0;
    if (ring) per.push(rr * 6.28 * 2);
    const tot = per.reduce((x, y) => x + y, 0) || 1;

    // three clusters: user needs, business goals, product scope
    const C = [[0.2, 0.33], [0.53, 0.62], [0.82, 0.27]];
    const rad = Math.min(m.width * 0.15, m.height * 0.25);
    for (let i = 0; i < N; i++) {
      const k = i % 3;
      const q = Math.random() ** 0.8 * rad * (i % 11 ? 1 : 1.5);
      const g = Math.random() * 6.283;
      b[i * 2] = nx(X + C[k][0] * m.width + Math.cos(g) * q);
      b[i * 2 + 1] = ny(Y + C[k][1] * m.height + Math.sin(g) * q);

      // pick a spot along the combined perimeter, so bigger parts get more points
      let d = Math.random() * tot;
      let j = 0;
      while (d > per[j] && j < per.length - 1) d -= per[j++];
      let x: number;
      let y: number;
      if (j === R.length && ring) {
        const g2 = Math.random() * 6.283;
        x = ring.left + ring.width / 2 + Math.cos(g2) * rr;
        y = ring.top + ring.height / 2 + Math.sin(g2) * rr;
      } else {
        const r = R[j];
        if (d < r.width) {
          x = r.left + d;
          y = r.top;
        } else if ((d -= r.width) < r.height) {
          x = r.right;
          y = r.top + d;
        } else if ((d -= r.height) < r.width) {
          x = r.left + d;
          y = r.bottom;
        } else {
          x = r.left;
          y = r.top + d - r.width;
        }
      }
      c[i * 2] = nx(x - so.left + Math.random() - 0.5);
      c[i * 2 + 1] = ny(y - so.top + Math.random() - 0.5);
    }
    labels.forEach((l, i) => {
      if (!C[i]) return;
      l.style.left = `${X + C[i][0] * m.width}px`;
      l.style.top = `${Y + C[i][1] * m.height + rad + 8}px`;
    });
    gl.bindBuffer(gl.ARRAY_BUFFER, bb);
    gl.bufferData(gl.ARRAY_BUFFER, b, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, bc);
    gl.bufferData(gl.ARRAY_BUFFER, c, gl.STATIC_DRAW);
    mock.style.setProperty('--e', ee || '0');
  }

  // a ripple where the pointer crosses the water. Touch gets one on pointerdown,
  // because the browser cancels the pointer as soon as the finger starts scrolling.
  const ripple = (e: PointerEvent): void => {
    const n = performance.now();
    if (n - lastRipple < 130) return;
    const so = stage.getBoundingClientRect();
    const y = (ny(e.clientY - so.top) - horizon()) * F;
    if (y > -0.03) return;
    lastRipple = n;
    const z = -1 / y;
    const i = (ri++ % 6) * 3;
    rp[i] = nx(e.clientX - so.left) * (W / H) * F * z;
    rp[i + 1] = z;
    rp[i + 2] = (n - t0) / 1000;
  };
  stage.addEventListener('pointermove', ripple, { passive: true });
  stage.addEventListener('pointerdown', ripple, { passive: true });

  const bind = (pr: Program, name: string, bf: WebGLBuffer | null, size: number): number => {
    const l = pr.a(name);
    if (l < 0) return l;
    gl.bindBuffer(gl.ARRAY_BUFFER, bf);
    gl.enableVertexAttribArray(l);
    gl.vertexAttribPointer(l, size, gl.FLOAT, false, 0, 0);
    return l;
  };

  let raf = 0;
  let running = false;
  let onScreen = true;
  let dead = false;
  let slow = 0;
  let long = 0;
  let prev = 0;
  let prevReal = 0;

  function frame(n: number): void {
    if (!running) return;
    raf = requestAnimationFrame(frame);
    // the first frame's timestamp can be older than the moment we asked for it
    const dt = Math.max(0, n - prev);
    prev = n;
    const now = performance.now();
    const real = now - prevReal;
    prevReal = now;

    // too slow: drop resolution a step at a time, and give up at the floor.
    // The first seconds don't count (shader warm-up). One long gap is a laptop
    // waking or a busy moment, but a run of them is a device that can't keep up:
    // each counts for ten, and it goes straight to the lowest scale. Long gaps are
    // timed on the real clock. Hidden tabs never get here, resume() starts afresh.
    long = real >= 400 ? long + 1 : 0;
    const cost = long > 1 ? 10 : dt > slowFrame && dt < 400 ? 1 : 0;
    if (cost && n - t0 > 2500) {
      slow += cost;
      if (slow > 50) {
        slow = 0;
        if (scale > minScale) {
          scale = long > 1 ? minScale : scale * 0.8;
          layout();
        } else {
          fail('slow');
          return;
        }
      }
    } else slow = Math.max(0, slow - 1);

    p = o.progress(dt);
    const T = Math.max(0, n - t0) / 1000;
    const hz = horizon();
    const A = W / H;
    const f = ss(0.52, 0.58, p);
    const e = ss(0.75, 0.83, p);
    const u = ss(0.06, 0.25, p) * 1.02;

    gl.disable(gl.BLEND);
    gl.useProgram(Q.p);
    bind(Q, 'a', bq, 2);
    const U = Q.u;
    gl.uniform2f(U('R'), W, H);
    gl.uniform1f(U('T'), T);
    gl.uniform1f(U('h'), hz);
    gl.uniform1f(U('F'), F);
    gl.uniform1f(U('tr'), 1 - ss(0.06, 0.16, p));
    gl.uniform1f(U('tx'), tx);
    gl.uniform1f(U('ts'), ts);
    gl.uniform1f(U('fl'), f * (1 - e * 0.45));
    // the circuit grows out of the water once on arrival
    gl.uniform1f(U('grow'), 1 - Math.exp(-T * 1.7) * (1 - ss(0, 2.4, T)));
    const wx = (x: number): number => nx(x) * A * F * 7;
    const wy = (y: number): number => 1 + (ny(y) - hz) * F * 7;
    gl.uniform4f(U('box'), wx(box[0] + box[2] / 2), wy(box[1] + box[3] / 2), (box[2] / W) * A * F * 7, (box[3] / H) * F * 7);
    gl.uniform3fv(U('rp'), rp);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // the points are gone once the screen has filled in
    const al = 1 - ss(0.52, 0.57, p);
    if (al > 0.01) {
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE);
      gl.useProgram(P.p);
      bind(P, 'a', ba, 3);
      const lb = bind(P, 'b', bb, 2);
      const lc = bind(P, 'c', bc, 2);
      const ls = bind(P, 's', bs, 1);
      const V = P.u;
      gl.uniform2f(V('R'), W, H);
      gl.uniform1f(V('T'), T);
      gl.uniform1f(V('h'), hz);
      gl.uniform1f(V('F'), F);
      gl.uniform1f(V('u'), u);
      gl.uniform1f(V('w'), ss(0.3, 0.43, p));
      gl.uniform1f(V('al'), al);
      gl.uniform1f(V('px'), scale);
      gl.drawArrays(gl.POINTS, 0, N);
      // the water pass only feeds attribute "a"; leave nothing else switched on
      for (const l of [lb, lc, ls]) if (l >= 0) gl.disableVertexAttribArray(l);
    }
  }

  const resume = (): void => {
    if (dead || running || !onScreen || document.hidden) return;
    running = true;
    prev = prevReal = performance.now();
    long = 0;
    raf = requestAnimationFrame(frame);
  };
  const pause = (): void => {
    running = false;
    cancelAnimationFrame(raf);
  };

  const io = new IntersectionObserver((entries) => {
    onScreen = entries[entries.length - 1].isIntersecting;
    if (onScreen) resume();
    else pause();
  });
  io.observe(stage);

  const onVisibility = (): void => {
    if (document.hidden) pause();
    else resume();
  };
  document.addEventListener('visibilitychange', onVisibility);

  const ro = new ResizeObserver(() => {
    if (stage.clientWidth !== W || Math.abs(stage.clientHeight - H) > 1) layout();
  });
  ro.observe(stage);

  function stop(): void {
    if (dead) return;
    dead = true;
    pause();
    io.disconnect();
    ro.disconnect();
    document.removeEventListener('visibilitychange', onVisibility);
    stage.removeEventListener('pointermove', ripple);
    stage.removeEventListener('pointerdown', ripple);
    cv.removeEventListener('webglcontextlost', onLost);
  }

  function fail(why: FailReason): void {
    stop();
    o.fail(why);
    // free the GPU memory; nothing draws on this canvas again this visit
    if (why !== 'lost') gl.getExtension('WEBGL_lose_context')?.loseContext();
  }

  const onLost = (): void => fail('lost');
  cv.addEventListener('webglcontextlost', onLost);

  layout();
  // the app's text settles once the web font arrives, which moves the outlines
  document.fonts?.ready.then(() => {
    if (!dead) layout();
  });
  resume();

  return { layout, stop };
}
