// Run against a disposable initialized vault with VAULT_TEST_URL, VAULT_TEST_USERNAME,
// VAULT_TEST_PASSWORD, PUPPETEER_MODULE and CHROMIUM_PATH set in the environment.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const puppeteer = require(process.env.PUPPETEER_MODULE || 'puppeteer-core')
const origin = process.env.VAULT_TEST_URL
const username = process.env.VAULT_TEST_USERNAME
const password = process.env.VAULT_TEST_PASSWORD
assert(origin && username && password, 'Set test URL and credentials for a disposable vault')
const output = process.env.VAULT_TEST_ARTIFACTS || '/tmp/service-vault-notes-tests'
fs.mkdirSync(output, { recursive: true })
const report = { checks: [], errors: [] }
const check = message => { report.checks.push(message); console.log(message) }

;(async () => {
  const browser = await puppeteer.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium', headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] })
  let page, postId
  async function makePage() {
    const p = await browser.newPage()
    p.setDefaultTimeout(15000)
    await p.setViewport({ width: 1440, height: 1000 })
    p.on('pageerror', error => report.errors.push(error.message))
    p.on('dialog', dialog => dialog.accept())
    const cdp = await p.createCDPSession()
    await cdp.send('Network.enable')
    await cdp.send('Network.setBlockedURLs', { urls: ['https://visora.lvyrix.com/*'] })
    return p
  }
  const visit = route => page.goto(origin + route, { waitUntil: 'domcontentloaded' })
  async function clickSelector(selector) { await page.waitForSelector(selector, { visible: true }); await page.click(selector) }
  async function clickText(text, selector = 'button') {
    await page.waitForFunction((selector, text) => Array.from(document.querySelectorAll(selector)).some(e => e.textContent.trim() === text), {}, selector, text)
    for (const el of await page.$$(selector)) {
      if ((await el.evaluate(e => e.textContent)).trim() === text) { await el.click(); return }
    }
    throw new Error('Missing button: ' + text)
  }
  async function fill(selector, text) {
    await clickSelector(selector)
    await page.keyboard.down('Control'); await page.keyboard.press('A'); await page.keyboard.up('Control')
    await page.keyboard.type(text)
  }
  const source = () => page.$eval('.cm-content', e => e.cmTile.root.view.state.doc.toString())
  const draftId = () => new URL(page.url()).searchParams.get('draft')
  const drafts = () => page.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('sv-note-new-draft:')).map(k => ({ key: k, ...JSON.parse(localStorage.getItem(k)) })))
  async function mode(name) {
    await clickSelector(`[aria-label="${name}"]`)
    await page.waitForFunction(name => {
      const width = selector => document.querySelector(selector)?.getBoundingClientRect().width || 0
      const input = width('.md-editor-input-wrapper'), preview = width('.md-editor-preview-wrapper')
      return name === '阅读模式' ? input < 1 && preview > 50 : name === '编辑模式' ? input > 50 && preview < 1 : input > 50 && preview > 50 && Math.abs(input - preview) < 2
    }, {}, name)
  }
  try {
    page = await makePage()
    await visit('/posts/new')
    await page.waitForSelector('#login-username')
    await page.type('#login-username', username); await page.type('#admin-password', password)
    await clickSelector('button[type=submit]'); await page.waitForSelector('.workspace-frame')
    await page.evaluate(() => {
      sessionStorage.setItem('sv-note-draft:new', JSON.stringify({ title: 'Legacy draft', content: 'OLD DRAFT CONTENT', tags: 'old-tag' }))
      localStorage.setItem('sv-note-new-draft:999999:other-user', JSON.stringify({ title: 'Another account draft', content: 'private', tags: '', updatedAt: Date.now() }))
    })
    await visit('/posts/new')
    await page.waitForSelector('[aria-label="恢复草稿 Legacy draft"]')
    assert(!(await page.$('[aria-label="恢复草稿 Another account draft"]')))
    assert.equal(await page.evaluate(() => sessionStorage.getItem('sv-note-draft:new')), null)
    check('Legacy draft migrated; drafts scoped to signed-in user')
    await page.screenshot({ path: output + '/notes-start-desktop.png', fullPage: true })
    await clickSelector('[aria-label="恢复草稿 Legacy draft"]'); await page.waitForSelector('.cm-content')
    assert.equal(await source(), 'OLD DRAFT CONTENT')
    assert.equal(await page.$eval('#note-title-new', e => e.value), 'Legacy draft')
    await clickText('草稿与模板')
    await clickText('空白笔记从一个想法开始')
    await page.waitForSelector('.cm-content')
    assert.equal(await source(), '')
    assert.equal(await page.$eval('#note-title-new', e => e.value), '')
    const blankId = draftId()
    await fill('#note-title-new', 'Browser regression note')
    await clickSelector('.cm-content'); await page.keyboard.type('Fresh blank content')
    // Navigate before the debounced save: unmount must flush the latest keystroke.
    await clickText('草稿与模板')
    await page.waitForSelector('[aria-label="恢复草稿 Browser regression note"]')
    assert((await drafts()).some(d => d.key.endsWith(blankId) && d.content === 'Fresh blank content'))
    check('Blank start ignores legacy draft; immediate navigation preserves latest edit')
    await clickText('知识卡片让学习成为可复用的知识')
    await page.waitForSelector('.cm-content')
    assert.equal(await page.$eval('#note-title-new', e => e.value), '知识卡片')
    assert((await source()).startsWith('# 知识卡片\n'))
    assert(!(await source()).includes('OLD DRAFT'))
    const templateId = draftId()
    assert((await drafts()).some(d => d.key.endsWith(templateId) && d.tags === ''))
    // New template while already editing a new note must start a distinct document.
    await clickText('新建'); await clickText('从模板创建', '[role="menuitem"]')
    await page.waitForSelector('[role="dialog"]')
    await clickText('会议纪要记录讨论、结论与下一步', '[role="dialog"] button')
    await page.waitForFunction(() => document.querySelector('#note-title-new')?.value === '会议纪要')
    await page.waitForFunction(() => !document.querySelector('[role="dialog"]') && getComputedStyle(document.body).pointerEvents !== 'none')
    assert.notEqual(draftId(), templateId)
    assert((await source()).startsWith('# 会议纪要\n'))
    assert((await drafts()).some(d => d.key.endsWith(templateId) && d.title === '知识卡片'))
    check('Templates use their complete content; selecting another template preserves previous draft')
    await clickText('草稿与模板')
    await clickSelector('[aria-label="恢复草稿 Browser regression note"]')
    await page.waitForSelector('.cm-content')
    assert.equal(await source(), 'Fresh blank content')
    await mode('编辑模式')
    await clickSelector('.cm-content'); await page.keyboard.down('Control'); await page.keyboard.press('End'); await page.keyboard.up('Control')
    await page.keyboard.type(' + history-marker')
    await page.evaluate(() => { window.noteEditorNode = document.querySelector('.cm-content') })
    for (let i = 0; i < 8; i++) for (const name of ['阅读模式', '编辑模式', '分栏预览']) await mode(name)
    assert(await page.evaluate(() => window.noteEditorNode === document.querySelector('.cm-content')))
    assert.equal(await source(), 'Fresh blank content + history-marker')
    await page.focus('.cm-content'); await page.keyboard.down('Control'); await page.keyboard.press('Z'); await page.keyboard.up('Control')
    await page.waitForFunction(() => !document.querySelector('.cm-content').cmTile.root.view.state.doc.toString().includes('history-marker'))
    await page.keyboard.down('Control'); await page.keyboard.down('Shift'); await page.keyboard.press('Z'); await page.keyboard.up('Shift'); await page.keyboard.up('Control')
    await page.waitForFunction(() => document.querySelector('.cm-content').cmTile.root.view.state.doc.toString().includes('history-marker'))
    await page.keyboard.down('Control'); await page.keyboard.press('End'); await page.keyboard.up('Control')
    await clickSelector('[aria-label="加粗"]'); await page.keyboard.type('bold-marker')
    assert((await source()).includes('**bold-marker**'))
    const beforeRead = await source()
    await mode('阅读模式')
    // Even programmatic focus/typing cannot change a reading document.
    await page.focus('.cm-content'); await page.keyboard.type('MUST NOT INSERT')
    assert.equal(await source(), beforeRead)
    await page.screenshot({ path: output + '/notes-reading-desktop.png', fullPage: true })
    await mode('分栏预览')
    await page.focus('.cm-content'); await page.keyboard.down('Control'); await page.keyboard.press('End'); await page.keyboard.up('Control')
    await page.keyboard.type('\n# Final heading\nInput still works')
    await page.waitForFunction(() => document.querySelector('.md-editor-preview')?.textContent.includes('Input still works'))
    await page.screenshot({ path: output + '/notes-split-desktop.png', fullPage: true })
    check('24 mode switches preserve editor instance, content, undo/redo, toolbar insertion and live preview; reading is read-only')
    const expected = await source()
    await clickText('存为草稿')
    assert((await drafts()).some(d => d.key.endsWith(blankId) && d.content === expected))
    await page.reload({ waitUntil: 'domcontentloaded' }); await page.waitForSelector('.cm-content')
    assert.equal(await source(), expected)
    const draftURL = page.url()
    await page.close(); page = await makePage(); await page.goto(draftURL, { waitUntil: 'domcontentloaded' }); await page.waitForSelector('.cm-content')
    assert.equal(await source(), expected)
    check('Explicit save, reload and closing/reopening tab restore exact draft')
    const createdResponse = page.waitForResponse(r => r.url().endsWith('/api/posts') && r.request().method() === 'POST')
    await clickText('创建')
    const response = await createdResponse; assert.equal(response.status(), 201)
    const created = await response.json(); postId = created.id
    assert.equal(created.content, expected)
    await page.waitForFunction(id => location.pathname === `/posts/${id}/edit`, {}, postId)
    assert(!(await drafts()).some(d => d.key.endsWith(blankId)))
    assert((await drafts()).some(d => d.title === 'Legacy draft'))
    await page.waitForSelector('.cm-content')
    await mode('编辑模式'); await clickSelector('.cm-content'); await page.keyboard.down('Control'); await page.keyboard.press('End'); await page.keyboard.up('Control'); await page.keyboard.type('\nAutosaved revision')
    await page.waitForResponse(r => r.url().endsWith(`/api/posts/${postId}`) && r.request().method() === 'PUT' && r.ok())
    assert((await page.evaluate(async id => (await (await fetch(`/api/posts/${id}`)).json()).content, postId)).includes('Autosaved revision'))
    await page.reload({ waitUntil: 'domcontentloaded' }); await page.waitForSelector('.cm-content')
    assert((await source()).includes('Autosaved revision'))
    check('Restored draft creates successfully without metadata leakage; only its own draft is removed; existing note autosave persists')
    for (let i = 0; i < 4; i++) {
      await clickText('添加标签'); await page.waitForSelector('[data-slot="sheet-content"]'); await page.keyboard.press('Escape')
      await page.waitForFunction(() => !document.querySelector('[data-slot="sheet-content"]') && getComputedStyle(document.body).pointerEvents !== 'none')
      await mode('阅读模式'); await mode('编辑模式'); await mode('分栏预览')
    }
    await page.setViewport({ width: 390, height: 844 })
    await visit('/posts/new'); await page.waitForSelector('[aria-label="恢复草稿 Legacy draft"]')
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1))
    await page.screenshot({ path: output + '/notes-start-mobile.png', fullPage: true })
    await clickSelector('[aria-label="恢复草稿 Legacy draft"]'); await page.waitForSelector('.cm-content')
    for (const name of ['分栏预览', '阅读模式', '编辑模式']) await mode(name)
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1))
    await page.screenshot({ path: output + '/notes-editor-mobile.png', fullPage: true })
    for (let i = 0; i < 4; i++) {
      await clickSelector('[aria-label="切换导航侧栏"]'); await page.waitForSelector('[data-mobile="true"]'); await page.keyboard.press('Escape')
      await page.waitForFunction(() => !document.querySelector('[data-mobile="true"]') && getComputedStyle(document.body).pointerEvents !== 'none')
    }
    check('Desktop property drawers and mobile sidebar remain responsive; mobile modes and chooser fit viewport')
    await clickText('草稿与模板'); await clickSelector('[aria-label="删除草稿 Legacy draft"]'); await clickText('删除草稿')
    await page.waitForFunction(() => !document.querySelector('[aria-label="恢复草稿 Legacy draft"]'))
    assert((await drafts()).some(d => d.key.endsWith(templateId)))
    await visit('/posts/new?draft=missing'); await page.waitForFunction(() => document.body.innerText.includes('未找到这份草稿'))
    await page.evaluate(() => { window.originalStorageWrite = Storage.prototype.setItem; Storage.prototype.setItem = function(k, v) { if (k.startsWith('sv-note-new-draft:')) throw new DOMException('Full', 'QuotaExceededError'); return window.originalStorageWrite.call(this, k, v) } })
    await clickText('空白笔记从一个想法开始'); await page.waitForSelector('.cm-content'); await fill('#note-title-new', 'Storage unavailable')
    await page.waitForFunction(() => document.body.innerText.includes('浏览器未能保存草稿'))
    await clickText('存为草稿'); assert((await page.evaluate(() => document.body.innerText)).includes('浏览器未能保存草稿'))
    await page.evaluate(() => { Storage.prototype.setItem = window.originalStorageWrite })
    check('Draft deletion is isolated; missing draft and storage quota failures show actionable feedback')
    assert.deepEqual(report.errors, [])
  } catch (error) {
    report.failure = error.stack; console.error(error); process.exitCode = 1
    if (page && !page.isClosed()) await page.screenshot({ path: output + '/notes-failure.png', fullPage: true }).catch(() => {})
  } finally {
    if (postId && page && !page.isClosed()) {
      await page.evaluate(async id => { const { csrfToken } = await (await fetch('/api/auth/status')).json(); const res = await fetch(`/api/posts/${id}`, { method: 'DELETE', headers: { 'X-CSRF-Token': csrfToken } }); if (!res.ok) throw Error('Test cleanup failed') }, postId).catch(e => { report.cleanupFailure = e.message; process.exitCode = 1 })
    }
    fs.writeFileSync(output + '/notes-browser-report.json', JSON.stringify(report, null, 2))
    await browser.close()
  }
})().catch(error => { console.error(error); process.exitCode = 1 })
