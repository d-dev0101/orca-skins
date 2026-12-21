// HTTP for the online sources.
//
// Node's bundled CA store does not see a TLS-inspecting proxy's root
// certificate, which is common on managed machines, so a plain `fetch` can
// fail with UNABLE_TO_GET_ISSUER_CERT_LOCALLY where every other tool on the
// box works. We try `fetch` first and fall back to `curl`, which uses the
// platform trust store (Keychain on macOS, Schannel on Windows, the system
// bundle on Linux). `curl` ships with macOS, Windows 10 1803+ and essentially
// every Linux.
import { spawn } from 'node:child_process'

const USER_AGENT = 'orca-skins (+https://github.com/d-dev0101/orca-skins)'

function isTrustProblem(error) {
  const code = error?.cause?.code ?? error?.code ?? ''
  return /CERT|SELF_SIGNED|UNABLE_TO_GET_ISSUER|UNABLE_TO_VERIFY/i.test(String(code))
}

function curl(args, { timeoutMs }) {
  return new Promise((resolve, reject) => {
    const child = spawn('curl', args, { stdio: ['ignore', 'pipe', 'pipe'] })
    const chunks = []
    let stderr = ''
    const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error('timed out')) }, timeoutMs)
    child.stdout.on('data', chunk => chunks.push(chunk))
    child.stderr.on('data', chunk => { stderr += chunk })
    child.on('error', error => { clearTimeout(timer); reject(error) })
    child.on('close', code => {
      clearTimeout(timer)
      if (code === 0) resolve(Buffer.concat(chunks))
      else reject(new Error(stderr.trim() || `curl exited ${code}`))
    })
  })
}

/** Fetch a URL into a Buffer. Throws with the HTTP status on a failure. */
export async function httpGet(url, { timeoutMs = 60_000 } = {}) {
  try {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)
    try {
      const response = await fetch(url, { signal: controller.signal, headers: { 'user-agent': USER_AGENT } })
      if (!response.ok) throw new Error(`${response.status} ${response.statusText}`)
      return Buffer.from(await response.arrayBuffer())
    } finally {
      clearTimeout(timer)
    }
  } catch (error) {
    if (!isTrustProblem(error)) throw error
    return curl([
      '--silent', '--show-error', '--location', '--fail',
      '--max-time', String(Math.ceil(timeoutMs / 1000)),
      '--user-agent', USER_AGENT, url,
    ], { timeoutMs: timeoutMs + 5000 })
  }
}

/** Content length of a URL, or null when the server will not say. */
export async function httpSize(url, { timeoutMs = 30_000 } = {}) {
  try {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)
    try {
      const response = await fetch(url, { method: 'HEAD', signal: controller.signal, headers: { 'user-agent': USER_AGENT } })
      const length = response.headers.get('content-length')
      return length ? Number(length) : null
    } finally {
      clearTimeout(timer)
    }
  } catch (error) {
    if (!isTrustProblem(error)) return null
    try {
      const head = await curl([
        '--silent', '--show-error', '--location', '--head',
        '--max-time', String(Math.ceil(timeoutMs / 1000)),
        '--user-agent', USER_AGENT, url,
      ], { timeoutMs: timeoutMs + 5000 })
      const match = /content-length:\s*(\d+)/i.exec(head.toString('utf8'))
      return match ? Number(match[1]) : null
    } catch {
      return null
    }
  }
}
