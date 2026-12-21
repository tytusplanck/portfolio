// The stylesheet draws the page from --kelvin. All this file does is change it.

const root = document.documentElement;
const hill = document.querySelector('.hill');
const slider = document.querySelector('#temperature');
const buttons = document.querySelectorAll('.scale button');

const read = (element, name) => Number(getComputedStyle(element).getPropertyValue(name));
const coldest = read(root, '--coldest');
const hottest = read(root, '--hottest');

function setTemperature(kelvin, { glide = false } = {}) {
  const next = Math.round(Math.min(hottest, Math.max(coldest, kelvin)));
  root.style.animation = 'none';
  root.classList.toggle('glide', glide);
  root.style.setProperty('--kelvin', next);
  slider.value = Math.log(next / coldest) / Math.log(hottest / coldest);
  slider.setAttribute('aria-valuetext', `${next.toLocaleString('en-US')} kelvin`);
}

slider.addEventListener('input', () => {
  setTemperature(coldest * (hottest / coldest) ** slider.valueAsNumber);
});

for (const button of buttons) {
  button.addEventListener('click', () => setTemperature(read(button, '--k'), { glide: true }));
}

// A point on the hill keeps the same temperature × wavelength however the hill stretches, so
// holding that product still keeps the point you grabbed under your finger.
let grip = 0;
const wavelength = (event) => Math.max(1, event.clientX - hill.getBoundingClientRect().left);

hill.addEventListener('pointerdown', (event) => {
  if (event.button !== 0) return;
  hill.setPointerCapture(event.pointerId);
  grip = read(root, '--kelvin') * wavelength(event);
});

hill.addEventListener('pointermove', (event) => {
  if (hill.hasPointerCapture(event.pointerId)) setTemperature(grip / wavelength(event));
});
