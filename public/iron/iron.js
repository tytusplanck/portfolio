// A name made of iron.
//
// Two fields cover the page. `heat` is how hot each point is, in thousands of kelvin. `shift` is
// how far the metal there has been dragged from where it was cast. The letters are looked up
// through `shift`, so moving metal means moving that field, and it only moves where it's hot.

import { HEAD, OFFSCREEN, SCREEN, cover, createContext, createPair, createProgram, createTarget, createTexture, destroy, drawInto } from '/lib/gl.js';
import { heatColor } from '/lib/planck.js';
import { calm, pointer, start, wake } from '/lib/stage.js';
import { findLetters, measureDistance } from '/lib/type.js';

const CELL = 2; // CSS pixels to one cell of the simulation
const TILE = 720; // CSS pixels before the metal's texture repeats
const COOLEST = 0.4; // the range of temperatures that glow, in thousands of kelvin
const HOTTEST = 4;
const SOFT = 1050; // kelvin
const MOST_SPARKS = 700;
const SHOW_STARTS = 5; // seconds before the torch moves by itself, if nobody has picked it up
const SHOW_ENDS = 34;

const canvas = document.querySelector('canvas');
const title = document.querySelector('h1');
const reading = document.querySelector('.reading');
const undo = document.querySelector('.undo');
const root = document.documentElement;
const gl = createContext(canvas);

if (gl) {
  await document.fonts.load('800 100px "Schibsted Grotesk"', 'Tytus Planck');
  run();
}

function run() {
  const FLOW = `
    uniform sampler2D heat, shift, outline;
    uniform vec2 size, from, to, velocity;
    uniform vec3 blow;
    uniform float dt, reach;

    // Metal follows the pointer, spreads from a hammer blow, and sags once it's nearly liquid.
    vec2 flow(vec2 at) {
      vec2 r = at - to, b = at - blow.xy;
      vec2 pull = velocity * exp(-dot(r, r) / (reach * reach))
        + b / reach * blow.z * exp(-dot(b, b) / (reach * reach));
      float t = texture(heat, (at - pull * dt) / size).r;
      return (pull + vec2(0, 26) * smoothstep(1.7, 2.9, t)) * smoothstep(1.05, 2., t);
    }`;

  const moveMetal = createProgram(gl, OFFSCREEN, `${HEAD}${FLOW}
    uniform float recast;
    in vec2 uv;
    out vec4 o;
    void main() {
      vec2 at = uv * size, moved = flow(at) * dt;
      o = vec4((texture(shift, (at - moved) / size).xy + moved) * exp(-dt * recast), 0, 1);
    }`);

  const moveHeat = createProgram(gl, OFFSCREEN, `${HEAD}${FLOW}
    uniform float power, pour, seed;
    in vec2 uv;
    out vec4 o;
    void main() {
      vec2 at = uv * size, back = (at - flow(at) * dt) / size, cell = ${CELL}. / size;
      float t = texture(heat, back).r;
      float metal = clamp(.5 - texture(outline, uv - texture(shift, uv).xy / size).r / ${CELL}., 0., 1.);

      // Heat spreads between neighboring cells of metal. Air just takes on what it touches, so
      // the edge of a letter doesn't cool when it moves.
      vec2 a = texture(heat, back + vec2(cell.x, 0)).rg, b = texture(heat, back - vec2(cell.x, 0)).rg;
      vec2 c = texture(heat, back + vec2(0, cell.y)).rg, d = texture(heat, back - vec2(0, cell.y)).rg;
      vec4 near = vec4(a.r, b.r, c.r, d.r), solid = vec4(a.g, b.g, c.g, d.g);
      float touching = dot(solid, vec4(1));
      float air = touching > .01 ? dot(solid, near) / touching : t * .96;
      t = mix(air, t + .2 * dot(solid, near - t), smoothstep(.02, .3, metal));

      t -= dt * .05 * (t * t * t * t - .0081); // Stefan-Boltzmann: loses heat by the fourth power

      vec2 path = to - from;
      float along = clamp(dot(at - from, path) / max(dot(path, path), 1e-4), 0., 1.);
      vec2 r = at - from - path * along;
      t += dt * power * exp(-dot(r, r) / (reach * reach * .34)) * max(0., 1. - t / 3.3);

      t = mix(t, 3.1, pour);
      t += (hash(at + seed) - .5) * .0011; // carries changes too small for 16 bits
      o = vec4(clamp(t, .3, ${HOTTEST}.), metal, 0, 1);
    }`);

  // The finish: hammer marks as a slope, then forge scale, then grain. Drawn once, and it tiles.
  const forgeTexture = createProgram(gl, OFFSCREEN, `${HEAD}
    in vec2 uv;
    out vec4 o;
    vec2 hash2(vec2 p) { return vec2(hash(p), hash(p + 71.7)); }
    float noise(vec2 p, float n) {
      vec2 i = floor(p), f = fract(p);
      f = f * f * (3. - 2. * f);
      return mix(
        mix(hash(mod(i, n)), hash(mod(i + vec2(1, 0), n)), f.x),
        mix(hash(mod(i + vec2(0, 1), n)), hash(mod(i + vec2(1, 1), n)), f.x), f.y);
    }
    float cloud(vec2 p, float n) {
      float sum = 0., size = .5;
      for (int i = 0; i < 5; i++) { sum += size * noise(p * n, n); n *= 2.; size *= .5; }
      return sum;
    }
    float dents(vec2 p, float n) {
      vec2 i = floor(p * n);
      float sum = 0.;
      for (int y = -2; y <= 2; y++) for (int x = -2; x <= 2; x++) {
        vec2 c = i + vec2(x, y), r = p * n - c - hash2(mod(c, n));
        sum += exp(-7. * dot(r, r));
      }
      return -log(sum + .02) / 7.;
    }
    float height(vec2 p) { return dents(p, 22.) * .5 + dents(p + .37, 13.) * .6 + cloud(p, 90.) * .035; }
    void main() {
      vec2 e = vec2(1. / 1024., 0);
      vec2 slope = vec2(height(uv + e) - height(uv - e), height(uv + e.yx) - height(uv - e.yx));
      o = vec4(-slope * 5., smoothstep(.40, .66, cloud(uv, 7.)), cloud(uv + .5, 120.));
    }`);

  const findGlow = createProgram(gl, OFFSCREEN, `${HEAD}
    uniform sampler2D heat, colors;
    in vec2 uv;
    out vec4 o;
    void main() {
      vec2 h = texture(heat, uv).rg;
      o = vec4(texture(colors, vec2((h.r - ${COOLEST}) / ${HOTTEST - COOLEST}, .5)).rgb * h.g, 1);
    }`);

  const shrink = createProgram(gl, OFFSCREEN, `${HEAD}
    uniform sampler2D source;
    uniform vec2 texel;
    in vec2 uv;
    out vec4 o;
    void main() {
      vec4 e = vec4(texel, -texel) * .5;
      o = .25 * (texture(source, uv + e.xy) + texture(source, uv + e.zw) + texture(source, uv + e.xw) + texture(source, uv + e.zy));
    }`);

  const spread = createProgram(gl, OFFSCREEN, `${HEAD}
    uniform sampler2D source, detail;
    uniform vec2 texel;
    in vec2 uv;
    out vec4 o;
    void main() {
      vec4 sum = vec4(0);
      for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++)
        sum += texture(source, uv + texel * vec2(x, y)) * float((2 - abs(x)) * (2 - abs(y)));
      o = sum / 16. * .92 + texture(detail, uv);
    }`);

  const show = createProgram(gl, SCREEN, `${HEAD}
    uniform sampler2D heat, shift, outline, colors, glow, finish;
    uniform vec2 size, torch;
    uniform float ratio, bevel, lit, reach;
    in vec2 uv;
    out vec4 o;

    float edge(vec2 at) { return texture(outline, (at - texture(shift, at / size).xy) / size).r; }

    // A dark workshop: one long window up and to the left, and a little bounce off the floor.
    float room(vec3 d) {
      float window = smoothstep(.35, 1., dot(d, normalize(vec3(-.30, -.62, .72))));
      return .10 + 1.1 * window * window * window + .22 * smoothstep(.25, .95, d.y);
    }

    void main() {
      vec2 at = uv * size;
      float s = edge(at);
      vec2 g = vec2(edge(at + vec2(1.5, 0)) - edge(at - vec2(1.5, 0)), edge(at + vec2(0, 1.5)) - edge(at - vec2(0, 1.5))) / 3.;
      float steep = max(length(g), .25);
      float metal = clamp(.5 - s / steep * ratio, 0., 1.) * (1. - smoothstep(3., 6., steep)); // drops slivers squeezed too thin to see
      float t = texture(heat, uv).r;
      vec3 haze = texture(glow, uv).rgb;

      vec4 f = texture(finish, (at - texture(shift, uv).xy) / ${TILE}.);
      float lip = clamp(1. + s / bevel, 0., 1.);
      vec3 n = normalize(vec3(g / steep * lip * lip * lip * 1.1 + f.xy, 1));
      vec3 bounce = reflect(normalize(vec3((uv - vec2(.5, .42)) * vec2(.55, .9), -1)), n);

      vec3 iron = vec3(.50, .50, .505) * room(bounce) * mix(1., .62, f.z) * (.72 + .56 * f.w);
      vec2 r = at - torch;
      float flame = lit * exp(-dot(r, r) / (reach * reach * .5));
      iron += vec3(.05, .10, .20) * flame * (.4 + room(bounce));
      iron += vec3(.34, .32, .30) * texture(glow, (at + n.xy * 40.) / size).rgb * mix(1., .5, f.z);

      iron *= 1. - .8 * smoothstep(.95, 1.5, t);
      vec3 fire = texture(colors, vec2((t - ${COOLEST}) / ${HOTTEST - COOLEST}, .5)).rgb;
      iron += fire * mix(mix(1.2, .2, f.z), 1., smoothstep(1.15, 2.2, t)) * (.8 + .4 * f.w);

      vec3 color = mix(vec3(.0040, .0037, .0036) + haze * .035, iron, metal) + haze * .05;
      float d = length(r);
      color += lit * (vec3(.55, .8, 1.) * 5. * exp(-d * d / 7.) + vec3(.04, .10, .26) * exp(-d / 9.));

      color = pow(1. - exp(-color * 1.3), vec3(1. / 2.2));
      o = vec4(color + (hash(gl_FragCoord.xy) - .5) / 255., 1);
    }`);

  const drawSparks = createProgram(gl, `#version 300 es
    layout(location = 0) in vec4 path;
    layout(location = 1) in vec2 look;
    uniform vec2 size;
    uniform float up, width;
    out vec2 q;
    out float t;
    void main() {
      vec2 corner = vec2(gl_VertexID & 1, gl_VertexID >> 1), along = path.zw - path.xy;
      along /= max(length(along), .01);
      vec2 across = vec2(-along.y, along.x), w = vec2(look.y * width);
      vec2 at = mix(path.xy - along * w, path.zw + along * w, corner.x) + across * w * (corner.y * 2. - 1.);
      q = corner * 2. - 1.;
      t = look.x;
      gl_Position = vec4((at / size * 2. - 1.) * vec2(1, up), 0, 1);
    }`.trim(), `${HEAD}
    uniform sampler2D colors;
    uniform float gain, screen;
    in vec2 q;
    in float t;
    out vec4 o;
    void main() {
      vec3 c = texture(colors, vec2((t - ${COOLEST}) / ${HOTTEST - COOLEST}, .5)).rgb * gain;
      c *= (1. - q.y * q.y) * smoothstep(-1., .9, q.x);
      o = vec4(screen > .5 ? pow(1. - exp(-c * 1.6), vec3(1. / 2.2)) : c, 1);
    }`);

  // Planck's law sets the color. The brightness is squeezed, because the real range from dull red
  // to white is about a hundred thousand to one.
  const colors = createTexture(gl, 256, 1, 4, new Float32Array(256 * 4).map((_, i, all) => {
    if (i % 4 === 0) {
      const t = COOLEST + ((HOTTEST - COOLEST) * i) / 4 / 255;
      const light = 26 * Math.min(1, Math.max(0, (t - 0.72) / 2.5)) ** 2.8;
      heatColor(t * 1000).forEach((value, c) => (all[i + c] = value * light));
    }
    return all[i];
  }));

  const page = gl.createVertexArray();
  gl.bindVertexArray(page);
  const finish = createTarget(gl, 1024, 1024, 4, gl.REPEAT);
  drawInto(gl, finish);
  forgeTexture({});
  cover(gl);

  let size, reach, outline, outlineTexture, heat, shift, glow, haze;
  let pour = 1; // 1 for the frame that fills the letters with molten iron
  let settle = 0; // seconds left of the letters pulling back into shape
  let busy = 0; // seconds until everything has gone cold
  let waited = 0;
  let blow = 0;
  let kelvin = 0;
  const last = { x: 0, y: 0 };

  function layout(width, height) {
    const ratio = Math.min(2, devicePixelRatio);
    canvas.width = width * ratio;
    canvas.height = height * ratio;
    size = [width, height];
    reach = parseFloat(getComputedStyle(title).fontSize) * 0.2;

    const letters = findLetters(title);
    outline = measureDistance(width, height, 1, (pen) => {
      for (const { font, character, x, y } of letters) {
        pen.font = font;
        pen.fillText(character, x, y);
      }
    });

    destroy(gl, [outlineTexture, heat, shift, glow, haze?.flatMap(({ small, wide }) => [small, wide])].flat());
    outlineTexture = createTexture(gl, outline.width, outline.height, 1, outline.data);
    heat = createPair(gl, width / CELL, height / CELL, 2);
    shift = createPair(gl, width / CELL, height / CELL, 2);
    glow = createTarget(gl, width / CELL, height / CELL, 4);
    haze = [];
    for (let w = width / CELL / 2, h = height / CELL / 2; haze.length < 7 && Math.min(w, h) > 3; w /= 2, h /= 2) {
      haze.push({ small: createTarget(gl, w, h, 4), wide: createTarget(gl, w, h, 4) });
    }
    root.classList.remove('changed');
    if (!pointer.used) {
      // Take the temperature of the first letter until there's a pointer to follow.
      const { x, y, left, top, right, bottom } = letters[0];
      Object.assign(pointer, { x: x + (left + right) / 2, y: y + (top + bottom) / 2 });
      Object.assign(last, { x: pointer.x, y: pointer.y });
    }
    pour = calm ? 0 : 1;
    busy = 14;
  }

  // Sparks

  const sparks = [];
  const sparkData = new Float32Array(MOST_SPARKS * 6);
  const sparkBuffer = gl.createBuffer();
  const sparkShape = gl.createVertexArray();
  gl.bindVertexArray(sparkShape);
  gl.bindBuffer(gl.ARRAY_BUFFER, sparkBuffer);
  gl.bufferData(gl.ARRAY_BUFFER, sparkData.byteLength, gl.DYNAMIC_DRAW);
  [[4, 0], [2, 16]].forEach(([count, offset], i) => {
    gl.enableVertexAttribArray(i);
    gl.vertexAttribPointer(i, count, gl.FLOAT, false, 24, offset);
    gl.vertexAttribDivisor(i, 1);
  });
  gl.bindVertexArray(page);

  function throwSparks(count, speed) {
    for (let i = 0; i < count && sparks.length < MOST_SPARKS; i++) {
      const angle = -Math.PI / 2 + (Math.random() - 0.5) * 3.8;
      const v = speed * (0.15 + Math.random() ** 2);
      sparks.push({
        x: pointer.x,
        y: pointer.y,
        vx: Math.cos(angle) * v,
        vy: Math.sin(angle) * v,
        t: 2.1 + Math.random() * 1.1,
        width: 0.5 + Math.random() * 0.75,
        fade: 0.6 + Math.random() * 1.1,
      });
    }
  }

  function moveSparks(dt) {
    for (let i = sparks.length - 1; i >= 0; i--) {
      const s = sparks[i];
      const drag = Math.exp(-1.1 * dt);
      s.vx *= drag;
      s.vy = (s.vy + 1500 * dt) * drag;
      const x = s.x + s.vx * dt;
      const y = s.y + s.vy * dt;
      if (outline.at(x, y) < 0 && outline.at(s.x, s.y) >= 0) {
        // Glance off the letter it just hit.
        const nx = outline.at(x + 1, y) - outline.at(x - 1, y);
        const ny = outline.at(x, y + 1) - outline.at(x, y - 1);
        const into = (1.5 * (s.vx * nx + s.vy * ny)) / (nx * nx + ny * ny || 1);
        s.vx = (s.vx - into * nx) * 0.7;
        s.vy = (s.vy - into * ny) * 0.7;
        s.fade += 0.5;
      } else {
        s.x = x;
        s.y = y;
      }
      s.t -= s.fade * dt;
      if (s.t < 0.85 || y > size[1] + 20) sparks.splice(i, 1);
    }
    sparks.forEach((s, i) => {
      sparkData.set([s.x - s.vx * 0.018, s.y - s.vy * 0.018, s.x, s.y, s.t, s.width], i * 6);
    });
    gl.bindBuffer(gl.ARRAY_BUFFER, sparkBuffer);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, sparkData, 0, sparks.length * 6);
  }

  function addSparks(options) {
    if (!sparks.length) return;
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.bindVertexArray(sparkShape);
    drawSparks({ size, colors, ...options });
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, sparks.length);
    gl.bindVertexArray(page);
    gl.disable(gl.BLEND);
  }

  // The thermometer asks the GPU for one pixel and picks up the answer a few frames later, so
  // nothing has to wait.

  const sample = new Float32Array(4);
  let answer = null;

  function takeTemperature(x, y) {
    if (answer) {
      if (gl.clientWaitSync(answer.ready, 0, 0) === gl.TIMEOUT_EXPIRED) return;
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, answer.buffer);
      gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, sample);
      gl.deleteBuffer(answer.buffer);
      gl.deleteSync(answer.ready);
      kelvin = sample[1] > 0.3 ? sample[0] * 1000 : 300;
      reading.textContent = `${Math.round(kelvin).toLocaleString('en-US')} K`;
    }
    const { width, height, buffer } = heat.now;
    const column = Math.min(width - 1, Math.max(0, Math.floor(x / CELL)));
    const line = Math.min(height - 1, Math.max(0, Math.floor(y / CELL)));
    answer = { buffer: gl.createBuffer() };
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, answer.buffer);
    gl.bufferData(gl.PIXEL_PACK_BUFFER, 16, gl.STREAM_READ);
    gl.bindFramebuffer(gl.FRAMEBUFFER, buffer);
    gl.readPixels(column, line, 1, 1, gl.RGBA, gl.FLOAT, 0);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    answer.ready = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
  }

  // Until someone takes the torch, it works its way along the name by itself.
  function holdTorch(dt) {
    if (pointer.used || calm) return pointer.present ? 1 : 0;
    waited += dt;
    if (waited < SHOW_STARTS || waited > SHOW_ENDS) return 0;
    const t = ((waited - SHOW_STARTS) / (SHOW_ENDS - SHOW_STARTS)) * Math.PI * 2;
    const box = title.getBoundingClientRect();
    const tall = box.height > box.width * 0.7;
    pointer.x = size[0] * (0.5 - (tall ? 0.3 : 0.42) * Math.cos(t));
    pointer.y = box.top + box.height * (0.5 + (tall ? 0.16 : 0.02) * Math.sin(t * 2)) + reach * 0.9 * Math.sin(t * 7);
    if (waited - dt <= SHOW_STARTS) Object.assign(last, { x: pointer.x, y: pointer.y });
    return 0.75;
  }

  function frame(dt) {
    const torch = holdTorch(dt);
    if (torch) busy = 14;
    const from = [last.x, last.y];
    const to = [pointer.x, pointer.y];
    const speed = Math.hypot(to[0] - from[0], to[1] - from[1]) / dt;
    const grip = pointer.down ? Math.min(1, 2400 / (speed || 1)) / dt : 0;
    const overMetal = outline.at(...to) < 6;
    Object.assign(last, { x: pointer.x, y: pointer.y });

    if (torch && overMetal && kelvin > 2300 && Math.random() < dt * 22) throwSparks(1, 420);
    if (pointer.down && overMetal && speed > 250 && Math.random() < dt * 30) throwSparks(3, 520);
    if (pointer.down && kelvin > SOFT) root.classList.add('changed');
    moveSparks(dt);

    for (let i = 0; i < 2; i++) {
      const forces = {
        outline: outlineTexture,
        size,
        from,
        to,
        velocity: [(to[0] - from[0]) * grip, (to[1] - from[1]) * grip],
        blow: [...to, blow],
        dt: dt / 2,
        reach,
      };
      drawInto(gl, shift.next);
      moveMetal({ ...forces, heat: heat.now, shift: shift.now, recast: settle * 7 });
      cover(gl);
      shift.swap();
      drawInto(gl, heat.next);
      moveHeat({
        ...forces,
        heat: heat.now,
        shift: shift.now,
        power: torch * (pointer.down ? 13 : 8),
        pour,
        seed: Math.random() * 500,
      });
      cover(gl);
      heat.swap();
      pour = 0;
    }
    blow *= Math.exp(-dt * 26);
    settle = Math.max(0, settle - dt / 2);

    drawInto(gl, glow);
    findGlow({ heat: heat.now, colors });
    cover(gl);
    addSparks({ up: 1, width: 2.4, gain: 0.5, screen: 0 });

    let source = glow;
    for (const { small } of haze) {
      drawInto(gl, small);
      shrink({ source, texel: [1 / source.width, 1 / source.height] });
      cover(gl);
      source = small;
    }
    for (let i = haze.length - 2; i >= 0; i--) {
      drawInto(gl, haze[i].wide);
      spread({ source, detail: haze[i].small, texel: [1 / source.width, 1 / source.height] });
      cover(gl);
      source = haze[i].wide;
    }

    drawInto(gl, null);
    show({
      heat: heat.now,
      shift: shift.now,
      outline: outlineTexture,
      colors,
      glow: source,
      finish,
      size,
      torch: to,
      ratio: canvas.width / size[0],
      bevel: Math.max(3, reach * 0.13),
      lit: torch,
      reach,
    });
    cover(gl);
    addSparks({ up: -1, width: 1.1, gain: 1.4, screen: 1 });

    takeTemperature(...to);
    busy -= dt;
    return busy > 0 || (!pointer.used && !calm && waited < SHOW_ENDS);
  }

  function press() {
    Object.assign(last, { x: pointer.x, y: pointer.y });
    if (outline.at(pointer.x, pointer.y) > 14) return;
    throwSparks(90, 1150);
    if (kelvin < SOFT) return;
    blow = 550;
    root.classList.add('changed');
  }

  undo.addEventListener('click', () => {
    root.classList.remove('changed');
    pour = 1;
    settle = 1;
    busy = 14;
    wake();
  });

  start({ layout, frame, press });
}
