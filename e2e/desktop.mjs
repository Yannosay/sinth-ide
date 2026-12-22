import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { chromium } from 'playwright-core'

/**
 * Drives the built Windows app through a beginner's first session: setup, new project, Run, edit, save, build.
 * Usage: node e2e/desktop.mjs <path to a sinth-ide.exe built with e2e/desktop.tauri.json> [screenshot folder]
 */
const [exe, shots] = process.argv.slice(2)
const port = 9333
const projects = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'sinth ide desktop ')))
const app = spawn(exe, [], { stdio: 'inherit' })
let exited
app.on('exit', code => { exited = code })
const step = name => console.log(`ok  ${name}`)

async function connect() {
  const deadline = Date.now() + 60000
  for (;;) {
    try { return await chromium.connectOverCDP(`http://127.0.0.1:${port}`) } catch (err) {
      if (exited !== undefined) throw new Error(`The app exited with code ${exited}`)
      if (Date.now() > deadline) throw err
    }
    await new Promise(r => setTimeout(r, 250))
  }
}

try {
  const browser = await connect()
  const page = browser.contexts()[0].pages()[0] ?? await browser.contexts()[0].waitForEvent('page')
  const errors = []
  page.on('pageerror', e => { if (e.message !== 'Canceled') errors.push(e.message) })
  const shot = name => shots ? page.screenshot({ path: path.join(shots, `desktop-${name}.png`) }) : undefined
  await page.locator('.welcome').waitFor()
  await page.evaluate(folder => {
    localStorage.setItem('sinth-ide:settings:v1', JSON.stringify({ projectsFolder: folder, autoCheckUpdates: false }))
  }, projects)
  await page.reload()

  const setup = page.getByRole('dialog', { name: 'Set up Sinth' })
  const welcome = page.getByRole('button', { name: 'New project', exact: true })
  await welcome.waitFor()
  await page.waitForTimeout(1500)
  if (await setup.isVisible()) {
    await setup.getByText('is installed.').first().waitFor()
    await shot('setup')
    await setup.getByRole('button', { name: 'Install Sinth' }).click({ timeout: 20000 })
    await setup.getByRole('button', { name: 'Create your first project' }).click({ timeout: 90000 })
    step('setup installs Sinth')
  } else {
    await welcome.click()
  }

  const dialog = page.getByRole('dialog', { name: 'New project' })
  await dialog.getByLabel('Name').fill('first-site')
  await shot('new')
  await dialog.getByRole('button', { name: 'Create project' }).click()
  await dialog.waitFor({ state: 'hidden', timeout: 30000 })
  await page.locator('.tab--active .tab__label', { hasText: 'index.sinth' }).waitFor()
  assert.equal(await page.locator('.titlebar__project').innerText(), 'first-site')
  assert.ok(fs.existsSync(path.join(projects, 'first-site', 'sinth.config.json')))
  step('a new project opens with its first page')

  await page.getByRole('button', { name: 'Run', exact: true }).click()
  const preview = page.frameLocator('.preview__frame')
  await preview.getByRole('heading', { name: 'Why Sinth?' }).waitFor({ timeout: 30000 })
  await shot('run')
  step('Run shows the page')

  const file = path.join(projects, 'first-site', 'pages', 'index.sinth')
  for (const [round, name] of ['Changed once', 'Changed twice'].entries()) {
    await page.locator('.monaco-editor .view-lines').first().click()
    await page.keyboard.press('Control+f')
    await page.keyboard.press('Control+a')
    await page.keyboard.insertText(round ? 'Changed once' : 'Why Sinth?')
    await page.keyboard.press('Enter')
    await page.keyboard.press('Escape')
    await page.keyboard.insertText(name)
    await page.keyboard.press('Control+s')
    await preview.getByRole('heading', { name }).waitFor({ timeout: 8000 })
    assert.match(fs.readFileSync(file, 'utf8'), new RegExp(name))
  }
  step('saved changes show up in the preview')

  await page.getByRole('button', { name: 'Build and deploy' }).click()
  await page.getByRole('menuitem', { name: /^Build/ }).click()
  await page.locator('.terminal__tab--dead', { hasText: 'Build' }).waitFor({ timeout: 40000 })
  assert.equal(await page.locator('.terminal__tab-state--failed').count(), 0)
  assert.ok(fs.existsSync(path.join(projects, 'first-site', 'dist', 'index.html')))
  step('a finished build is reported')

  await page.getByRole('button', { name: 'Stop', exact: true }).click()
  await page.getByRole('button', { name: 'Run', exact: true }).waitFor({ timeout: 10000 })
  await page.getByText('The dev server stopped').waitFor()
  await shot('stopped')
  step('Stop ends the server')
  assert.deepEqual(errors, [])
} finally {
  app.kill()
  await new Promise(r => setTimeout(r, 800))
  fs.rmSync(projects, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 })
}
process.exit(0)
