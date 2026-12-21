// Turns the page's own text into geometry. The browser sets the type; this asks where every
// letter landed, then measures how far each pixel is from its outline.

export function findLetters(element) {
  const letters = [];
  const range = document.createRange();
  const pen = document.createElement('canvas').getContext('2d');
  const nodes = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);

  while (nodes.nextNode()) {
    const node = nodes.currentNode;
    const style = getComputedStyle(node.parentElement);
    const font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
    pen.font = font;

    [...node.data].forEach((character, i) => {
      if (!character.trim()) return;
      range.setStart(node, i);
      range.setEnd(node, i + 1);
      const box = range.getBoundingClientRect();
      const ink = pen.measureText(character);
      const { fontBoundingBoxAscent: above, fontBoundingBoxDescent: below } = ink;
      letters.push({
        character,
        font,
        x: box.left + scrollX,
        y: box.top + scrollY + (box.height - above - below) / 2 + above, // the baseline
        left: -ink.actualBoundingBoxLeft,
        top: -ink.actualBoundingBoxAscent,
        right: ink.actualBoundingBoxRight,
        bottom: ink.actualBoundingBoxDescent,
      });
    });
  }
  return letters;
}

// Distance to the nearest edge of whatever `draw` paints, in CSS pixels, negative inside.
// Felzenszwalb and Huttenlocher's exact transform, started from the antialiased edge.
export function measureDistance(width, height, scale, draw) {
  const w = Math.ceil(width * scale);
  const h = Math.ceil(height * scale);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const pen = canvas.getContext('2d', { willReadFrequently: true });
  pen.scale(scale, scale);
  draw(pen);

  const far = 1e20;
  const pixels = pen.getImageData(0, 0, w, h).data;
  const outside = new Float64Array(w * h);
  const inside = new Float64Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const edge = 0.5 - pixels[i * 4 + 3] / 255;
    outside[i] = edge === 0.5 ? far : Math.max(0, edge) ** 2;
    inside[i] = edge === -0.5 ? far : Math.min(0, edge) ** 2;
  }

  const longest = Math.max(w, h);
  const row = new Float64Array(longest);
  const bounds = new Float64Array(longest + 1);
  const roots = new Uint16Array(longest);
  const sweep = (grid, start, stride, length) => {
    roots[0] = 0;
    bounds[0] = -far;
    bounds[1] = far;
    row[0] = grid[start];
    for (let q = 1, k = 0, crossing; q < length; q++) {
      row[q] = grid[start + q * stride];
      do {
        const r = roots[k];
        crossing = (row[q] - row[r] + q * q - r * r) / (q - r) / 2;
      } while (crossing <= bounds[k] && --k > -1);
      roots[++k] = q;
      bounds[k] = crossing;
      bounds[k + 1] = far;
    }
    for (let q = 0, k = 0; q < length; q++) {
      while (bounds[k + 1] < q) k++;
      grid[start + q * stride] = row[roots[k]] + (q - roots[k]) ** 2;
    }
  };
  for (const grid of [outside, inside]) {
    for (let x = 0; x < w; x++) sweep(grid, x, w, h);
    for (let y = 0; y < h; y++) sweep(grid, y * w, 1, w);
  }

  const data = new Float32Array(w * h);
  for (let i = 0; i < data.length; i++) data[i] = (Math.sqrt(outside[i]) - Math.sqrt(inside[i])) / scale;
  return {
    data,
    width: w,
    height: h,
    at(x, y) {
      const px = Math.round(x * scale);
      const py = Math.round(y * scale);
      return px < 0 || py < 0 || px >= w || py >= h ? Infinity : data[py * w + px];
    },
  };
}
