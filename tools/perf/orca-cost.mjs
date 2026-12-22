#!/usr/bin/env node
// What the wallpaper costs inside Orca itself.
//
//   node tools/perf/orca-cost.mjs --seconds 120 --label full
//
// Samples Orca's whole process tree — main, GPU helper, renderers — with `ps`,
// and reports the median of the steady part. This is the number that matters;
// the ffmpeg decode ratio in tools/perf/decode.mjs only compares profiles.
import { writeFile, mkdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { run } from '../../src/media.mjs'
import { paths } from '../../src/paths.mjs'

function arg(name, fallback) {
  const index = process.argv.indexOf(`--${name}`)
  return index > -1 ? process.argv[index + 1] : fallback
}

/**
 * Orca's processes, grouped by Chromium's own `--type=` role.
 *
 * This matters more than the total. The renderer carries whatever the window
 * happens to be drawing — in this measurement, an agent session streaming its
 * own output — while the wallpaper's video decode and compositing land in the
 * GPU process. Reporting only a total would bury the thing being measured.
 */
async function orcaPids() {
  const { stdout } = await run('bash', ['-lc',
    "ps -Ao pid=,args= | grep '/Applications/Orca.app/' | grep -v grep"])
  const roles = new Map()
  for (const line of stdout.split('\n')) {
    const pid = Number(line.trim().split(/\s+/)[0])
    if (!pid) continue
    const type = /--type=([a-z-]+)/.exec(line)?.[1]
    const role = type ?? (line.includes('/MacOS/Orca') ? 'main' : 'other')
    if (!roles.has(role)) roles.set(role, [])
    roles.get(role).push(pid)
  }
  return roles
}

/**
 * Cumulative CPU seconds and resident memory for a set of pids.
 *
 * `ps -o %cpu` is NOT instantaneous on macOS — it is an average over the
 * process's lifetime, so a long-lived Orca reports whatever it has been doing
 * since launch and barely moves when the load changes. The first version of
 * this tool used it and produced nonsense: a wallpaper playing measured
 * *lower* than no wallpaper, and two profiles came out at 0%. Differencing
 * cumulative CPU time over a known wall interval is the measurement that
 * actually answers the question.
 */
async function cpuTime(pids) {
  const { stdout } = await run('ps', ['-o', 'pid=,time=,rss=', '-p', pids.join(',')])
  let seconds = 0
  let rss = 0
  for (const line of stdout.split('\n')) {
    const parts = line.trim().split(/\s+/)
    if (parts.length < 3) continue
    // TIME is [[dd-]hh:]mm:ss
    const bits = parts[1].split(/[-:]/).map(Number)
    while (bits.length < 3) bits.unshift(0)
    const [a, b, c] = bits.slice(-3)
    seconds += a * 3600 + b * 60 + c
    rss += Number(parts[2]) || 0
  }
  return { seconds, rssMb: rss / 1024 }
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.floor(sorted.length / 2)] ?? 0
}

async function main() {
  const seconds = Number(arg('seconds', 120))
  const label = arg('label', 'unlabelled')
  const roles = await orcaPids()
  const all = [...roles.values()].flat()
  if (!all.length) throw new Error('Orca does not appear to be running')
  process.stdout.write(`${label}: ${all.length} Orca processes (${[...roles.keys()].join(', ')}), sampling ${seconds}s\n`)

  const windowSeconds = 10
  const series = new Map([...roles.keys()].map(role => [role, []]))
  series.set('total', [])
  let marks = new Map()
  for (const [role, pids] of roles) marks.set(role, await cpuTime(pids))
  marks.set('total', await cpuTime(all))

  const windows = Math.max(1, Math.round(seconds / windowSeconds))
  for (let w = 0; w < windows; w += 1) {
    const started = Date.now()
    await new Promise(resolve => setTimeout(resolve, windowSeconds * 1000))
    const elapsed = (Date.now() - started) / 1000
    for (const [role, pids] of [...roles, ['total', all]]) {
      const now = await cpuTime(pids)
      const before = marks.get(role)
      marks.set(role, now)
      // Percent of one core: CPU seconds burned per second of wall clock.
      series.get(role).push({
        cpuPercent: Number((((now.seconds - before.seconds) / elapsed) * 100).toFixed(1)),
        rssMb: Number(now.rssMb.toFixed(0)),
      })
    }
    const total = series.get('total').at(-1)
    const gpu = series.get('gpu-process')?.at(-1)
    process.stdout.write(`  ${(w + 1) * windowSeconds}s total=${total.cpuPercent}%${gpu ? ` gpu=${gpu.cpuPercent}%` : ''}\n`)
  }
  // The first third covers theme application and first decode; it is not idle.
  const summarise = (values) => {
    const steady = values.slice(Math.floor(values.length / 3))
    return {
      cpuPercentMedian: median(steady.map(s => s.cpuPercent)),
      cpuPercentPeak: Math.max(...values.map(s => s.cpuPercent)),
      rssMbMedian: median(steady.map(s => s.rssMb)),
    }
  }
  const result = {
    label,
    processes: all.length,
    sampleSeconds: seconds,
    byRole: Object.fromEntries([...series].map(([role, values]) => [role, summarise(values)])),
    measuredAt: new Date().toISOString(),
  }
  const t = result.byRole.total
  const g = result.byRole['gpu-process']
  process.stdout.write(`  → total cpu ${t.cpuPercentMedian}% (peak ${t.cpuPercentPeak}%) · rss ${t.rssMbMedian} MB` +
    `${g ? ` · gpu ${g.cpuPercentMedian}% / ${g.rssMbMedian} MB` : ''}\n`)

  const dir = join(paths.home, 'perf')
  await mkdir(dir, { recursive: true })
  const file = join(dir, 'orca-cost.json')
  let history = []
  try { history = JSON.parse(await readFile(file, 'utf8')) } catch { /* first run */ }
  await writeFile(file, `${JSON.stringify([...history.filter(r => r.label !== label), result], null, 2)}\n`, 'utf8')
  process.stdout.write(`  report: ${file}\n`)
}

main().catch(error => { process.stderr.write(`✗ ${error?.message ?? error}\n`); process.exitCode = 1 })
