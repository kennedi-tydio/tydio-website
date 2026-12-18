#!/usr/bin/env node
// Deploys one feature to production without rolling back anything else that's live.
//
// Several Claude sessions work in this folder at once and each deploys its own work. A
// deploy of the whole folder (or of an older copy) silently undoes whatever another
// session deployed in between. This script never does that: it starts from the source of
// the deployment that is live right now, applies only this feature's changes as a patch,
// checks it, and deploys that. If the live site changes while it runs, it starts over from
// the new live source.
//
// What to deploy (pick one or more):
//   --files <path...>    this folder's changes to these files, as a diff against git HEAD
//                        (new, untracked files are added whole)
//   --commits <sha...>   the changes made by these commits, in order
//   --patch <file>       a unified diff (paths relative to the repo root)
//
// Options:
//   --dry-run            build and check the copy, but don't deploy
//   --skip-tests         skip vitest (typecheck still runs)
//   --keep               keep the scratch copy afterwards (its path is printed)
//
//   npm run deploy:feature -- --files lib/foo.ts app/bar/page.tsx
//
// A change that conflicts with what's live (another session changed the same lines) stops
// the deploy: nothing is overwritten. Resolve it by hand, then run again.

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'
import { execFileSync, spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const TEAM = 'team_uo0SZK5nBdwYWILtoCbptRm2'
const PROJECT = 'prj_88Lg3A4xsQHPjLV0nnEORYiW3qXr'
const DOMAIN = 'www.tydioapp.com'
const LOCK = path.join(REPO, '.deploy.lock')
const HISTORY = path.join(REPO, '.deploys', 'history.jsonl')
const LOCK_STALE_MS = 30 * 60 * 1000
const MAX_ATTEMPTS = 3

// ── arguments ───────────────────────────────────────────────────────────────
const args = process.argv.slice(2)
const opts = { files: [], commits: [], patches: [], dryRun: false, skipTests: false, keep: false }
for (let i = 0, mode = null; i < args.length; i++) {
  const a = args[i]
  if (a === '--files') mode = 'files'
  else if (a === '--commits') mode = 'commits'
  else if (a === '--patch') mode = 'patches'
  else if (a === '--dry-run') opts.dryRun = true
  else if (a === '--skip-tests') opts.skipTests = true
  else if (a === '--keep') opts.keep = true
  else if (a.startsWith('--')) fail(`Unknown option ${a}`)
  else if (!mode) fail(`"${a}": say what it is with --files, --commits or --patch`)
  else opts[mode].push(a)
}
if (!opts.files.length && !opts.commits.length && !opts.patches.length) {
  fail('Nothing to deploy. Use --files <paths>, --commits <shas> or --patch <file>. See the top of scripts/deploy-feature.mjs.')
}

function fail(msg) {
  console.error(`\n✖ ${msg}\n`)
  process.exit(1)
}
const log = (msg) => console.log(`• ${msg}`)

// ── vercel api ──────────────────────────────────────────────────────────────
function vercelToken() {
  const appdata = process.env.APPDATA ?? path.join(os.homedir(), '.local', 'share')
  for (const p of [path.join(appdata, 'com.vercel.cli', 'Data', 'auth.json'), path.join(os.homedir(), '.local', 'share', 'com.vercel.cli', 'auth.json')]) {
    if (fs.existsSync(p)) return JSON.parse(fs.readFileSync(p, 'utf8')).token
  }
  fail('No Vercel login found. Run `npx vercel login` first.')
}
const TOKEN = vercelToken()
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function api(url) {
  for (let i = 0; i < 10; i++) {
    const r = await fetch(url, { headers: { Authorization: `Bearer ${TOKEN}` } })
    if (r.status === 429 || r.status >= 500) {
      await sleep(1500 * (i + 1))
      continue
    }
    if (!r.ok) throw new Error(`Vercel API ${r.status} for ${url}: ${(await r.text()).slice(0, 300)}`)
    return r.json()
  }
  throw new Error(`Vercel API kept refusing ${url}`)
}

async function liveDeployment() {
  const d = await api(`https://api.vercel.com/v13/deployments/${DOMAIN}?teamId=${TEAM}`)
  return { id: d.id, url: d.url, createdAt: d.createdAt }
}

// ── live source ─────────────────────────────────────────────────────────────
const sha1 = (b) => crypto.createHash('sha1').update(b).digest('hex')
const toLF = (b) => Buffer.from(b.toString('utf8').replace(/\r\n/g, '\n'))
const toCRLF = (b) => Buffer.from(toLF(b).toString('utf8').replace(/\n/g, '\r\n'))

function flatten(nodes, prefix, acc) {
  for (const n of nodes) {
    const p = prefix ? `${prefix}/${n.name}` : n.name
    if (n.type === 'directory') flatten(n.children ?? [], p, acc)
    else if (n.type === 'file') acc.push({ path: p, uid: n.uid })
  }
  return acc
}

function countFiles(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).reduce((n, e) => {
    if (e.name === 'node_modules') return n
    return n + (e.isDirectory() ? countFiles(path.join(dir, e.name)) : 1)
  }, 0)
}

// Rebuilds the live deployment's source in `out`. Files whose content matches this folder
// (raw, LF or CRLF) are copied from here; the rest are downloaded.
async function pullLive(deploymentId, out) {
  const tree = await api(`https://api.vercel.com/v6/deployments/${deploymentId}/files?teamId=${TEAM}`)
  const src = tree.find((n) => n.name === 'src')
  if (!src) throw new Error('The live deployment has no source tree (was it deployed from git?).')
  const files = flatten(src.children ?? [], '', [])
  let downloaded = 0
  for (const f of files) {
    const dest = path.join(out, f.path)
    fs.mkdirSync(path.dirname(dest), { recursive: true })
    const local = path.join(REPO, f.path)
    if (fs.existsSync(local) && fs.statSync(local).isFile()) {
      const raw = fs.readFileSync(local)
      const hit = [raw, toLF(raw), toCRLF(raw)].find((b) => sha1(b) === f.uid)
      if (hit) {
        fs.writeFileSync(dest, hit)
        continue
      }
    }
    const j = await api(`https://api.vercel.com/v8/deployments/${deploymentId}/files/${f.uid}?teamId=${TEAM}`)
    fs.writeFileSync(dest, Buffer.from(j.data, 'base64'))
    downloaded++
    await sleep(250)
  }
  const onDisk = countFiles(out)
  if (onDisk !== files.length) throw new Error(`Live source incomplete: ${onDisk} of ${files.length} files.`)
  return { count: files.length, downloaded }
}

// ── the feature's patch ─────────────────────────────────────────────────────
function git(gitArgs, input) {
  return execFileSync('git', gitArgs, { cwd: REPO, input, maxBuffer: 256 * 1024 * 1024 }).toString('utf8')
}

function buildPatch() {
  const parts = []
  for (const sha of opts.commits) parts.push(git(['diff', '--binary', `${sha}^`, sha]))
  for (const p of opts.patches) parts.push(fs.readFileSync(path.resolve(p), 'utf8'))
  if (opts.files.length) {
    const rel = opts.files.map((f) => path.relative(REPO, path.resolve(f)).split(path.sep).join('/'))
    for (const f of rel) if (!fs.existsSync(path.join(REPO, f)) && !git(['ls-files', '--', f]).trim()) fail(`No such file: ${f}`)
    const tracked = git(['ls-files', '--', ...rel]).split('\n').filter(Boolean)
    if (tracked.length) parts.push(git(['diff', '--binary', 'HEAD', '--', ...tracked]))
    // New files git doesn't know yet: added whole.
    for (const f of rel.filter((f) => !tracked.includes(f))) {
      const r = spawnSync('git', ['diff', '--binary', '--no-index', '--', '/dev/null', f], { cwd: REPO, maxBuffer: 256 * 1024 * 1024 })
      parts.push(r.stdout.toString('utf8'))
    }
  }
  // No blank line between parts: git would read it as part of the previous file's diff.
  const patch = parts
    .filter((p) => p.trim())
    .map((p) => (p.endsWith('\n') ? p : `${p}\n`))
    .join('')
    .replace(/\r\n/g, '\n')
  if (!patch.trim()) fail('The given files/commits have no changes to deploy.')
  return patch
}

function patchedFiles(patch) {
  const files = new Set()
  for (const m of patch.matchAll(/^diff --git a\/(.+?) b\/(.+)$/gm)) files.add(m[2])
  return [...files]
}

// Applies the patch to the live copy. Returns 'applied', 'already-live' or throws.
function applyPatch(dir, patch, patchFile) {
  fs.writeFileSync(patchFile, patch)
  // Line endings: compare and patch in LF so CRLF live files don't look different.
  for (const f of patchedFiles(patch)) {
    const p = path.join(dir, f)
    if (fs.existsSync(p) && fs.statSync(p).isFile()) fs.writeFileSync(p, toLF(fs.readFileSync(p)))
  }
  const run = (extra) =>
    spawnSync('git', ['apply', '--whitespace=nowarn', '--ignore-whitespace', ...extra, patchFile], { cwd: dir })
  if (run(['--check']).status === 0) {
    const r = run([])
    if (r.status !== 0) throw new Error(r.stderr.toString())
    return 'applied'
  }
  if (run(['--reverse', '--check']).status === 0) return 'already-live'
  const why = run(['--check']).stderr.toString().trim()
  throw new Error(
    `This feature's changes don't apply cleanly to what's live. Another session probably changed the same lines and deployed them. Nothing was deployed.\n\n${why}\n\n` +
      'Look at the live version of those files, reconcile, and run again.'
  )
}

// ── checks ──────────────────────────────────────────────────────────────────
function linkNodeModules(dir) {
  const link = path.join(dir, 'node_modules')
  if (!fs.existsSync(link)) fs.symlinkSync(path.join(REPO, 'node_modules'), link, 'junction')
}

function unlinkNodeModules(dir) {
  const link = path.join(dir, 'node_modules')
  try {
    if (fs.lstatSync(link).isSymbolicLink() || process.platform === 'win32') fs.rmdirSync(link) // removes the link only
  } catch {
    try {
      fs.unlinkSync(link)
    } catch {}
  }
  return !fs.existsSync(link)
}

function check(dir) {
  log('Typechecking the deploy copy…')
  const tsc = spawnSync(process.execPath, [path.join(REPO, 'node_modules', 'typescript', 'bin', 'tsc'), '--noEmit', '-p', dir], {
    cwd: dir,
    stdio: 'inherit',
  })
  if (tsc.status !== 0) throw new Error('Typecheck failed in the deploy copy. Nothing was deployed.')
  if (opts.skipTests) return
  log('Running unit tests in the deploy copy…')
  const vitest = spawnSync(process.execPath, [path.join(REPO, 'node_modules', 'vitest', 'vitest.mjs'), 'run'], {
    cwd: dir,
    stdio: 'inherit',
  })
  if (vitest.status !== 0) throw new Error('Unit tests failed in the deploy copy. Nothing was deployed.')
}

// ── lock (one deploy at a time across sessions) ─────────────────────────────
function takeLock() {
  try {
    const fd = fs.openSync(LOCK, 'wx')
    fs.writeSync(fd, JSON.stringify({ pid: process.pid, at: new Date().toISOString(), what: args.join(' ') }))
    fs.closeSync(fd)
  } catch {
    const held = JSON.parse(fs.readFileSync(LOCK, 'utf8') || '{}')
    if (Date.now() - Date.parse(held.at ?? 0) > LOCK_STALE_MS) {
      fs.rmSync(LOCK, { force: true })
      return takeLock()
    }
    fail(`Another deploy is running (started ${held.at}: ${held.what}). Wait for it to finish, then run again.`)
  }
}
const releaseLock = () => fs.rmSync(LOCK, { force: true })

// ── main ────────────────────────────────────────────────────────────────────
async function main() {
  const patch = buildPatch()
  const files = patchedFiles(patch)
  console.log(`\nDeploying ${files.length} file(s):\n${files.map((f) => `  ${f}`).join('\n')}\n`)

  takeLock()
  let dir = null
  try {
    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
      const base = await liveDeployment()
      log(`Live now: ${base.id} (${new Date(base.createdAt).toISOString()})`)
      dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tydio-deploy-'))
      const pulled = await pullLive(base.id, dir)
      log(`Rebuilt live source: ${pulled.count} files (${pulled.downloaded} differ from this folder)`)

      const result = applyPatch(dir, patch, path.join(os.tmpdir(), `tydio-deploy-${process.pid}.patch`))
      if (result === 'already-live') {
        log('These changes are already live. Nothing to deploy.')
        return
      }
      log('Applied the feature on top of the live source')

      linkNodeModules(dir)
      check(dir)

      if (opts.dryRun) {
        log(`Dry run: checks passed, not deploying. Copy at ${dir}`)
        opts.keep = true
        return
      }

      // Someone deployed while we were checking: start again from the new live source.
      const now = await liveDeployment()
      if (now.id !== base.id) {
        log(`The live site changed during this run (${base.id} → ${now.id}). Starting over from it.`)
        unlinkNodeModules(dir) && fs.rmSync(dir, { recursive: true, force: true })
        continue
      }

      unlinkNodeModules(dir)
      fs.mkdirSync(path.join(dir, '.vercel'), { recursive: true })
      fs.writeFileSync(path.join(dir, '.vercel', 'project.json'), JSON.stringify({ projectId: PROJECT, orgId: TEAM }))
      log('Deploying to production…')
      const dep = spawnSync('npx', ['vercel', 'deploy', '--prod', '--yes'], { cwd: dir, shell: true, encoding: 'utf8' })
      process.stdout.write(dep.stdout ?? '')
      if (dep.status !== 0) throw new Error(`vercel deploy failed:\n${dep.stderr}`)

      const after = await liveDeployment()
      const entry = { at: new Date().toISOString(), base: base.id, deployed: after.id, url: after.url, inputs: args, files }
      fs.mkdirSync(path.dirname(HISTORY), { recursive: true })
      fs.appendFileSync(HISTORY, JSON.stringify(entry) + '\n')
      if (after.id === base.id) throw new Error('The deploy finished but the live site did not change. Check `npx vercel ls`.')
      console.log(`\n✔ Live: https://${DOMAIN} → ${after.id}\n  Built on ${base.id} plus only these changes.\n`)
      return
    }
    throw new Error(`The live site kept changing; gave up after ${MAX_ATTEMPTS} tries. Run again in a few minutes.`)
  } finally {
    releaseLock()
    if (dir && !opts.keep) {
      if (unlinkNodeModules(dir)) fs.rmSync(dir, { recursive: true, force: true })
      else console.warn(`(left ${dir} in place: couldn't unlink its node_modules safely)`)
    }
  }
}

main().catch((err) => fail(err.message ?? String(err)))
