/*
 * The sheen layer: one small WebGL canvas behind the whole panel.
 *
 * It draws two things and nothing else — a very slow specular drift, like
 * light moving across a curved glass surface, and a handful of slowly rising
 * motes. Both are generated in the fragment shader; there is no texture, no
 * particle buffer and no per-element context.
 *
 * It is written to cost nothing when nothing is happening:
 *   - the loop stops completely once the animation has settled and no pointer
 *     has moved for a moment, and restarts on interaction;
 *   - it never runs at all in plain mode (eco, or prefers-reduced-motion);
 *   - it never runs while the panel is hidden;
 *   - the canvas is a fraction of the panel's pixel size and is upscaled, so
 *     the fill cost stays tiny next to a decoding wallpaper.
 *
 * The wallpaper is the point. This is the garnish, and the garnish yields.
 */

const VERTEX = `#version 300 es
in vec2 p;
void main() { gl_Position = vec4(p, 0.0, 1.0); }`

const FRAGMENT = `#version 300 es
precision mediump float;
out vec4 fragColor;
uniform vec2 uSize;
uniform float uTime;
uniform vec2 uPointer;
uniform vec3 uTint;
uniform float uMotes;

// Two-dot hash, the same construction the ocean uses, so the grain reads as
// part of the same family rather than as generic noise.
float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453) * 2.0 - 1.0;
}

float gradNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  float a = hash(i);
  float b = hash(i + vec2(1.0, 0.0));
  float c = hash(i + vec2(0.0, 1.0));
  float d = hash(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

float fbm(vec2 p) {
  return gradNoise(p) + 0.5 * gradNoise(p * 2.04 + vec2(17.3, 9.1)) + 0.25 * gradNoise(p * 4.11 + vec2(42.7, 28.6));
}

void main() {
  vec2 uv = gl_FragCoord.xy / uSize;
  vec2 aspect = vec2(uSize.x / uSize.y, 1.0);

  // Specular drift. The periods are deliberately long and mutually prime so
  // the highlight never visibly repeats, and the whole field crosses the panel
  // over minutes, not seconds.
  float t = uTime * 0.016;
  float sweep = fbm(vec2(uv.x * 1.6 + t * 0.35, uv.y * 2.1 - t * 0.22));
  float band = smoothstep(0.35, 0.95, sweep) * smoothstep(1.0, 0.25, uv.y);
  float glow = pow(band, 1.8) * 0.085;

  // A soft lens under the pointer: the surface appears to bulge slightly where
  // a finger would press it. It fades out entirely when the pointer leaves.
  float d = length((uv - uPointer) * aspect);
  float lens = exp(-d * d * 9.0) * 0.06 * step(0.0, uPointer.x);

  // Motes: a few slow points of light rising through the panel. Off whenever
  // the wallpaper is playing, because two moving things is one too many.
  float motes = 0.0;
  if (uMotes > 0.5) {
    for (int i = 0; i < 7; i++) {
      float fi = float(i);
      float seed = fi * 37.17;
      float x = fract(sin(seed) * 43758.5453);
      float speed = 0.004 + fract(sin(seed + 1.3) * 24634.6345) * 0.004;
      float y = fract(fract(sin(seed + 2.7) * 15731.743) + uTime * speed);
      vec2 q = (uv - vec2(x, y)) * aspect;
      motes += exp(-dot(q, q) * 2600.0) * 0.5;
    }
  }

  float v = glow + lens + motes * 0.09;
  fragColor = vec4(uTint * v, v);
}`

function compile(gl, type, source) {
  const shader = gl.createShader(type)
  gl.shaderSource(shader, source)
  gl.compileShader(shader)
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(shader)
    gl.deleteShader(shader)
    throw new Error(log || 'shader failed to compile')
  }
  return shader
}

export function createSheen(canvas, options = {}) {
  // A plain surface asked for no sheen at all: do not even take a context.
  if (options.plain) return { stop() {}, setPlain() {}, setMotes() {}, running: false }

  const gl = canvas.getContext('webgl2', { alpha: true, antialias: false, premultipliedAlpha: true, powerPreference: 'low-power' })
  if (!gl) return { stop() {}, setPlain() {}, setMotes() {}, running: false }

  let program
  try {
    program = gl.createProgram()
    gl.attachShader(program, compile(gl, gl.VERTEX_SHADER, VERTEX))
    gl.attachShader(program, compile(gl, gl.FRAGMENT_SHADER, FRAGMENT))
    gl.linkProgram(program)
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program) || 'link failed')
  } catch {
    return { stop() {}, setPlain() {}, setMotes() {}, running: false }
  }

  const buffer = gl.createBuffer()
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
  const position = gl.getAttribLocation(program, 'p')
  gl.enableVertexAttribArray(position)
  gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0)

  const uniforms = {
    size: gl.getUniformLocation(program, 'uSize'),
    time: gl.getUniformLocation(program, 'uTime'),
    pointer: gl.getUniformLocation(program, 'uPointer'),
    tint: gl.getUniformLocation(program, 'uTint'),
    motes: gl.getUniformLocation(program, 'uMotes'),
  }

  // Quarter resolution. The sheen is a wide, soft field; nobody can tell, and
  // it is four times less fill for the GPU that is already decoding a video.
  const SCALE = 0.5
  let width = 0
  let height = 0
  const resize = () => {
    const w = Math.max(1, Math.round(canvas.clientWidth * SCALE))
    const h = Math.max(1, Math.round(canvas.clientHeight * SCALE))
    if (w === width && h === height) return
    width = w
    height = h
    canvas.width = w
    canvas.height = h
    gl.viewport(0, 0, w, h)
  }

  let pointer = [-1, -1]
  let tint = options.tint ?? [0.62, 0.84, 0.92]
  let motes = options.motes ? 1 : 0
  let plain = false
  let running = false
  let frame = 0
  let idleAt = 0
  const start = performance.now()

  const draw = (now) => {
    frame = 0
    if (plain) { running = false; return }
    resize()
    gl.useProgram(program)
    gl.enable(gl.BLEND)
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
    gl.uniform2f(uniforms.size, width, height)
    gl.uniform1f(uniforms.time, (now - start) / 1000)
    gl.uniform2f(uniforms.pointer, pointer[0], pointer[1])
    gl.uniform3f(uniforms.tint, tint[0], tint[1], tint[2])
    gl.uniform1f(uniforms.motes, motes)
    gl.drawArrays(gl.TRIANGLES, 0, 3)

    // Stop once the sheen has had time to settle and nothing has touched it.
    // Restarting is one frame; staying awake forever is a cost all day.
    if (now > idleAt && pointer[0] < 0 && !motes) { running = false; return }
    running = true
    frame = requestAnimationFrame(draw)
  }

  const wake = (forMs = 2600) => {
    idleAt = Math.max(idleAt, performance.now() + forMs)
    if (!running && !plain && document.visibilityState !== 'hidden') {
      running = true
      frame = requestAnimationFrame(draw)
    }
  }

  const onPointer = (event) => {
    const rect = canvas.getBoundingClientRect()
    pointer = [(event.clientX - rect.left) / rect.width, 1 - (event.clientY - rect.top) / rect.height]
    wake()
  }
  const onLeave = () => { pointer = [-1, -1]; wake(900) }
  const onVisibility = () => { if (document.visibilityState === 'hidden') { cancelAnimationFrame(frame); running = false } else wake() }

  window.addEventListener('pointermove', onPointer, { passive: true })
  window.addEventListener('pointerleave', onLeave, { passive: true })
  window.addEventListener('resize', () => wake(), { passive: true })
  document.addEventListener('visibilitychange', onVisibility)

  wake(4200)

  return {
    get running() { return running },
    wake,
    setTint(next) { tint = next; wake() },
    setMotes(on) { motes = on ? 1 : 0; wake() },
    setPlain(next) {
      plain = next
      if (plain) { cancelAnimationFrame(frame); running = false; gl.clear(gl.COLOR_BUFFER_BIT) } else wake()
    },
    stop() {
      cancelAnimationFrame(frame)
      running = false
      window.removeEventListener('pointermove', onPointer)
      window.removeEventListener('pointerleave', onLeave)
      document.removeEventListener('visibilitychange', onVisibility)
    },
  }
}
