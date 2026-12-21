// The name is a graph. Each letter stands at one wavelength of light and is as tall as Planck's
// law says that light is bright. Wherever you point becomes the peak.

const SHORTEST = 230; // nanometers, at the left edge of the name
const LONGEST = 1560; // and at the right
const PEAK = 2897772; // Wien's law: the brightest wavelength × the temperature
const NAME = 'TYTUS PLANCK';

const root = document.documentElement;
const stage = document.querySelector('h1');
const drawing = document.querySelector('svg');
const reading = document.querySelector('.reading');
const slider = document.querySelector('input');
const calm = matchMedia('(prefers-reduced-motion: reduce)');

// How bright this wavelength is, compared with the brightest one.
function brightness(nm, kelvin) {
  const x = (nm * kelvin) / PEAK;
  return (Math.exp(4.965114) - 1) / (x ** 5 * (Math.exp(4.965114 / x) - 1));
}

// The lettering. Stretching a font would fatten its crossbars, so every letter is drawn to its
// height instead: `w` wide, `h` tall and `s` thick. Each gives a line to stroke and a shape to fill.

function rounded(w, h, s) {
  return { l: s / 2, r: w - s / 2, t: s / 2, b: h - s / 2, m: h / 2, c: Math.min(w * 0.3, (h - s) / 4) };
}

// A slanted stroke with level ends, given its middle at the top and at the bottom.
function slant(x0, y0, x1, y1, q) {
  return `M${x0 - q / 2} ${y0}H${x0 + q / 2}L${x1 + q / 2} ${y1}H${x1 - q / 2}Z`;
}

const across = (dx, dy, s) => s * Math.hypot(1, dx / dy); // a slanted stroke's width, side to side
const block = (x, y, w, h) => `M${x} ${y}h${w}v${h}h${-w}Z`;

const LETTERS = {
  T: (w, h, s) => [`M0 ${s / 2}H${w}M${w / 2} ${s / 2}V${h}`],
  L: (w, h, s) => [`M${s / 2} 0V${h - s / 2}H${w}`],
  U: (w, h, s) => {
    const { l, r, b, c } = rounded(w, h, s);
    return [`M${l} 0V${b - c}A${c} ${c} 0 0 0 ${l + c} ${b}H${r - c}A${c} ${c} 0 0 0 ${r} ${b - c}V0`];
  },
  C: (w, h, s) => {
    const { l, r, t, b, c } = rounded(w, h, s);
    const end = Math.max(t + c, h * 0.3);
    return [
      `M${r} ${end}V${t + c}A${c} ${c} 0 0 0 ${r - c} ${t}H${l + c}A${c} ${c} 0 0 0 ${l} ${t + c}` +
        `V${b - c}A${c} ${c} 0 0 0 ${l + c} ${b}H${r - c}A${c} ${c} 0 0 0 ${r} ${b - c}V${h - end}`,
    ];
  },
  S: (w, h, s) => {
    const { l, r, t, b, m, c } = rounded(w, h, s);
    const end = Math.max(t + c, h * 0.27);
    return [
      `M${r} ${end}V${t + c}A${c} ${c} 0 0 0 ${r - c} ${t}H${l + c}A${c} ${c} 0 0 0 ${l} ${t + c}` +
        `V${m - c}A${c} ${c} 0 0 0 ${l + c} ${m}H${r - c}A${c} ${c} 0 0 1 ${r} ${m + c}` +
        `V${b - c}A${c} ${c} 0 0 1 ${r - c} ${b}H${l + c}A${c} ${c} 0 0 1 ${l} ${b - c}V${h - end}`,
    ];
  },
  P: (w, h, s) => {
    const { l, r, t, c } = rounded(w, h, s);
    const low = Math.max(h * 0.56, t + 2 * c);
    return [`M${l} ${h}V${t}H${r - c}A${c} ${c} 0 0 1 ${r} ${t + c}V${low - c}A${c} ${c} 0 0 1 ${r - c} ${low}H${l}`];
  },
  Y: (w, h, s) => {
    const fork = h * 0.52;
    const left = (w - s) / 2;
    const q = across(left, fork, s);
    const notch = ((w / 2 - q) * fork) / left;
    return [
      '',
      `M0 0H${q}L${w / 2} ${notch}L${w - q} 0H${w}L${w - left} ${fork}V${h}H${left}V${fork}Z`,
    ];
  },
  A: (w, h, s) => {
    const q = across((w - s) / 2, h, s);
    const top = q * 0.35;
    const bar = h * 0.68;
    const inset = (w / 2) * (1 - bar / h) + q / 2;
    return [
      `M${inset} ${bar}H${w - inset}`,
      slant((w - top) / 2, 0, q / 2, h, q) + slant((w + top) / 2, 0, w - q / 2, h, q),
    ];
  },
  N: (w, h, s) => {
    const q = across(w - s, h, s);
    return ['', block(0, 0, s, h) + block(w - s, 0, s, h) + slant(q / 2, 0, w - q / 2, h, q)];
  },
  K: (w, h, s) => {
    const elbow = h * 0.66; // where the arm's lower edge meets the stem
    const q = across(w - s, elbow, s);
    const start = h * 0.36;
    const middle = w - q / 2 - ((w - s) * start) / elbow;
    const leg = across(w - middle - q / 2, h - start, s);
    return [
      '',
      block(0, 0, s, h) +
        `M${w - q} 0H${w}L${s} ${elbow}V${(elbow * (w - q - s)) / (w - s)}Z` +
        slant(middle, start, w - leg / 2, h, leg),
    ];
  },
};

// Layout

const letters = [...NAME.replace(' ', '')].map((character) => ({ character, height: 0, speed: 0 }));
drawing.innerHTML = '<g><path class="line" /><path class="shape" /></g>'.repeat(letters.length);
letters.forEach((letter, i) => (letter.element = drawing.children[i]));

let size;
let kelvin = 3000;
let target = kelvin;

function layout() {
  const { clientWidth: width, clientHeight: height } = stage;
  const w = width / 13.35; // eleven letters, nine gaps and the space
  const s = w * 0.29;
  const tallest = Math.min(height, width * 1.05); // on a phone, any taller and the letters clog
  size = { w, s, bottom: height, tallest, shortest: Math.max(s * 5.2, tallest * 0.2) };
  letters.forEach((letter, i) => {
    letter.x = i * w * 1.17 + (i > 4 ? w * 0.65 : 0);
    letter.nm = SHORTEST + ((letter.x + w / 2) / width) * (LONGEST - SHORTEST);
  });
  drawing.setAttribute('stroke-width', s);
}

const goal = ({ nm }) => size.shortest + (size.tallest - size.shortest) * brightness(nm, kelvin);

function draw() {
  for (const { character, height, x, element } of letters) {
    const [line, shape = ''] = LETTERS[character](size.w, height, size.s);
    element.setAttribute('transform', `translate(${x} ${size.bottom - height})`);
    element.children[0].setAttribute('d', line);
    element.children[1].setAttribute('d', shape);
  }
  root.style.setProperty('--kelvin', Math.round(kelvin));
  reading.textContent = `${Math.round(kelvin).toLocaleString('en-US')} K`;
}

// Movement: the temperature eases toward its target, and each letter follows on a spring.

let previous = 0;

function step(dt) {
  kelvin *= (target / kelvin) ** (1 - Math.exp(-dt * 14));
  let moving = Math.abs(kelvin - target) > 0.5;
  for (const letter of letters) {
    const away = goal(letter) - letter.height;
    letter.speed += (away * 260 - letter.speed * 23) * dt;
    letter.height += letter.speed * dt;
    moving ||= Math.abs(away) > 0.1 || Math.abs(letter.speed) > 1;
  }
  return moving;
}

function settle() {
  kelvin = target;
  for (const letter of letters) Object.assign(letter, { height: goal(letter), speed: 0 });
  draw();
}

function tick(now) {
  const elapsed = Math.min(0.05, Math.max(0, now - previous) / 1000);
  previous = now;
  let moving;
  for (let i = 0; i < 4; i++) moving = step(elapsed / 4);
  if (!moving) {
    previous = 0;
    return settle();
  }
  draw();
  requestAnimationFrame(tick);
}

function setTemperature(next) {
  target = Math.min(PEAK / SHORTEST, Math.max(PEAK / LONGEST, next));
  slider.value = target;
  slider.setAttribute('aria-valuetext', `${Math.round(target).toLocaleString('en-US')} kelvin`);
  if (calm.matches) return settle();
  if (previous) return;
  previous = performance.now();
  requestAnimationFrame(tick);
}

function point(event) {
  const { left, width } = stage.getBoundingClientRect();
  const x = Math.min(1, Math.max(0, (event.clientX - left) / width));
  setTemperature(PEAK / (SHORTEST + x * (LONGEST - SHORTEST)));
}

stage.addEventListener('pointermove', point);
stage.addEventListener('pointerdown', point);
slider.addEventListener('input', () => setTemperature(slider.valueAsNumber));
for (const button of document.querySelectorAll('.axis button')) {
  button.addEventListener('click', () => setTemperature(Number(button.style.getPropertyValue('--k'))));
}

// The first frame is the plain name, already readable. Then it takes its shape.
root.classList.add('drawn');
new ResizeObserver(() => {
  const first = !size;
  layout();
  if (!first || calm.matches) return settle();
  for (const letter of letters) letter.height = size.shortest;
  draw();
  setTemperature(kelvin);
}).observe(stage);
