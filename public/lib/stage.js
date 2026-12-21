// The clock and the pointer. `draw` says whether anything is still moving; when nothing is, the
// loop stops, and the next touch of the pointer starts it again.

export const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
export const pointer = { x: 0, y: 0, down: false, present: false, used: false };

let draw = () => false;
let request = 0;
let previous = 0;

export function advance(seconds) {
  return draw(seconds);
}

function tick(now) {
  const elapsed = previous ? (now - previous) / 1000 : 1 / 60;
  previous = now;
  request = 0;
  if (advance(Math.min(elapsed, 1 / 20))) wake();
  else previous = 0;
}

export function wake() {
  request ||= requestAnimationFrame(tick);
}

export function start({ layout, frame, press = () => {}, release = () => {} }) {
  draw = frame;

  const follow = (event) => {
    pointer.x = event.pageX;
    pointer.y = event.pageY;
    pointer.present = true;
    pointer.used = true;
    wake();
  };
  const lift = (event) => {
    if (pointer.down) release();
    pointer.down = false;
    if (event.pointerType !== 'mouse') pointer.present = false;
    wake();
  };
  addEventListener('pointermove', (event) => event.isPrimary && follow(event));
  addEventListener('pointerdown', (event) => {
    if (!event.isPrimary || event.button || event.target.closest('a, button')) return;
    follow(event);
    pointer.down = true;
    press();
  });
  addEventListener('pointerup', lift);
  addEventListener('pointercancel', lift);
  document.documentElement.addEventListener('pointerleave', () => (pointer.present = false));

  let size = '';
  new ResizeObserver(() => {
    const { clientWidth: width, clientHeight: height } = document.body;
    if (size === (size = `${width} ${height}`)) return;
    layout(width, height);
    advance(1 / 60); // before the browser paints, so the name never blinks
    document.documentElement.classList.add('drawn');
    wake();
  }).observe(document.body);
}
