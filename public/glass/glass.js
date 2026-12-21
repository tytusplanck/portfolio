// A name made of glass.
//
// Every frame, tens of thousands of rays leave the lamp. Each carries one wavelength, bends or
// bounces wherever it meets a letter, and is drawn as a line. Violet bends more than red, so the
// rainbows aren't painted on: they're what is left when the lines are added up.

import { HEAD, NOTHING, OFFSCREEN, SCREEN, cover, createContext, createPair, createProgram, createTarget, createTexture, destroy, drawInto } from '/lib/gl.js';
import { heatColor, radiance, wavelengthColor } from '/lib/planck.js';
import { calm, pointer, start, wake } from '/lib/stage.js';
import { findLetters, measureDistance } from '/lib/type.js';

const SOURCES = [
  ['the Sun', 5772],
  ['Vega', 9600],
  ['a candle', 1900],
  ['a light bulb', 3000],
];
const MOST_RAYS = Math.min(innerWidth, innerHeight) < 600 ? 40000 : 90000;
const FEWEST_RAYS = MOST_RAYS / 3;
const BOUNCES = 8;
const DETAIL = 1.25; // light map pixels to one CSS pixel
const MARGIN = 26; // CSS pixels of space kept around each letter's distance field
const BYTES = 32; // one ray: position, direction, wavelength, brightness, side of the glass, luck
const ENOUGH = 260; // frames to average before a still picture is finished
const SHOW_ENDS = 60; // seconds the lamp drifts by itself, if nobody has picked it up

const canvas = document.querySelector('canvas');
const title = document.querySelector('h1');
const source = document.querySelector('.source');
const undo = document.querySelector('.undo');
const root = document.documentElement;
const gl = createContext(canvas);

if (gl) {
  await document.fonts.load('800 100px "Schibsted Grotesk"', 'Tytus Planck');
  run();
}

function run() {
  const placeLetter = createProgram(gl, OFFSCREEN, `${HEAD}
    uniform sampler2D letter;
    uniform vec2 size, half_, center, turn;
    in vec2 uv;
    out vec4 o;
    void main() {
      vec2 p = uv * size - center;
      p = vec2(turn.x * p.x + turn.y * p.y, turn.x * p.y - turn.y * p.x);
      vec2 past = abs(p) - half_;
      float d = max(past.x, past.y) < -1.
        ? texture(letter, p / half_ * .5 + .5).r
        : length(max(past + ${MARGIN}., 0.)); // never more than the true distance
      o = vec4(d, 0, 0, 1);
    }`);

  const RAY = `#version 300 es
    precision highp float;
    uniform sampler2D scene;
    uniform vec2 size;
    float edge(vec2 at) { return textureLod(scene, at / size, 0.).r; }
    float luck(vec2 p) {
      vec3 q = fract(vec3(p.xyx) * .1031);
      q += dot(q, q.yzx + 33.33);
      return fract((q.x + q.y) * q.z);
    }`;

  const leaveLamp = createProgram(gl, `${RAY}
    uniform vec2 lamp;
    uniform float seed, count, energy;
    out vec4 place;
    out vec4 light;
    void main() {
      float i = float(gl_VertexID), a = luck(vec2(i * .137, seed)), b = luck(vec2(seed * 1.7, i * .071));
      float angle = 6.2831853 * (i + a) / count;
      vec2 d = vec2(cos(angle), sin(angle));
      vec2 at = lamp + vec2(-d.y, d.x) * (b - .5) * 5.;
      place = vec4(at, d);
      light = vec4(fract(i * .61803399 + seed * .7548), energy, edge(at) < 0. ? -1. : 1., a);
      gl_Position = vec4(2, 2, 2, 1);
    }`, NOTHING, ['place', 'light']);

  const travel = createProgram(gl, `${RAY}
    layout(location = 0) in vec4 from;
    layout(location = 1) in vec4 carried;
    uniform float seed;
    out vec4 place;
    out vec4 light;
    void main() {
      vec2 at = from.xy, d = from.zw;
      float side = carried.z;
      gl_Position = vec4(2, 2, 2, 1);
      place = from;
      light = vec4(carried.x, 0, side, carried.w);
      if (carried.y <= 0.) return;

      // The distance field says how far it's safe to jump.
      bool hit = false;
      for (int i = 0; i < 72; i++) {
        float s = edge(at) * side;
        if (s < .12 && i > 0) { hit = true; break; }
        at += d * max(s, .4);
        if (any(lessThan(at, vec2(-40))) || any(greaterThan(at, size + 40.))) break;
      }
      place = vec4(at, d);
      if (!hit) return;

      const float e = 1.3;
      vec2 n = side * normalize(1e-6 + vec2(
        edge(at + vec2(e, 0)) - edge(at - vec2(e, 0)), edge(at + vec2(0, e)) - edge(at - vec2(0, e))));
      float facing = -dot(n, d);
      if (facing < 0.) { n = -n; facing = -facing; }

      // Snell's law, with more spread between red and violet than any real glass has.
      float index = 1.38 + .30 * pow(1. - carried.x, 1.6);
      float ratio = side > 0. ? 1. / index : index;
      float k = 1. - ratio * ratio * (1. - facing * facing);
      float head_on = pow((1. - index) / (1. + index), 2.);
      float mirrored = k < 0. ? 1. : head_on + (1. - head_on) * pow(1. - (side > 0. ? facing : sqrt(k)), 5.);
      if (luck(vec2(carried.w * 917. + seed, float(gl_VertexID) * .0173)) < mirrored) d = reflect(d, n);
      else {
        d = normalize(ratio * d + (ratio * facing - sqrt(k)) * n);
        side = -side;
      }
      place = vec4(at + d * .9, d);
      light = vec4(carried.x, carried.y * .985, side, fract(carried.w * 1.618 + .37));
    }`, NOTHING, ['place', 'light']);

  const drawRays = createProgram(gl, `#version 300 es
    precision highp float;
    layout(location = 0) in vec4 from;
    layout(location = 1) in vec4 light;
    layout(location = 2) in vec4 to;
    uniform sampler2D spectrum;
    uniform vec2 size;
    uniform float air;
    out vec3 color;
    void main() {
      vec2 at = gl_VertexID == 0 ? from.xy : to.xy, d = abs(to.xy - from.xy);
      float even = clamp(length(d) / max(max(d.x, d.y), 1e-3), 1., 1.4143); // diagonals have fewer pixels
      color = texture(spectrum, vec2(light.x, .5)).rgb * light.y * even * (light.z < 0. ? 1.7 : air);
      gl_Position = light.y <= 0. ? vec4(2, 2, 2, 1) : vec4(at / size * 2. - 1., 0, 1);
    }`, `#version 300 es
    precision highp float;
    in vec3 color;
    out vec4 o;
    void main() { o = vec4(color, 1); }`);

  const blend = createProgram(gl, OFFSCREEN, `${HEAD}
    uniform sampler2D before, after;
    uniform float share;
    in vec2 uv;
    out vec4 o;
    void main() { o = mix(texture(before, uv), texture(after, uv), share); }`);

  const show = createProgram(gl, SCREEN, `${HEAD}
    uniform sampler2D light, scene;
    uniform vec2 size, lamp;
    uniform vec3 hue;
    uniform vec4 textA, textB, textC;
    uniform float ratio;
    in vec2 uv;
    out vec4 o;
    float edge(vec2 at) { return texture(scene, at / size).r; }
    float clear(vec2 at, vec4 box) { return smoothstep(-10., 110., length(max(max(box.xy - at, at - box.zw), 0.))); }
    void main() {
      vec2 at = uv * size, r = lamp - at;
      float s = edge(at), far = length(r);
      vec2 n = normalize(1e-5 + vec2(edge(at + vec2(1.5, 0)) - edge(at - vec2(1.5, 0)), edge(at + vec2(0, 1.5)) - edge(at - vec2(0, 1.5))));
      float glass = clamp(.5 - s * ratio, 0., 1.);
      float rim = glass * smoothstep(-3., -.4, s);
      float facing = dot(n, r / max(far, 1.));

      vec3 color = max(texture(light, uv).rgb, 0.);
      float gray = dot(color, vec3(.2126, .7152, .0722));
      color = max(mix(vec3(gray), color, 1.35), 0.);
      color *= mix(.2, 1., clear(at, textA) * clear(at, textB) * clear(at, textC)); // keep the words readable
      color += vec3(.0040, .0038, .0042) + glass * vec3(.011, .012, .014);
      color += rim * hue * (.07 + .5 * pow(max(0., facing), 2.) + .12 * pow(max(0., -facing), 3.)) * (.3 + 200. / (200. + far));
      color += hue * (3. * exp(-far * far / 26.) + .10 * exp(-far / 16.));

      color = pow(1. - exp(-color * 1.45), vec3(1. / 2.2));
      o = vec4(color + (hash(gl_FragCoord.xy) - .5) / 255., 1);
    }`);

  // Rays live in two buffers that take turns being read and written.
  const page = gl.createVertexArray();
  const feedback = gl.createTransformFeedback();
  const rays = [0, 1].map(() => {
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, MOST_RAYS * BYTES, gl.DYNAMIC_COPY);
    return buffer;
  });
  const layoutOf = (attributes, perInstance) => {
    const shape = gl.createVertexArray();
    gl.bindVertexArray(shape);
    attributes.forEach(([buffer, offset], i) => {
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, 4, gl.FLOAT, false, BYTES, offset);
      gl.vertexAttribDivisor(i, perInstance);
    });
    return shape;
  };
  const ends = rays.map((buffer) => layoutOf([[buffer, 0], [buffer, 16]], 0));
  const lines = rays.map((buffer, i) => layoutOf([[buffer, 0], [buffer, 16], [rays[1 - i], 0]], 1));
  gl.bindVertexArray(page);
  gl.bindBuffer(gl.ARRAY_BUFFER, null);

  function writeRays(buffer, shape, count) {
    gl.bindVertexArray(shape);
    gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, feedback);
    gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, buffer);
    gl.enable(gl.RASTERIZER_DISCARD);
    gl.beginTransformFeedback(gl.POINTS);
    gl.drawArrays(gl.POINTS, 0, count);
    gl.endTransformFeedback();
    gl.disable(gl.RASTERIZER_DISCARD);
    gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, null);
    gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, null);
  }

  let size, letters = [], scene, fresh, light, spectrum, hue, words;
  let kelvin = SOURCES[0][1];
  let chosen = 0;
  let count = MOST_RAYS;
  let slow = 0;
  let power = 1; // the lamp turns itself down inside a letter, where nothing dims it
  let moved = true; // something changed, so the picture has to be worked out again
  let averaged = 0;
  let held = null;
  let returning = false;
  let waited = 0;
  const lamp = { x: 0, y: 0 };

  function setLight(next) {
    kelvin = next;
    hue = heatColor(kelvin);
    const colors = new Float32Array(64 * 4);
    const sum = [0, 0, 0];
    for (let i = 0; i < 64; i++) {
      const nm = 390 + (310 * (i + 0.5)) / 64;
      wavelengthColor(nm).forEach((value, c) => {
        colors[i * 4 + c] = value * radiance(nm, kelvin);
        sum[c] += colors[i * 4 + c];
      });
    }
    const even = 64 / Math.max(...sum);
    destroy(gl, spectrum);
    spectrum = createTexture(gl, 64, 1, 4, colors.map((value) => value * even));
    moved = true;
  }

  function layout(width, height) {
    const ratio = Math.min(2, devicePixelRatio);
    canvas.width = width * ratio;
    canvas.height = height * ratio;
    size = [width, height];

    destroy(gl, [...letters.map(({ texture }) => texture), scene, fresh, light]);
    letters = findLetters(title).map(({ character, font, x, y, left, top, right, bottom }) => {
      const field = measureDistance(right - left + MARGIN * 2, bottom - top + MARGIN * 2, 2, (pen) => {
        pen.font = font;
        pen.fillText(character, MARGIN - left, MARGIN - top);
      });
      const home = { x: x + (left + right) / 2, y: y + (top + bottom) / 2 };
      return {
        field,
        texture: createTexture(gl, field.width, field.height, 1, field.data),
        half: [field.width / 4, field.height / 4],
        home,
        ...home,
        angle: 0,
        vx: 0,
        vy: 0,
        spin: 0,
      };
    });
    scene = createTarget(gl, width, height, 1);
    fresh = createTarget(gl, width * DETAIL, height * DETAIL, 4);
    light = createPair(gl, width * DETAIL, height * DETAIL, 4);
    words = [...document.querySelectorAll('header p, nav, footer p')].map((element) => {
      const { left, top, right, bottom } = element.getBoundingClientRect();
      return [left + scrollX, top + scrollY, right + scrollX, bottom + scrollY];
    });
    if (!pointer.used) Object.assign(lamp, { x: width * 0.3, y: height * 0.3 });
    root.classList.remove('changed');
    moved = true;
  }

  // A point on the page, seen from a letter that may have moved and turned.
  function toLetter(letter, x, y) {
    const c = Math.cos(letter.angle);
    const s = Math.sin(letter.angle);
    const dx = x - letter.x;
    const dy = y - letter.y;
    return [c * dx + s * dy, c * dy - s * dx];
  }

  function letterAt(x, y, slack) {
    let best = null;
    let nearest = slack;
    for (const letter of letters) {
      const [u, v] = toLetter(letter, x, y);
      const d = letter.field.at(u + letter.half[0], v + letter.half[1]);
      if (d < nearest) [best, nearest] = [letter, d];
    }
    return best;
  }

  function moveLetters(dt) {
    let moving = false;
    for (const l of letters) {
      if (l === held) {
        // A spring between the pointer and the exact spot that was grabbed, so letters swing.
        const c = Math.cos(l.angle);
        const s = Math.sin(l.angle);
        const rx = c * l.grab[0] - s * l.grab[1];
        const ry = s * l.grab[0] + c * l.grab[1];
        const fx = pointer.x - l.x - rx;
        const fy = pointer.y - l.y - ry;
        l.vx += (fx * 260 - l.vx * 26) * dt;
        l.vy += (fy * 260 - l.vy * 26) * dt;
        l.spin += (((rx * fy - ry * fx) * 220) / (l.half[0] * l.half[1]) - l.spin * 7) * dt;
      } else if (returning) {
        const turn = Math.atan2(Math.sin(l.angle), Math.cos(l.angle));
        l.vx += ((l.home.x - l.x) * 60 - l.vx * 13) * dt;
        l.vy += ((l.home.y - l.y) * 60 - l.vy * 13) * dt;
        l.spin += (-turn * 60 - l.spin * 13) * dt;
      } else {
        const drag = Math.exp(-2.2 * dt);
        l.vx *= drag;
        l.vy *= drag;
        l.spin *= drag;
        // The edges of the page are soft walls.
        const room = Math.max(...l.half) - MARGIN;
        l.vx += (Math.min(Math.max(l.x, room), size[0] - room) - l.x) * 300 * dt;
        l.vy += (Math.min(Math.max(l.y, room), size[1] - room) - l.y) * 300 * dt;
      }
      if (Math.abs(l.vx) + Math.abs(l.vy) + Math.abs(l.spin) * 60 < 1) continue;
      l.x += l.vx * dt;
      l.y += l.vy * dt;
      l.angle += l.spin * dt;
      moving = true;
    }
    return moving;
  }

  // Until someone takes the lamp, it drifts around the name by itself.
  function moveLamp(dt) {
    let { x, y } = pointer;
    if (!pointer.used) {
      if (calm || waited > SHOW_ENDS) return 0;
      waited += dt;
      const t = waited * 0.24 + 0.9;
      x = size[0] * (0.5 - 0.42 * Math.cos(t));
      y = size[1] * (0.5 - 0.27 * Math.sin(t * 2 + 0.2));
    } else if (held || !pointer.present) return 0;
    const ease = 1 - Math.exp(-dt * 20);
    const dx = (x - lamp.x) * ease;
    const dy = (y - lamp.y) * ease;
    if (Math.hypot(dx, dy) < 0.05) return 0;
    lamp.x += dx;
    lamp.y += dy;
    return Math.hypot(dx, dy);
  }

  function drawScene() {
    drawInto(gl, scene);
    gl.clearColor(900, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.blendEquation(gl.MIN);
    for (const { texture, half, x, y, angle } of letters) {
      placeLetter({ letter: texture, size, half_: half, center: [x, y], turn: [Math.cos(angle), Math.sin(angle)] });
      cover(gl);
    }
    gl.blendEquation(gl.FUNC_ADD);
    gl.disable(gl.BLEND);
  }

  function traceLight() {
    // First, because a texture can't be read while it's still the one being drawn into.
    drawInto(gl, fresh);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);

    const seed = Math.random() * 97;
    const energy = ((900 * DETAIL) / count) * power;
    leaveLamp({ scene, size, lamp: [lamp.x, lamp.y], seed, count, energy });
    writeRays(rays[0], page, count);

    gl.blendFunc(gl.ONE, gl.ONE);
    for (let bounce = 0; bounce < BOUNCES; bounce++) {
      const from = bounce % 2;
      travel({ scene, size, seed: seed + bounce * 3.7 });
      writeRays(rays[1 - from], ends[from], count);
      gl.enable(gl.BLEND);
      gl.bindVertexArray(lines[from]);
      // Light that hasn't met the glass yet is dimmed, or it would drown out the light that has.
      drawRays({ size, spectrum, air: bounce ? 0.95 : 0.1 });
      gl.drawArraysInstanced(gl.LINES, 0, 2, count);
      gl.disable(gl.BLEND);
    }
    gl.bindVertexArray(page);
  }

  function frame(dt) {
    // Fewer rays if this device can't keep up.
    slow = dt > 1 / 25 ? slow + 1 : Math.max(0, slow - 0.5);
    if (slow > 30 && count > FEWEST_RAYS) {
      count = Math.max(FEWEST_RAYS, Math.round(count * 0.7));
      slow = 0;
    }

    const lettersMoved = moveLetters(dt) || moved;
    if (lettersMoved) drawScene();
    const lampMoved = moveLamp(dt);
    const enough = letterAt(lamp.x, lamp.y, 0) ? 0.22 : 1;
    const settling = Math.abs(enough - power) > 0.01;
    if (settling) power += (enough - power) * (1 - Math.exp(-dt * 14));
    averaged = lettersMoved || lampMoved || settling ? 0 : averaged + 1;
    moved = false;

    if (averaged < ENOUGH) {
      traceLight();
      const chase = lettersMoved ? 0.4 : Math.min(0.45, 0.14 + lampMoved * 0.05);
      drawInto(gl, light.next);
      blend({ before: light.now, after: fresh, share: averaged ? 1 / (averaged + 4) : chase });
      cover(gl);
      light.swap();
    }

    drawInto(gl, null);
    show({
      light: light.now,
      scene,
      size,
      lamp: [lamp.x, lamp.y],
      hue,
      textA: words[0],
      textB: words[1],
      textC: words[2],
      ratio: canvas.width / size[0],
    });
    cover(gl);
    root.style.cursor = held ? 'grabbing' : pointer.present && letterAt(pointer.x, pointer.y, 5) ? 'grab' : '';
    return averaged < ENOUGH;
  }

  function press() {
    held = letterAt(pointer.x, pointer.y, 10);
    if (!held) return;
    held.grab = toLetter(held, pointer.x, pointer.y);
    returning = false;
    root.classList.add('changed');
  }

  function release() {
    held = null;
  }

  undo.addEventListener('click', () => {
    returning = true;
    root.classList.remove('changed');
    wake();
  });

  source.addEventListener('click', () => {
    chosen = (chosen + 1) % SOURCES.length;
    const [name, temperature] = SOURCES[chosen];
    source.textContent = `${name}, ${temperature.toLocaleString('en-US')} K`;
    setLight(temperature);
    wake();
  });

  setLight(kelvin);
  start({ layout, frame, press, release });
}
