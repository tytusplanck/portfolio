# tytusplanck.com

One page about me, drawn with Planck's law. No framework, no dependencies, no build step.

- `public/index.html` is the content.
- `public/style.css` draws everything from a single custom property, `--kelvin`: the page color, the
  hill, the slider's thumb and the printed temperature.
- `public/main.js` changes `--kelvin` when you drag the hill, move the slider or pick a preset.

## Two more ways to play with it

Both draw the name with WebGL2 and fall back to plain text without it.

- `/iron`: the letters are hot metal. `public/iron/iron.js` simulates heat and how far the metal has
  been dragged, and Planck's law sets the glow.
- `/glass`: the letters are glass. `public/glass/glass.js` traces rays of single wavelengths through
  them, so the rainbows come out of the refraction.

They share `public/play.css` for the page and `public/lib/` for the graphics, type and light.

## Run it

```bash
python3 -m http.server -d public
```

Then open http://localhost:8000.

## Deploy

Vercel serves `public/` as it is. Pushing to `main` updates the live site, and any other branch gets a
preview. `package.json` is only there to tell Vercel which Node version to use.
