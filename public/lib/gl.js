// A thin layer over WebGL2: just enough to write a simulation as a list of passes.
//
// Every offscreen texture covers the page with its top row first, so shaders can work in CSS
// pixels with y pointing down, like the rest of the web. Only the pass to the screen flips.

const triangle = (y) => `#version 300 es
out vec2 uv;
void main() {
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  uv = vec2(p.x, ${y});
  gl_Position = vec4(p * 2. - 1., 0, 1);
}`;

export const OFFSCREEN = triangle('p.y');
export const SCREEN = triangle('1. - p.y');
export const HEAD = `#version 300 es
precision highp float;
precision highp sampler2D;
float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * .1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
`;
export const NOTHING = `#version 300 es
precision mediump float;
out vec4 o;
void main() { o = vec4(0); }`;

export function createContext(canvas) {
  const gl = canvas.getContext('webgl2', {
    alpha: false,
    antialias: false,
    depth: false,
    powerPreference: 'high-performance',
  });
  const canDrawFloats =
    gl?.getExtension('EXT_color_buffer_float') || gl?.getExtension('EXT_color_buffer_half_float');
  // Phones can take the graphics card back. If that happens, show the plain name again.
  canvas.addEventListener('webglcontextlost', () => {
    canvas.hidden = true;
    document.documentElement.classList.remove('drawn');
  });
  return canDrawFloats ? gl : null;
}

// Returns a function that switches to the program and sets its uniforms.
export function createProgram(gl, vertex, fragment, captured) {
  const program = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader));
  }
  if (captured) gl.transformFeedbackVaryings(program, captured, gl.INTERLEAVED_ATTRIBS);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));

  const uniforms = new Map();
  for (let i = 0; i < gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS); i++) {
    const { name, type } = gl.getActiveUniform(program, i);
    uniforms.set(name.replace('[0]', ''), { type, at: gl.getUniformLocation(program, name) });
  }

  return (values) => {
    let unit = 0;
    gl.useProgram(program);
    for (const [name, { type, at }] of uniforms) {
      const value = values[name];
      if (type === gl.SAMPLER_2D) {
        gl.activeTexture(gl.TEXTURE0 + unit);
        gl.bindTexture(gl.TEXTURE_2D, value.texture ?? value);
        gl.uniform1i(at, unit++);
      } else if (type === gl.FLOAT) gl.uniform1f(at, value);
      else if (type === gl.FLOAT_VEC2) gl.uniform2fv(at, value);
      else if (type === gl.FLOAT_VEC3) gl.uniform3fv(at, value);
      else if (type === gl.FLOAT_VEC4) gl.uniform4fv(at, value);
    }
  };
}

const FORMATS = { 1: ['R16F', 'RED'], 2: ['RG16F', 'RG'], 4: ['RGBA16F', 'RGBA'] };

export function createTexture(gl, width, height, channels, data = null, wrap = gl.CLAMP_TO_EDGE) {
  const [internal, format] = FORMATS[channels];
  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl[internal], width, height, 0, gl[format], data ? gl.FLOAT : gl.HALF_FLOAT, data);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
  return texture;
}

export function createTarget(gl, width, height, channels, wrap) {
  const w = Math.max(1, Math.round(width));
  const h = Math.max(1, Math.round(height));
  const texture = createTexture(gl, w, h, channels, null, wrap);
  const buffer = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, buffer);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
  gl.clearColor(0, 0, 0, 0);
  gl.clear(gl.COLOR_BUFFER_BIT);
  return { texture, buffer, width: w, height: h };
}

// Two targets that trade places, for passes that read what they wrote last time.
export function createPair(gl, ...size) {
  const pair = {
    now: createTarget(gl, ...size),
    next: createTarget(gl, ...size),
    swap() {
      [pair.now, pair.next] = [pair.next, pair.now];
    },
  };
  return pair;
}

export function destroy(gl, ...things) {
  for (const thing of things.flat()) {
    if (!thing) continue;
    if (thing.now) destroy(gl, thing.now, thing.next);
    else if (thing.buffer) {
      gl.deleteFramebuffer(thing.buffer);
      gl.deleteTexture(thing.texture);
    } else gl.deleteTexture(thing);
  }
}

export function drawInto(gl, target) {
  gl.bindFramebuffer(gl.FRAMEBUFFER, target?.buffer ?? null);
  gl.viewport(0, 0, target?.width ?? gl.canvas.width, target?.height ?? gl.canvas.height);
}

export const cover = (gl) => gl.drawArrays(gl.TRIANGLES, 0, 3);
