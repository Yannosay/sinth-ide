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
  const ide = await openIde(url, { recentFolders: options.restore === false ? [] : [root], launchPaths: (options.launch ?? []).map(p => path.join(root, p)) })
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
