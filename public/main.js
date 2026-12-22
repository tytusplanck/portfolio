// PLANCK is a graph. Each letter stands at one wavelength of light and is as tall as Planck's
// law says that light is bright. Wherever you point becomes the peak.

const SHORTEST = 230; // nanometers, at the left edge of the name
const LONGEST = 1560; // and at the right
const PEAK = 2897772; // Wien's law: the brightest wavelength × the temperature

const root = document.documentElement;
const main = document.querySelector('main');
const stage = document.querySelector('.curve');
const drawing = document.querySelector('svg');
const note = document.querySelector('.caption');
const reading = document.querySelector('.reading');
const peak = document.querySelector('.peak');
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
  return { l: s / 2, r: w - s / 2, t: s / 2, b: h - s / 2, c: Math.min(w * 0.3, (h - s) / 4) };
}

// A slanted stroke with level ends, given its middle at the top and at the bottom.
function slant(x0, y0, x1, y1, q) {
  return `M${x0 - q / 2} ${y0}H${x0 + q / 2}L${x1 + q / 2} ${y1}H${x1 - q / 2}Z`;
}

const across = (dx, dy, s) => s * Math.hypot(1, dx / dy); // a slanted stroke's width, side to side
const block = (x, y, w, h) => `M${x} ${y}h${w}v${h}h${-w}Z`;

const LETTERS = {
  L: (w, h, s) => [`M${s / 2} 0V${h - s / 2}H${w}`],
  C: (w, h, s) => {
    const { l, r, t, b, c } = rounded(w, h, s);
    const end = Math.max(t + c, h * 0.3);
    return [
      `M${r} ${end}V${t + c}A${c} ${c} 0 0 0 ${r - c} ${t}H${l + c}A${c} ${c} 0 0 0 ${l} ${t + c}` +
        `V${b - c}A${c} ${c} 0 0 0 ${l + c} ${b}H${r - c}A${c} ${c} 0 0 0 ${r} ${b - c}V${h - end}`,
    ];
  },
  P: (w, h, s) => {
    const { l, r, t, c } = rounded(w, h, s);
    const low = Math.max(h * 0.56, t + 2 * c);
    return [`M${l} ${h}V${t}H${r - c}A${c} ${c} 0 0 1 ${r} ${t + c}V${low - c}A${c} ${c} 0 0 1 ${r - c} ${low}H${l}`];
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

const letters = [...'PLANCK'].map((character) => ({ character, height: 0, speed: 0 }));
drawing.innerHTML = '<g><path class="line" /><path class="shape" /></g>'.repeat(letters.length);
letters.forEach((letter, i) => (letter.element = drawing.children[i]));

let size;
let kelvin = 3000;
let target = kelvin;
let held; // the finger or mouse button that has hold of the letters

function layout() {
  const { clientWidth: width, clientHeight: height } = stage;
  const w = width / 6.7; // six letters and the gaps between them
  const s = w * 0.27;
  const tallest = Math.min(height, width * 0.9);
  size = { w, s, bottom: height, tallest, shortest: tallest * 0.45 };
  letters.forEach((letter, i) => {
    letter.x = i * w * 1.14;
    letter.nm = SHORTEST + ((letter.x + w / 2) / width) * (LONGEST - SHORTEST);
  });
  drawing.setAttribute('stroke-width', s);
}

function caption(kelvin) {
  reading.textContent = `${Math.round(kelvin).toLocaleString('en-US')} K`;
  peak.textContent = `${Math.round(PEAK / kelvin).toLocaleString('en-US')} nm`;
}

// More digits can push the caption onto another line, and that would move the letters. Keep the room.
function reserve() {
  note.style.minHeight = 0;
  const heights = [SHORTEST, LONGEST].map((nm) => {
    caption(PEAK / nm);
    return note.getBoundingClientRect().height;
  });
  note.style.minHeight = `${Math.ceil(Math.max(...heights))}px`;
  caption(kelvin);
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
  caption(kelvin);
}

// Movement: the temperature eases toward its target, and each letter follows on a spring. While
// they're held, both tighten up, so the peak stays under the finger.

let previous = 0;

function step(dt) {
  const [ease, pull, drag] = held?.sliding ? [45, 900, 48] : [14, 260, 23];
  kelvin *= (target / kelvin) ** (1 - Math.exp(-dt * ease));
  let moving = Math.abs(kelvin - target) > 0.5;
  for (const letter of letters) {
    const away = goal(letter) - letter.height;
    letter.speed += (away * pull - letter.speed * drag) * dt;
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

// A mouse only has to hover. A finger takes hold, and keeps hold wherever it goes until it lifts.
// It can start on the letters or on the scale below, where a touch that stays put is still a tap.

function slide(event) {
  if (!held.sliding) main.setPointerCapture(event.pointerId);
  held.sliding = true;
  point(event);
}

main.addEventListener('pointerdown', (event) => {
  if (!event.isPrimary || event.button || event.target.closest('.caption')) return;
  held = { id: event.pointerId, from: event.clientX, sliding: false };
  if (stage.contains(event.target)) slide(event);
});

// On the window, so a quick flick out of the area isn't missed.
addEventListener('pointermove', (event) => {
  if (event.pointerId === held?.id) {
    if (held.sliding || Math.abs(event.clientX - held.from) > 10) slide(event);
  } else if (event.pointerType !== 'touch' && stage.contains(event.target)) {
    point(event);
  }
});

let slid = false; // so that letting go over a label isn't taken for a tap on it
for (const type of ['pointerup', 'pointercancel']) {
  addEventListener(type, (event) => {
    if (event.pointerId !== held?.id) return;
    slid = held.sliding;
    held = undefined;
  });
}

// Zoomed in, the letters can fill the screen, so let go of the gestures that zoom back out.
visualViewport?.addEventListener('resize', () => {
  root.classList.toggle('zoomed', visualViewport.scale > 1.01);
});

slider.addEventListener('input', () => setTemperature(slider.valueAsNumber));
for (const button of document.querySelectorAll('.axis button')) {
  button.addEventListener('click', (event) => {
    if (event.detail && slid) return; // a key press has no detail
    setTemperature(Number(button.style.getPropertyValue('--k')));
  });
}

// The first frame is the plain word, already readable. Then it takes its shape.
root.classList.add('drawn');
reserve();
addEventListener('resize', reserve);
new ResizeObserver(() => {
  const first = !size;
  layout();
  if (calm.matches || (!first && !previous)) return settle();
  if (!first) return; // already moving, so the next frame takes the new size
  for (const letter of letters) letter.height = size.shortest;
  draw();
  setTemperature(kelvin);
}).observe(stage);
