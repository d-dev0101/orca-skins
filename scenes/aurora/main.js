// ============================================================================
//  AURORA — magnetospheric curtains over a procedural starfield
//  WebGPU · Three.js 0.178 · TSL node shaders
//
//  Specification: prompts/aurora.md. Every constant below is from there.
//  Deviation from §1: the import map points at the vendored three.js copy
//  under plugin/panel/ocean/vendor rather than jsDelivr, because this scene
//  also has to render with no network, the way an Orca panel does.
//
//  Pacing (§13) is a hard constraint, not a preference. Every period in this
//  file is minutes long. Nothing pans, nothing flickers, nothing jumps.
// ============================================================================

import * as THREE from 'three'
import {
  Fn, pass, uniform, float, vec2, vec3, vec4,
  sin, cos, dot, normalize, mix, pow, max, min, abs, clamp, fract, floor,
  smoothstep, exp, length, atan,
  positionLocal, positionWorld, cameraPosition, normalLocal,
} from 'three/tsl'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { bloom } from 'three/addons/tsl/display/BloomNode.js'

const REDUCED_MOTION = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches

// ----------------------------------------------------------------------------
// SECTION 1 · SHARED UNIFORMS (§3)
// ----------------------------------------------------------------------------

const uTime = uniform(0)
const uActivity = uniform(0.6)
const uAltitude = uniform(1.0)
const uGreen = uniform(new THREE.Vector3(0.18, 1.0, 0.52))
const uCrimson = uniform(new THREE.Vector3(0.86, 0.16, 0.42))
const uViolet = uniform(new THREE.Vector3(0.42, 0.26, 0.90))
const uZenith = uniform(new THREE.Vector3(0.016, 0.024, 0.055))
const uHorizon = uniform(new THREE.Vector3(0.045, 0.058, 0.102))
const uStarGain = uniform(1.24)
const uMilkyWay = uniform(0.82)
const uCrownGain = uniform(0.3)

// ----------------------------------------------------------------------------
// SECTION 2 · NOISE (§4) — the same construction Open Sea uses, so the grain
// of the two skins comes from the same family.
// ----------------------------------------------------------------------------

const hash2 = Fn(([p]) => {
  const h = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)))
  return fract(sin(h).mul(43758.5453)).mul(2).sub(1)
})

const hash21 = Fn(([p]) => fract(sin(dot(p, vec2(127.1, 311.7))).mul(43758.5453)))

const hash31 = Fn(([p]) => {
  const a = fract(sin(dot(p, vec2(127.1, 311.7))).mul(43758.5453))
  const b = fract(sin(dot(p, vec2(269.5, 183.3))).mul(43758.5453))
  const c = fract(sin(dot(p, vec2(113.5, 271.9))).mul(43758.5453))
  return vec3(a, b, c)
})

const gradNoise = Fn(([p]) => {
  const i = floor(p)
  const f = fract(p)
  // Quintic interpolation: f^3 * (f * (f * 6 - 15) + 10)
  const u = f.mul(f).mul(f).mul(f.mul(f.mul(6).sub(15)).add(10))
  const a = dot(hash2(i), f)
  const b = dot(hash2(i.add(vec2(1, 0))), f.sub(vec2(1, 0)))
  const c = dot(hash2(i.add(vec2(0, 1))), f.sub(vec2(0, 1)))
  const d = dot(hash2(i.add(vec2(1, 1))), f.sub(vec2(1, 1)))
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y)
})

const fbm = Fn(([p]) => gradNoise(p)
  .add(gradNoise(p.mul(2.04).add(vec2(17.3, 9.1))).mul(0.5))
  .add(gradNoise(p.mul(4.11).add(vec2(42.7, 28.6))).mul(0.25)))

const fbm5 = Fn(([p]) => {
  let sum = gradNoise(p)
  let amplitude = 0.5
  let scaled = p.mul(2.03).add(vec2(19.7, 7.3))
  for (let octave = 0; octave < 4; octave += 1) {
    sum = sum.add(gradNoise(scaled).mul(amplitude))
    amplitude *= 0.5
    scaled = scaled.mul(2.03).add(vec2(19.7, 7.3))
  }
  return sum
})

// ----------------------------------------------------------------------------
// SECTION 3 · STARFIELD (§5)
//
// Lattice-generated, never sprites or a texture: three orthogonal projections
// so the poles do not pile up, a steep point-spread so stars stay points at any
// zoom, and a twinkle whose period is measured in minutes.
// ----------------------------------------------------------------------------

const starLayer = Fn(([p, seed]) => {
  const cell = floor(p)
  const local = fract(p)
  const h = hash31(cell.add(seed))
  const magnitude = h.z.mul(0.5).add(0.5)
  // Only the brightest 14% of cells hold a star.
  const present = smoothstep(0.86, 0.90, magnitude)
  const centre = vec2(h.x, h.y).mul(0.8).add(0.1)
  const d = length(local.sub(centre))
  const core = exp(d.mul(d).mul(-1400.0).div(magnitude.mul(magnitude)))
  // Twinkle: amplitude 0.12, period well over fifty seconds.
  const twinkle = float(1).add(sin(uTime.mul(magnitude.mul(0.05).add(0.08)).add(h.x.mul(6.283))).mul(0.12))
  const warm = vec3(1.0, 0.86, 0.68)
  const cool = vec3(0.78, 0.86, 1.0)
  const tint = mix(cool, warm, hash21(cell.add(31.7)))
  return tint.mul(core.mul(present).mul(twinkle).mul(magnitude))
})

const starField = Fn(([dir]) => {
  const scale = float(220.0)
  return starLayer(dir.xy.mul(scale), vec2(0.0, 0.0))
    .add(starLayer(dir.yz.mul(scale), vec2(37.0, 11.0)))
    .add(starLayer(dir.zx.mul(scale), vec2(73.0, 29.0)))
    .mul(uStarGain)
})

// ----------------------------------------------------------------------------
// SECTION 4 · MILKY WAY (§6) — completely static. It is the stellar background;
// it takes no part in any animation.
// ----------------------------------------------------------------------------

const milkyWay = Fn(([dir]) => {
  const bandNormal = normalize(vec3(0.42, 0.86, 0.29))
  const b = abs(dot(dir, bandNormal))
  const band = smoothstep(0.30, 0.03, b)
  const v = fbm5(dir.xz.mul(2.6).add(dir.y.mul(1.4))).mul(0.5).add(0.5)
  const bright = smoothstep(0.52, 0.95, v)
  // Dust lanes.
  const dust = float(1).sub(smoothstep(0.52, 0.86, fbm(dir.xz.mul(5.1).add(vec2(71.3, 17.9))).mul(0.5).add(0.5)).mul(0.65))
  const cool = vec3(0.62, 0.66, 0.82)
  const warm = vec3(0.86, 0.80, 0.70)
  return mix(cool, warm, bright).mul(bright.mul(band).mul(dust).mul(uMilkyWay).mul(0.22))
})

// ----------------------------------------------------------------------------
// SECTION 5 · NIGHT SKY DOME
// ----------------------------------------------------------------------------

const skyColor = Fn(([direction]) => {
  const dir = normalize(direction)
  const up = clamp(dir.y, -0.2, 1.0)
  const gradient = mix(uHorizon, uZenith, pow(max(up, 0.0), 0.55))
  return gradient.add(milkyWay(dir)).add(starField(dir))
})

// ----------------------------------------------------------------------------
// SECTION 6 · AURORA CURTAINS (§7)
//
// Four open cylinders. The vertex node folds them in the horizontal direction
// only; the colour node stacks three emission bands by height and modulates
// them with horizontal rays, which is where real aurora gets its structure:
// electrons precipitate along field lines, so the striation is vertical and the
// variation is horizontal.
// ----------------------------------------------------------------------------

const CURTAINS = 4

function curtainMaterial(index) {
  const phase = float(index * 1.37)
  const speed = float(0.012 + index * 0.0035)
  const height = 1200
  // Arc centre and half-width, in radians. Offsetting each layer is what makes
  // four sheets read as one drifting band instead of concentric tubes.
  const arcCentre = float(-1.57 + (index - 1.5) * 0.30)
  const arcHalf = float(1.38 - index * 0.07)

  const material = new THREE.MeshBasicNodeMaterial()
  material.transparent = true
  material.depthWrite = false
  material.side = THREE.DoubleSide
  material.blending = THREE.AdditiveBlending

  material.positionNode = Fn(() => {
    const p = positionLocal
    const angle = atan(p.z, p.x)
    const h = p.y.div(height).add(0.5)
    const fold = fbm(vec2(angle.mul(2.1).add(phase), uTime.mul(speed)))
      .add(fbm(vec2(angle.mul(5.3).add(phase.mul(2.0)), uTime.mul(speed.mul(1.6)))).mul(0.45))
    const radial = normalize(vec3(p.x, 0.0, p.z))
    const push = fold.mul(26.0).mul(uActivity).mul(h.mul(0.65).add(0.35))
    return vec3(p.x.add(radial.x.mul(push)), p.y.mul(uAltitude), p.z.add(radial.z.mul(push)))
  })()

  material.colorNode = Fn(() => {
    const p = positionLocal
    const angle = atan(p.z, p.x)
    const h = clamp(p.y.div(height).add(0.5), 0.0, 1.0)

    // §7.2 vertical emission profile: the three bands add, they do not blend.
    const violet = uViolet.mul(smoothstep(0.0, 0.12, h).mul(smoothstep(0.22, 0.08, h)).mul(0.55))
    const green = uGreen.mul(smoothstep(0.06, 0.26, h).mul(smoothstep(0.96, 0.40, h)))
    const crimson = uCrimson.mul(smoothstep(0.46, 0.88, h).mul(uCrownGain).mul(uActivity))
    const emission = violet.add(green).add(crimson)

    // §7.3 rays: horizontal modulation only.
    const rayNoise = fbm(vec2(angle.mul(9.0).add(phase), uTime.mul(speed.mul(0.7)))).mul(0.5).add(0.5)
    const rays = smoothstep(0.30, 0.86, rayNoise)

    // Soft-ended arc: zero outside, full inside, with the edges dissolved over
    // a third of the arc so the sheet never simply stops.
    const delta = abs(atan(sin(angle.sub(arcCentre)), cos(angle.sub(arcCentre))))
    const arc = smoothstep(arcHalf, arcHalf.mul(0.62), delta)

    // A thin emitting sheet is brightest edge-on and nearly invisible face-on.
    const view = normalize(cameraPosition.sub(positionWorld))
    const facing = float(1).sub(abs(dot(view, normalize(normalLocal))))
    const grazing = pow(clamp(facing, 0.0, 1.0), 0.9).mul(0.7).add(0.3)

    // Both ends fade out: a curtain has no lip, and a hard edge is the one
    // thing that gives the geometry away.
    const ends = smoothstep(0.0, 0.07, h).mul(smoothstep(1.0, 0.86, h))
    const alpha = rays.mul(uActivity).mul(0.82 + index * 0.22).mul(grazing).mul(ends).mul(arc)
    return vec4(emission.mul(alpha), alpha)
  })()

  return { material, height }
}

// ----------------------------------------------------------------------------
// SECTION 7 · DOM REFERENCES
// ----------------------------------------------------------------------------

const $ = (id) => document.getElementById(id)
const loader = $('loader')
const loaderTitle = $('loader-title')
const loaderStatus = $('loader-status')
const loaderNote = $('loader-note')
const ui = $('ui')
const activitySlider = $('activity')
const activityLabel = $('activity-label')
const altitudeSlider = $('altitude')
const altitudeValue = $('altitude-value')
const starsSlider = $('stars')
const starsValue = $('stars-value')
const driftButton = $('drift')
const fpsReadout = $('fps')

function showUnavailable() {
  loader.classList.add('error')
  loaderTitle.textContent = 'WEBGPU UNAVAILABLE'
  loaderStatus.textContent = 'WEBGPU IS NOT AVAILABLE IN THIS BROWSER'
  loaderNote.textContent = 'Aurora requires WebGPU. Use a recent Chrome or Edge with hardware acceleration enabled, then reload.'
}

function showFailure(error) {
  console.error('[AURORA]', error)
  loader.classList.add('error')
  loaderTitle.textContent = 'INITIALIZATION FAILED'
  loaderStatus.textContent = error && error.message ? error.message : String(error)
  loaderNote.textContent = 'Make sure hardware acceleration is enabled and try the latest Chrome or Edge. Details were logged to the console.'
}

function reveal() {
  loader.classList.add('done')
  ui.classList.add('visible')
  document.body.classList.add('ready')
}

// ----------------------------------------------------------------------------
// SECTION 8 · ACTIVITY SYSTEM (§9)
// ----------------------------------------------------------------------------

const CALM = {
  activity: 0.35,
  green: new THREE.Vector3(0.16, 0.92, 0.50),
  crimson: new THREE.Vector3(0.70, 0.18, 0.40),
  crown: 0.18,
  violet: new THREE.Vector3(0.34, 0.24, 0.78),
  stars: 1.25,
  milkyWay: 0.9,
}
const STORM = {
  activity: 1.55,
  green: new THREE.Vector3(0.24, 1.00, 0.58),
  crimson: new THREE.Vector3(0.94, 0.20, 0.46),
  crown: 0.62,
  violet: new THREE.Vector3(0.52, 0.30, 1.00),
  stars: 0.75,
  milkyWay: 0.45,
}

const lerpVec = (a, b, t, out) => out.set(
  a.x + (b.x - a.x) * t,
  a.y + (b.y - a.y) * t,
  a.z + (b.z - a.z) * t,
)

function activityLabelFor(t) {
  if (t < 0.18) return 'QUIET'
  if (t < 0.45) return 'ACTIVE'
  if (t < 0.75) return 'SUBSTORM'
  return 'STORM'
}

// The star slider scales whatever the activity preset asked for, so the two
// controls compose instead of fighting.
let starSliderScale = 1

function applyActivity(t) {
  const k = Math.min(1, Math.max(0, t))
  uActivity.value = CALM.activity + (STORM.activity - CALM.activity) * k
  uCrownGain.value = CALM.crown + (STORM.crown - CALM.crown) * k
  lerpVec(CALM.green, STORM.green, k, uGreen.value)
  lerpVec(CALM.crimson, STORM.crimson, k, uCrimson.value)
  lerpVec(CALM.violet, STORM.violet, k, uViolet.value)
  uStarGain.value = (CALM.stars + (STORM.stars - CALM.stars) * k) * starSliderScale
  uMilkyWay.value = CALM.milkyWay + (STORM.milkyWay - CALM.milkyWay) * k
}

// ----------------------------------------------------------------------------
// SECTION 9 · SCENE
// ----------------------------------------------------------------------------

let renderer = null
let postProcessing = null
let controls = null
let lastFrameTime = performance.now()
let fpsFrames = 0
let fpsWindow = 0
let firstFrameShown = false

async function init() {
  if (!navigator.gpu) { showUnavailable(); return }

  const scene = new THREE.Scene()
  scene.background = new THREE.Color('#02030a')

  const camera = new THREE.PerspectiveCamera(62, innerWidth / innerHeight, 1, 9000)
  camera.position.set(0, 230, 1560)

  renderer = new THREE.WebGPURenderer({ antialias: true, powerPreference: 'high-performance' })
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2))
  renderer.setSize(innerWidth, innerHeight)
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.15
  document.body.appendChild(renderer.domElement)
  await renderer.init()

  // --- sky dome ------------------------------------------------------------
  const skyMaterial = new THREE.MeshBasicNodeMaterial()
  skyMaterial.colorNode = Fn(() => vec4(skyColor(positionWorld), 1))()
  skyMaterial.side = THREE.BackSide
  skyMaterial.depthWrite = false
  const sky = new THREE.Mesh(new THREE.SphereGeometry(4000, 64, 32), skyMaterial)
  sky.renderOrder = -1
  sky.frustumCulled = false
  scene.add(sky)

  // --- curtains ------------------------------------------------------------
  for (let index = 0; index < CURTAINS; index += 1) {
    const { material, height } = curtainMaterial(index)
    const radius = 520 + index * 60
    const geometry = new THREE.CylinderGeometry(radius, radius, height, 256, 64, true)
    const mesh = new THREE.Mesh(geometry, material)
    mesh.position.y = 430
    mesh.renderOrder = 1 + index
    mesh.frustumCulled = false
    scene.add(mesh)
  }

  // --- post processing -----------------------------------------------------
  postProcessing = new THREE.PostProcessing(renderer)
  const scenePass = pass(scene, camera)
  const sceneColor = scenePass.getTextureNode('output')
  postProcessing.outputNode = sceneColor.add(bloom(sceneColor, 0.62, 0.42, 0.78))

  // --- controls ------------------------------------------------------------
  controls = new OrbitControls(camera, renderer.domElement)
  controls.enableDamping = true
  controls.dampingFactor = 0.06
  controls.minDistance = 760
  controls.maxDistance = 3200
  controls.minPolarAngle = 0.55
  controls.maxPolarAngle = Math.PI * 0.52
  controls.target.set(0, 430, 0)
  // A quarter of Open Sea's speed, which is what keeps this inside the pacing
  // budget of 1-2% of screen width per second.
  controls.autoRotate = !REDUCED_MOTION
  controls.autoRotateSpeed = 0.06
  controls.update()

  // --- UI bindings ---------------------------------------------------------
  const onActivity = () => {
    const t = Number(activitySlider.value) / 100
    applyActivity(t)
    activityLabel.textContent = activityLabelFor(t)
  }
  const onAltitude = () => {
    const v = Number(altitudeSlider.value)
    altitudeValue.textContent = String(v).padStart(2, '0')
    uAltitude.value = 0.6 + (v / 100) * 1.0
  }
  const onStars = () => {
    const v = Number(starsSlider.value)
    starsValue.textContent = String(v).padStart(2, '0')
    starSliderScale = (0.4 + (v / 100) * 1.2) / 1.0
    onActivity()
  }
  activitySlider.addEventListener('input', onActivity)
  altitudeSlider.addEventListener('input', onAltitude)
  starsSlider.addEventListener('input', onStars)
  driftButton.addEventListener('click', () => {
    controls.autoRotate = !controls.autoRotate
    driftButton.classList.toggle('active', controls.autoRotate)
    driftButton.setAttribute('aria-pressed', controls.autoRotate ? 'true' : 'false')
  })
  if (REDUCED_MOTION) {
    driftButton.classList.remove('active')
    driftButton.setAttribute('aria-pressed', 'false')
  }
  onStars()
  onAltitude()

  addEventListener('resize', () => {
    camera.aspect = innerWidth / innerHeight
    camera.updateProjectionMatrix()
    renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2))
    renderer.setSize(innerWidth, innerHeight)
  })

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      renderer.setAnimationLoop(null)
    } else {
      lastFrameTime = performance.now()
      renderer.setAnimationLoop(animate)
    }
  })

  renderer.setAnimationLoop(animate)
}

// ----------------------------------------------------------------------------
// SECTION 10 · ANIMATION (§12)
// ----------------------------------------------------------------------------

function animate() {
  const now = performance.now()
  const delta = Math.min((now - lastFrameTime) / 1000, 0.1)
  lastFrameTime = now
  uTime.value += delta

  controls.update()
  postProcessing.render()

  fpsFrames += 1
  fpsWindow += delta
  if (fpsWindow >= 0.5) {
    fpsReadout.textContent = `${String(Math.round(fpsFrames / fpsWindow)).padStart(2, '0')} FPS`
    fpsFrames = 0
    fpsWindow = 0
  }

  if (!firstFrameShown) {
    firstFrameShown = true
    reveal()
  }
}

init().catch(showFailure)
