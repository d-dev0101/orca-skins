#!/usr/bin/env node
// Prove the baked clip is the engine, frame for frame.
//
//   node tools/compare/compare.mjs --render <dir> --out docs/comparisons
//
// `<dir>` is what `tools/ocean/render.mjs --keep-frames` left behind: the
// per-frame PNGs the engine actually drew, plus `render-manifest.json`, which
// records where the clip starts inside those frames.
//
// For a set of times it pulls the engine's own frame and the clip's frame at
// the same moment, measures PSNR between them, and writes a strip with the two
// side by side. This is the question worth asking about the "port": not
// whether a reimplementation looks similar, but whether encoding the engine's
// output changed it.
import { mkdir, readFile, readdir, rm, writeFile, stat } from 'node:fs/promises'
import { join, resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { tmpdir } from 'node:os'
import { run, requireFfmpeg } from '../../src/media.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const repoRoot = resolve(here, '../..')

function arg(name, fallback) {
  const index = process.argv.indexOf(`--${name}`)
  return index > -1 ? process.argv[index + 1] : fallback
}

async function psnr(ffmpeg, a, b) {
  const { stderr } = await run(ffmpeg, ['-hide_banner', '-i', a, '-i', b, '-lavfi', 'psnr', '-f', 'null', '-'])
  const match = /average:([0-9.]+|inf)/i.exec(stderr)
  if (!match) return null
  return match[1] === 'inf' ? Infinity : Number(match[1])
}

async function main() {
  const ffmpeg = await requireFfmpeg()
  const renderDir = resolve(arg('render', '/tmp/orca-probe/oceanA'))
  const outDir = resolve(arg('out', join(repoRoot, 'docs/comparisons')))
  const manifest = JSON.parse(await readFile(join(renderDir, 'render-manifest.json'), 'utf8'))
  const clip = join(renderDir, 'open-sea.mp4')
  const framesDir = manifest.frames ?? join(renderDir, 'frames')
  const frames = (await readdir(framesDir)).filter(name => name.endsWith('.png')).sort()
  if (!frames.length) throw new Error(`no reference frames in ${framesDir}`)

  await mkdir(outDir, { recursive: true })
  const work = join(tmpdir(), `orca-skins-compare-${Date.now()}`)
  await mkdir(work, { recursive: true })

  const fps = manifest.request.fps
  // Clip frame n is engine frame round((startInMaster + fadeSeconds) * fps) + n.
  let offset = Math.round((manifest.clip.startInMaster + manifest.clip.fadeSeconds) * fps)
  const times = [0, 10, 20, Math.min(30, Math.floor(manifest.clip.seconds) - 1)]

  const rows = []
  try {
    // The manifest says where the clip should start inside the engine's frames.
    // Verify it rather than trust it: decode the clip's first frame and find
    // the reference frame it actually matches, searching around the estimate.
    const firstClipFrame = join(work, 'clip-0.png')
    await run(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', '-i', clip, '-frames:v', '1', '-update', '1', firstClipFrame])
    let best = { offset, db: -Infinity }
    for (let candidate = Math.max(0, offset - 180); candidate <= offset + 180; candidate += 1) {
      if (!frames[candidate]) continue
      const db = await psnr(ffmpeg, join(framesDir, frames[candidate]), firstClipFrame)
      if ((db ?? -Infinity) > best.db) best = { offset: candidate, db: db ?? -Infinity }
    }
    process.stdout.write(`  offset: manifest said ${offset}, best match is ${best.offset} at ${best.db === Infinity ? 'inf' : best.db.toFixed(2)} dB\n`)
    offset = best.offset

    for (const seconds of times) {
      const clipFrame = Math.round(seconds * fps)
      const reference = frames[offset + clipFrame]
      if (!reference) continue
      const referencePath = join(framesDir, reference)

      const decoded = join(work, `clip-${seconds}.png`)
      const { code } = await run(ffmpeg, [
        '-hide_banner', '-loglevel', 'error', '-y',
        '-i', clip, '-vf', `select='eq(n\\,${clipFrame})'`, '-vsync', '0', '-frames:v', '1', '-update', '1', decoded,
      ])
      if (code !== 0) continue

      const db = await psnr(ffmpeg, referencePath, decoded)
      const strip = join(outDir, `open-sea-t${String(seconds).padStart(2, '0')}.png`)
      // Engine on the left, clip on the right, labelled, with the number.
      await run(ffmpeg, [
        '-hide_banner', '-loglevel', 'error', '-y',
        '-i', referencePath, '-i', decoded,
        '-filter_complex',
        `[0:v]scale=760:-2,drawtext=text='ENGINE  t=${seconds}s':x=14:y=12:fontcolor=white:fontsize=20:box=1:boxcolor=black@0.55:boxborderw=7[a];` +
        `[1:v]scale=760:-2,drawtext=text='CLIP  t=${seconds}s  PSNR ${db === Infinity ? 'inf' : db?.toFixed(2)} dB':x=14:y=12:fontcolor=white:fontsize=20:box=1:boxcolor=black@0.55:boxborderw=7[b];` +
        '[a][b]hstack=inputs=2[v]',
        '-map', '[v]', '-frames:v', '1', '-update', '1', strip,
      ])
      rows.push({ seconds, clipFrame, referenceFrame: reference, psnrDb: db, strip })
      process.stdout.write(`  t=${String(seconds).padStart(2)}s  engine ${reference}  vs clip frame ${clipFrame}  PSNR ${db === Infinity ? 'inf' : db?.toFixed(2)} dB\n    ${strip}\n`)
    }

    if (rows.length) {
      const sheet = join(outDir, 'open-sea-engine-vs-clip.png')
      await run(ffmpeg, [
        '-hide_banner', '-loglevel', 'error', '-y',
        ...rows.flatMap(row => ['-i', row.strip]),
        '-filter_complex', `${rows.map((_, index) => `[${index}:v]`).join('')}vstack=inputs=${rows.length}[v]`,
        '-map', '[v]', '-frames:v', '1', '-update', '1', sheet,
      ])
      process.stdout.write(`\n  ${sheet}\n`)
      await writeFile(join(outDir, 'open-sea-engine-vs-clip.json'), `${JSON.stringify({ manifest, offset, rows }, null, 2)}\n`, 'utf8')
    }
  } finally {
    await rm(work, { recursive: true, force: true })
  }

  const weakest = rows.reduce((worst, row) => (row.psnrDb ?? 0) < (worst?.psnrDb ?? Infinity) ? row : worst, null)
  process.stdout.write(`\nworst pair: t=${weakest?.seconds}s at ${weakest?.psnrDb?.toFixed(2)} dB\n`)
}

main().catch(error => {
  process.stderr.write(`✗ ${error?.message ?? error}\n`)
  process.exitCode = 1
})
