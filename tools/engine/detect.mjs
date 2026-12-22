#!/usr/bin/env node
// What on this machine can render a WebGPU page.
//
//   node tools/engine/detect.mjs [--no-probe] [--json]
//
// Each engine is actually asked for a WebGPU adapter; nothing here is inferred
// from a version number or a file existing.
import { detectEngines, chooseEngine } from '../../src/engine.mjs'

const json = process.argv.includes('--json')
const probe = !process.argv.includes('--no-probe')

const engines = await detectEngines({ probe })
const { chosen } = await chooseEngine({ engines })

if (json) {
  process.stdout.write(`${JSON.stringify({ chosen: chosen?.id ?? null, engines }, null, 2)}\n`)
} else {
  process.stdout.write('渲染引擎探测 / render engines\n\n')
  for (const engine of engines) {
    const mark = engine.webgpu === true ? '✓' : engine.webgpu === false ? '×' : '·'
    process.stdout.write(`  ${mark} ${engine.name}\n`)
    if (engine.version) process.stdout.write(`      ${engine.version}\n`)
    if (engine.path) process.stdout.write(`      ${engine.path}\n`)
    if (engine.detail) process.stdout.write(`      WebGPU: ${engine.detail}\n`)
    if (engine.reason) process.stdout.write(`      ${engine.reason}\n`)
    if (engine.installSizeMb) process.stdout.write(`      需要下载 / download: ~${engine.installSizeMb} MB\n`)
  }
  process.stdout.write('\n')
  process.stdout.write(chosen
    ? `将使用 / will use: ${chosen.name}\n`
    : '没有可用的渲染引擎 / no engine on this machine can render WebGPU\n')
}
