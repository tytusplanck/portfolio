// Planck's law, as an eye sees it.

// How brightly a body at `kelvin` shines at one wavelength, in nanometers. Relative units.
export const radiance = (nm, kelvin) => (nm / 560) ** -5 / Math.expm1(14387769 / (nm * kelvin));

// What one wavelength looks like, in linear sRGB. Pure colors fall outside what a screen can
// show, so channels can be negative until enough of them are added together. The three curves are
// Wyman, Sloan and Shirley's fit to the CIE 1931 observer.
export function wavelengthColor(nm) {
  const lobe = (center, below, above) => Math.exp(-0.5 * ((nm - center) / (nm < center ? below : above)) ** 2);
  const x = 1.056 * lobe(599.8, 37.9, 31) + 0.362 * lobe(442, 16, 26.7) - 0.065 * lobe(501.1, 20.4, 26.2);
  const y = 0.821 * lobe(568.8, 46.9, 40.5) + 0.286 * lobe(530.9, 16.3, 31.1);
  const z = 1.217 * lobe(437, 11.8, 36) + 0.681 * lobe(459, 26, 13.8);
  return [
    3.2406 * x - 1.5372 * y - 0.4986 * z,
    -0.9689 * x + 1.8758 * y + 0.0415 * z,
    0.0557 * x - 0.204 * y + 1.057 * z,
  ];
}

// The color of something this hot, in linear sRGB, with its strongest channel at 1.
export function heatColor(kelvin) {
  const sum = [0, 0, 0];
  for (let nm = 380; nm <= 780; nm += 5) {
    const power = radiance(nm, kelvin);
    wavelengthColor(nm).forEach((value, i) => (sum[i] += value * power));
  }
  const most = Math.max(...sum);
  return sum.map((value) => Math.max(0, value / most));
}
