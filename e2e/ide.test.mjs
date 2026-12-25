import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { after, before, test } from 'node:test'
import { preview } from 'vite'
import { createProject, openIde } from './backend.mjs'

const FILES = {
  'sinth.config.json': '{}',
  'package.json': '{ "name": "demo" }',
  'pages/index.sinth': 'title = "Home"\nMain { "home page" }\n',
  'pages/about.sinth': 'title = "About"\nMain { "about page" }\n',
  'components/Card.sinth': 'component Card() {\n  Div { "card" }\n  style{\n    .a { color: "red" }\n  }\n  script{\n    let a = 1\n  }\n}\n',
}

let server
let url
const open = []

before(async () => {
  server = await preview({ preview: { port: 4179, strictPort: true }, logLevel: 'error' })
  url = 'http://localhost:4179/'
})
after(async () => {
  for (const { ide, root } of open) { await ide.close(); fs.rmSync(root, { recursive: true, force: true }) }
  server.httpServer.closeAllConnections()
  await server.close()
})

async function start(options = {}) {
  const root = createProject(FILES)
  const ide = await openIde(url, { recentFolders: options.restore === false ? [] : [root], launchPaths: (options.launch ?? []).map(p => path.join(root, p)), settings: { projectsFolder: root, ...options.settings }, backend: options.backend })
  open.push({ ide, root })
  return { ide, root }
}

async function expectTab(ide, name, content) {
  await ide.page.locator('.tab--active .tab__label', { hasText: name }).waitFor({ timeout: 5000 })
  await ide.page.waitForFunction(t => document.querySelector('.view-lines')?.innerText.replaceAll('\u00a0', ' ').includes(t), content, { timeout: 5000 })
}

const options = { concurrency: 4, timeout: 40000 }

test('Sinth IDE', options, async t => {
  await Promise.all([
    t.test('opens, closes and reopens any number of .sinth files', async () => {
      const { ide } = await start()
      await ide.row('pages').click()
      for (let round = 0; round < 3; round++) {
        await ide.row('index.sinth').click()
        await expectTab(ide, 'index.sinth', 'home page')
        await ide.row('about.sinth').click()
        await expectTab(ide, 'about.sinth', 'about page')
        await ide.page.locator('.tab--active .tab__close').click()
        await expectTab(ide, 'index.sinth', 'home page')
        await ide.page.locator('.tab--active .tab__close').click()
        await ide.page.locator('.editor-pane__empty').waitFor()
      }
      assert.deepEqual(ide.errors, [])
    }),

    t.test('opens the file the app was started with, then files sent by later launches', async () => {
      const { ide, root } = await start({ restore: false, launch: ['pages/index.sinth'] })
      await expectTab(ide, 'index.sinth', 'home page')
      await ide.row('components').waitFor()
      await ide.launch([path.join(root, 'pages/about.sinth')])
      await expectTab(ide, 'about.sinth', 'about page')
      await ide.launch([path.join(root, 'components/Card.sinth')])
      await expectTab(ide, 'Card.sinth', 'component Card')
      await ide.launch([path.join(root, 'pages/index.sinth')])
      await expectTab(ide, 'index.sinth', 'home page')
      assert.equal(await ide.page.locator('.tab').count(), 3)
      assert.deepEqual(ide.errors, [])
    }),

    t.test('opens files dropped on the window and reports missing ones', async () => {
      const { ide, root } = await start()
      await ide.row('pages').waitFor()
      await ide.emit('tauri://drag-drop', { paths: [path.join(root, 'pages/about.sinth')] })
      await expectTab(ide, 'about.sinth', 'about page')
      await ide.launch([path.join(root, 'pages/gone.sinth')])
      await ide.page.locator('.notice', { hasText: 'Could not open' }).waitFor()
    }),

    t.test('highlights style and script blocks without a space before the brace', async () => {
      const { ide } = await start()
      await ide.row('components').click()
      await ide.row('Card.sinth').click()
      await expectTab(ide, 'Card.sinth', 'component Card')
      await ide.page.waitForTimeout(500)
      assert.deepEqual(ide.errors, [])
    }),

    t.test('creates, renames and deletes files and keeps tabs in step', async () => {
      const { ide, root } = await start()
      await ide.row('pages').waitFor()
      await ide.page.getByTitle('New file', { exact: true }).click()
      await ide.page.locator('.tree__inline').fill('notes.sinth')
      await ide.page.keyboard.press('Enter')
      await ide.row('notes.sinth').waitFor({ timeout: 5000 })
      assert.equal(await ide.activeTab(), 'notes.sinth')
      await ide.row('notes.sinth').click({ button: 'right' })
      await ide.page.getByRole('menuitem', { name: 'Rename' }).click()
      await ide.page.locator('.tree__inline').fill('renamed.sinth')
      await ide.page.keyboard.press('Enter')
      await ide.row('renamed.sinth').waitFor({ timeout: 5000 })
      assert.equal(await ide.activeTab(), 'renamed.sinth')
      await ide.page.locator('.monaco-editor').first().click()
      await ide.page.keyboard.type('Main')
      await ide.page.keyboard.press('Control+s')
      await ide.page.waitForFunction(() => !document.querySelector('.tab__dirty'))
      assert.match(fs.readFileSync(path.join(root, 'renamed.sinth'), 'utf8'), /^Main/)
      await ide.row('renamed.sinth').click({ button: 'right' })
      await ide.page.getByRole('menuitem', { name: 'Delete' }).click()
      await ide.page.locator('.modal__footer .btn', { hasText: 'Delete' }).click()
      await ide.page.locator('.editor-pane__empty').waitFor()
      assert.equal(fs.existsSync(path.join(root, 'renamed.sinth')), false)
      assert.deepEqual(ide.errors, [])
    }),

    t.test('jumps to the line of a search result', async () => {
      const { ide } = await start()
      await ide.row('pages').waitFor()
      await ide.page.keyboard.press('Control+Shift+F')
      await ide.page.locator('.search__input').fill('about page')
      await ide.page.keyboard.press('Enter')
      await ide.page.locator('.results__btn').first().click()
      await expectTab(ide, 'about.sinth', 'about page')
      await ide.page.locator('.status', { hasText: 'Ln 2, Col 9' }).waitFor({ timeout: 5000 })
      assert.deepEqual(ide.errors, [])
    }),

    t.test('completes the components of a namespace import', async () => {
      const { ide } = await start()
      await ide.row('pages').click()
      await ide.row('index.sinth').click()
      await expectTab(ide, 'index.sinth', 'home page')
      await ide.page.locator('.monaco-editor').first().click()
      await ide.page.keyboard.press('Control+a')
      await ide.page.keyboard.type('import * as UI from "sinth:ui"\n\nUI.', { delay: 15 })
      await ide.page.locator('.suggest-widget .monaco-list-row', { hasText: 'Accordion' }).first().waitFor({ timeout: 5000 })
      await ide.page.keyboard.type('Butt', { delay: 15 })
      await ide.page.locator('.suggest-widget .monaco-list-row.focused', { hasText: 'Button' }).waitFor({ timeout: 5000 })
      assert.deepEqual(ide.errors, [])
    }),

    t.test('creates a project and opens its first page', async () => {
      const { ide, root } = await start({ restore: false })
      await ide.page.getByRole('button', { name: 'New project' }).click()
      const dialog = ide.page.getByRole('dialog', { name: 'New project' })
      const create = dialog.getByRole('button', { name: 'Create project' })
      for (const [name, problem] of [['my site', 'without spaces'], ['con', 'Windows'], ['', 'Enter a name'], ['-x', 'Start with a letter']]) {
        await dialog.getByLabel('Name').fill(name)
        await dialog.getByText(problem).waitFor()
        assert.equal(await create.isDisabled(), true, name)
      }
      await dialog.getByLabel('Name').fill('pages')
      await create.click()
      await dialog.getByRole('alert').getByText('already has files').waitFor()
      await dialog.getByLabel('Name').fill('fresh')
      await create.click()
      await dialog.waitFor({ state: 'hidden' })
      await expectTab(ide, 'index.sinth', 'new project')
      assert.equal(await ide.page.locator('.titlebar__project').innerText(), 'fresh')
      assert.equal(fs.existsSync(path.join(root, 'fresh', 'sinth.config.json')), true)
      assert.deepEqual(ide.errors, [])
    }),

    t.test('shows hints apart from warnings and errors', async () => {
      const file = { line: 2, col: 1 }
      const hint = { severity: 'hint', code: 'W0311', message: 'Button is the plain HTML element here', hint: 'Import it' }
      const warnings = []
      const { ide, root } = await start({ backend: { sinth_check: () => JSON.stringify({ version: 1, errors: [], warnings }) } })
      warnings.push({ ...hint, loc: { ...file, file: path.join(root, 'pages', 'index.sinth') } })
      await ide.row('pages').click()
      await ide.row('index.sinth').click()
      await expectTab(ide, 'index.sinth', 'home page')
      const status = ide.page.getByTitle('Mistakes in your files, checked on every save')
      await status.click()
      await ide.page.getByRole('button', { name: 'Check again' }).click()
      await status.getByText('1 hint', { exact: true }).waitFor({ timeout: 5000 })
      await ide.page.locator('.problems__sev--hint').waitFor()
      await ide.page.locator('.squiggly-info').waitFor({ state: 'attached', timeout: 5000 })
      warnings.push({ ...warnings[0], severity: 'warning', code: 'W0301' })
      await ide.page.getByRole('button', { name: 'Check again' }).click()
      await status.getByText('1 warning', { exact: true }).waitFor({ timeout: 5000 })
      assert.equal(await status.getByText('hint').count(), 0)
      assert.deepEqual(ide.errors, [])
    }),

    t.test('switches projects without mixing their files and asks about unsaved ones', async () => {
      const { ide, root } = await start()
      await ide.row('pages').click()
      await ide.row('index.sinth').click()
      await expectTab(ide, 'index.sinth', 'home page')
      await ide.page.locator('.monaco-editor').first().click()
      await ide.page.keyboard.type('x')
      const other = path.join(root, 'components')
      await ide.launch([other])
      const question = ide.page.getByRole('dialog', { name: /Save changes/ })
      await question.getByRole('button', { name: 'Cancel' }).click()
      assert.equal(await ide.page.locator('.tab').count(), 1)
      await ide.launch([other])
      await question.getByRole('button', { name: "Don't save" }).click()
      await ide.row('Card.sinth').waitFor()
      assert.equal(await ide.page.locator('.tab').count(), 0)
      await ide.page.locator('.titlebar__project').click()
      await ide.page.getByRole('menuitem', { name: 'Close folder' }).click()
      await ide.page.getByRole('button', { name: 'New project' }).waitFor()
      const stored = await ide.page.evaluate(() => JSON.parse(localStorage.getItem('sinth-ide:settings:v1')))
      assert.equal(stored.lastFolder, null)
      assert.deepEqual(ide.errors, [])
    }),

    t.test('sets up Node.js and Sinth at the first start', async () => {
      let node = { available: true, version: 'v16.20.0', path: 'node', canInstall: true }
      let active = null
      const { ide } = await start({ restore: false, backend: {
        check_node_runtime: () => node,
        install_node: () => (node = { ...node, version: 'v22.1.0' }),
        list_available_compilers: () => ['5.9.0', '5.8.0', '5.10.0-beta.1'].map(version => ({ version, deprecated: false })),
        list_installed_compilers: () => ({ installed: active ? [{ version: active, active: true }] : [], active }),
        install_compiler: a => { if (a.version === '5.9.0') throw new Error('No connection') },
        activate_compiler: a => { active = a.version },
      } })
      const setup = ide.page.getByRole('dialog', { name: 'Set up Sinth' })
      await setup.getByText('Version 16.20.0 is too old').waitFor()
      const install = setup.getByRole('button', { name: 'Install Sinth' })
      assert.equal(await install.isDisabled(), true)
      await setup.getByRole('button', { name: 'Install Node.js' }).click()
      await setup.getByText('Version 22.1.0 is installed').waitFor()
      assert.deepEqual(await setup.getByLabel('Sinth version').locator('option').allInnerTexts(), ['5.9.0 (newest)', '5.8.0'])
      await install.click()
      await setup.getByRole('alert').getByText('No connection').waitFor()
      await setup.getByLabel('Sinth version').selectOption('5.8.0')
      await install.click()
      await setup.getByText('Version 5.8.0 is installed').waitFor()
      await setup.getByRole('button', { name: 'Create your first project' }).click()
      await ide.page.getByRole('dialog', { name: 'New project' }).waitFor()
      await ide.page.reload()
      await ide.page.getByRole('button', { name: 'New project' }).waitFor()
      await ide.page.waitForTimeout(400)
      assert.equal(await setup.isVisible(), false)
      assert.deepEqual(ide.errors, [])
    }),

    t.test('shows when a task finished or failed', async () => {
      const { ide } = await start()
      await ide.row('pages').waitFor()
      for (const [code, title] of [[0, 'Build ended'], [1, 'Build failed']]) {
        await ide.page.getByRole('button', { name: 'Build and deploy' }).click()
        await ide.page.getByRole('menuitem', { name: /^Build/ }).click()
        await ide.page.locator('.action--running').waitFor()
        const id = await ide.page.locator('.terminal-instance').last().getAttribute('data-terminal-id')
        await ide.emit('terminal-exit', { id: Number(id), code })
        await ide.page.locator(`.terminal__tab[title="${title}"]`).waitFor()
        assert.equal(await ide.page.locator('.action--running').count(), 0)
      }
      assert.deepEqual(ide.errors, [])
    }),

    ...['Local:   ', '\x1b[90mLocal\x1b[39m    '].map(label => t.test(`Run opens the preview at the address after ${JSON.stringify(label)}`, async () => {
      const { ide } = await start()
      await ide.row('pages').waitFor()
      await ide.page.getByRole('button', { name: 'Run', exact: true }).click()
      await ide.page.getByRole('button', { name: 'Stop', exact: true }).waitFor()
      const id = Number(await ide.page.locator('.terminal-instance').last().getAttribute('data-terminal-id'))
      await ide.emit('terminal-output', { id, data: `  ${label}\x1b[36mhttp://localhost:41` })
      await ide.page.waitForTimeout(200)
      assert.equal(await ide.page.locator('.preview__frame').count(), 0)
      await ide.emit('terminal-output', { id, data: '99/\x1b[39m\r\n' })
      await ide.page.locator('.preview__frame').waitFor()
      assert.equal(await ide.page.locator('.preview__frame').getAttribute('src'), 'http://localhost:4199/')
    })),

    t.test('draws no headings over the minimap', async () => {
      const { ide } = await start({ settings: { editorMinimap: true } })
      await ide.row('components').click()
      await ide.row('Card.sinth').click()
      await expectTab(ide, 'Card.sinth', 'component Card')
      await ide.page.waitForTimeout(900)
      const drawn = await ide.page.evaluate(() => {
        const canvas = document.querySelector('.minimap-decorations-layer')
        const data = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data
        let count = 0
        for (let i = 3; i < data.length; i += 4) if (data[i] > 200) count++
        return count
      })
      assert.ok(drawn < 50, `${drawn} opaque pixels`)
    }),

    t.test('starts without a shell and opens one on demand', async () => {
      const { ide } = await start()
      await ide.row('pages').waitFor()
      assert.equal(ide.calls.includes('spawn_terminal'), false)
      await ide.page.keyboard.press('Control+`')
      await ide.page.locator('.terminal__tab').waitFor({ timeout: 5000 })
      await ide.page.locator('.xterm').click()
      await ide.page.keyboard.press('Control+b')
      assert.equal(await ide.row('pages').isVisible(), true)
      assert.deepEqual(ide.errors, [])
    }),
  ])
})
