# tytusplanck.com

One page about me, where my last name is drawn as Planck's law. No framework, no dependencies, no build step.

- `public/index.html` is the content.
- `public/main.js` draws PLANCK. Each letter stands at one wavelength of light, and is as tall as
  Planck's law says that light is bright. Pointing at the word moves the peak, which sets the
  temperature. The letters are drawn to their height instead of stretched, so their strokes stay even.
- `public/style.css` colors the page from that temperature, `--kelvin`.

## Run it

```bash
python3 -m http.server -d public
```

Then open http://localhost:8000.

## Deploy

Vercel serves `public/` as it is. Pushing to `main` updates the live site, and any other branch gets a
preview. `package.json` is only there to tell Vercel which Node version to use.
