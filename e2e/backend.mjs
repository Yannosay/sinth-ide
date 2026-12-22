import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { chromium } from 'playwright-core'

const HIDDEN = new Set(['.git', 'node_modules'])

function listDirectory(dir) {
  return fs.readdirSync(dir, { withFileTypes: true })
    .filter(e => !HIDDEN.has(e.name))
    .map(e => {
      const full = path.join(dir, e.name)
      const isDirectory = e.isDirectory()
      return { name: e.name, path: full, isDirectory, size: 0, modifiedMs: 0, hasChildren: isDirectory && fs.readdirSync(full).length > 0, children: isDirectory ? [] : null }
    })
    .sort((a, b) => Number(b.isDirectory) - Number(a.isDirectory) || a.name.localeCompare(b.name))
}

function listFiles(root, dir = root) {
  return listDirectory(dir).flatMap(n => n.isDirectory ? listFiles(root, n.path) : [path.relative(root, n.path).replaceAll('\\', '/')])
}

function search(root, query) {
  return listFiles(root).flatMap(rel => fs.readFileSync(path.join(root, rel), 'utf8').split('\n').flatMap((text, i) => {
    const at = text.toLowerCase().indexOf(query.toLowerCase())
    return at < 0 ? [] : [{ path: path.join(root, rel), line: i + 1, column: at + 1, preview: text.trim() }]
  }))
}

export function createProject(files) {
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'sinth-ide-e2e-')))
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true })
    fs.writeFileSync(path.join(root, name), text)
  }
  return root
}

/** Opens the real frontend with the Tauri commands served from the local file system. */
export async function openIde(url, { recentFolders = [], launchPaths = [], settings = {}, backend = {} } = {}) {
  const executablePath = process.env.CHROME_PATH
  const browser = await chromium.launch(executablePath ? { executablePath } : { channel: 'chrome' })
  const page = await browser.newPage({ viewport: { width: 1360, height: 860 } })
  const errors = []
  const calls = []
  const queue = [...launchPaths]
  let terminals = 0
  page.on('pageerror', e => { if (e.message !== 'Canceled') errors.push(e.message) })
  page.on('console', m => { if (m.type() === 'error' && !/404|Failed to load resource/.test(m.text())) errors.push(m.text()) })

  const commands = {
    read_directory_tree: a => ({ path: a.path, tree: listDirectory(a.path).map(n => n.isDirectory ? { ...n, children: listDirectory(n.path) } : n) }),
    read_directory: a => listDirectory(a.path),
    read_text_file: a => fs.readFileSync(a.path, 'utf8'),
    write_text_file: a => fs.writeFileSync(a.path, a.content),
    create_file: a => fs.writeFileSync(a.path, a.content ?? '', { flag: 'wx' }),
    create_directory: a => fs.mkdirSync(a.path),
    rename_path: a => fs.renameSync(a.from, a.to),
    delete_path: a => fs.rmSync(a.path, { recursive: true }),
    list_files: a => listFiles(a.path),
    search_in_folder: a => search(a.path, a.query),
    resolve_sinth: () => ({ source: 'managed', entry: 'sinth.js', version: '5.7.0', node: 'node' }),
    sinth_check: () => JSON.stringify({ version: 1, errors: [], warnings: [] }),
    check_node_runtime: () => ({ available: true, version: 'v22.0.0', path: 'node', canInstall: true }),
    create_project: a => {
      if (fs.existsSync(a.dir)) throw new Error('This folder already has files in it.')
      fs.mkdirSync(path.join(a.dir, 'pages'), { recursive: true })
      fs.writeFileSync(path.join(a.dir, 'sinth.config.json'), '{}')
      if (a.template !== 'blank') fs.writeFileSync(path.join(a.dir, 'pages', 'index.sinth'), 'Main { "new project" }\n')
    },
    list_available_compilers: () => [{ version: '5.7.0', tarballUrl: '', shasum: '', publishedAt: '', description: '', deprecated: false }],
    list_installed_compilers: () => ({ installed: [{ version: '5.7.0', path: '', installedAt: '', sizeBytes: 1, active: true }], active: '5.7.0' }),
    spawn_terminal: () => ++terminals,
    take_launch_paths: () => queue.splice(0),
    describe_path: a => {
      if (fs.statSync(a.path).isDirectory()) return { isDirectory: true, folder: a.path }
      let folder = path.dirname(a.path)
      while (!fs.existsSync(path.join(folder, 'sinth.config.json')) && path.dirname(folder) !== folder) folder = path.dirname(folder)
      return { isDirectory: false, folder }
    },
    'plugin:app|version': () => '0.0.0',
    ...backend,
  }

  await page.exposeFunction('__backend', (command, args) => {
    calls.push(command)
    try { return { ok: commands[command]?.(args) ?? null } } catch (e) { return { error: String(e.message ?? e) } }
  })
  await page.addInitScript(stored => {
    let nextId = 0
    const listeners = {}
    const metadata = { currentWindow: { label: 'main' }, currentWebview: { label: 'main', windowLabel: 'main' } }
    window.__TAURI_INTERNALS__ = {
      metadata,
      transformCallback(callback) { const id = ++nextId; window['_' + id] = callback; return id },
      unregisterCallback() {},
      async invoke(command, args) {
        if (command === 'plugin:event|listen') { (listeners[args.event] ??= []).push(args.handler); return args.handler }
        const reply = await window.__backend(command, JSON.parse(JSON.stringify(args ?? {})))
        if (reply.error) throw reply.error
        return reply.ok
      },
    }
    window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener() {} }
    window.__emit = (event, payload) => { for (const id of listeners[event] ?? []) window['_' + id]({ event, id, payload }) }
    if (!localStorage.getItem('sinth-ide:settings:v1')) {
      localStorage.setItem('sinth-ide:settings:v1', JSON.stringify(stored))
    }
  }, { recentFolders, autoCheckUpdates: false, ...settings })
  await page.goto(url)

  const ide = {
    page, errors, calls,
    row: name => page.locator('.tree__row', { has: page.locator('.tree__label', { hasText: new RegExp(`^${name.replace('.', '\\.')}$`) }) }),
    activeTab: () => page.locator('.tab--active .tab__label').innerText(),
    text: async () => (await page.locator('.view-lines').first().innerText()).replaceAll('\u00a0', ' '),
    launch: async paths => { queue.push(...paths); await page.evaluate(() => window.__emit('open-paths', null)) },
    emit: (event, payload) => page.evaluate(([e, p]) => window.__emit(e, p), [event, payload]),
    close: () => browser.close(),
  }
  return ide
}
