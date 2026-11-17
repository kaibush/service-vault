// Use an initialized disposable vault. This test changes project table schemas.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const puppeteer = require(process.env.PUPPETEER_MODULE || 'puppeteer-core')
const origin = process.env.VAULT_TEST_URL
assert(
  origin && process.env.VAULT_TEST_USERNAME && process.env.VAULT_TEST_PASSWORD,
  'Set disposable test URL and credentials',
)
const output =
  process.env.VAULT_TEST_ARTIFACTS || '/tmp/service-vault-account-tables-tests'
fs.mkdirSync(output, { recursive: true })
const report = { checks: [], errors: [] }
const pass = (s) => {
  report.checks.push(s)
  console.log('PASS ' + s)
}
;(async () => {
  const browser = await puppeteer.launch({
    executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium',
    headless: true,
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  })
  const page = await browser.newPage()
  page.setDefaultTimeout(15000)
  page.on('pageerror', (e) => report.errors.push(e.message))
  const cdp = await page.createCDPSession()
  await cdp.send('Network.enable')
  await cdp.send('Network.setBlockedURLs', {
    urls: ['https://visora.lvyrix.com/*'],
  })
  await page.setViewport({ width: 1440, height: 1000 })
  async function click(selector, options) {
    await page.waitForSelector(selector, { visible: true })
    await page.waitForFunction(
      (selector) =>
        getComputedStyle(document.querySelector(selector)).pointerEvents !==
        'none',
      {},
      selector,
    )
    await settled()
    await page.click(selector, options)
  }
  async function settled() {
    await page.waitForFunction(() =>
      document
        .getAnimations()
        .every(
          (a) =>
            a.playState !== 'running' ||
            a.effect?.getComputedTiming().iterations === Infinity,
        ),
    )
  }
  async function text(text, selector = 'button') {
    await page.waitForFunction(
      (selector, text) =>
        [...document.querySelectorAll(selector)].some(
          (e) => e.textContent.trim() === text,
        ),
      {},
      selector,
      text,
    )
    await settled()
    for (const el of await page.$$(selector))
      if ((await el.evaluate((e) => e.textContent.trim())) === text) {
        await el.click()
        return
      }
    throw Error('Missing ' + text)
  }
  async function fill(selector, value) {
    await click(selector)
    await page.focus(selector)
    await page.keyboard.down('Control')
    await page.keyboard.press('A')
    await page.keyboard.up('Control')
    await page.keyboard.type(value)
  }
  async function api(path, method = 'GET', body) {
    return page.evaluate(
      async (path, method, body) => {
        const auth = await (await fetch('/api/auth/status')).json()
        const r = await fetch(path, {
          method,
          headers: {
            'Content-Type': 'application/json',
            'X-CSRF-Token': auth.csrfToken,
          },
          body: body === undefined ? undefined : JSON.stringify(body),
        })
        if (!r.ok) throw Error(await r.text())
        return r.status === 204 ? null : r.json()
      },
      path,
      method,
      body,
    )
  }
  async function closed() {
    await page.waitForFunction(
      () =>
        !document.querySelector('[role=dialog]') &&
        getComputedStyle(document.body).pointerEvents !== 'none',
    )
  }
  async function tableData(id) {
    return api(`/api/account-tables/${id}/rows`)
  }
  async function waitSaved() {
    await page.waitForFunction(
      () => document.querySelector('[role=status]')?.textContent === '已保存',
    )
  }
  try {
    await page.goto(origin + '/accounts', { waitUntil: 'domcontentloaded' })
    await click('#login-username')
    await page.type('#login-username', process.env.VAULT_TEST_USERNAME)
    await page.type('#admin-password', process.env.VAULT_TEST_PASSWORD)
    await click('button[type=submit]')
    await page.waitForSelector('.workspace-frame')
    await api('/api/accounts/import', 'POST', {
      format: 'csv',
      content:
        '项目,名称,账号,密码,备注\n浏览器回归,原有账号,legacy-user,legacy-browser-secret,原有备注\n',
      commit: true,
      projectId: '',
      skipDuplicates: true,
    })
    const project = (await api('/api/projects')).projects.find(
      (p) => p.name === '浏览器回归',
    )
    const primaryTableId = `project:${project.id}`
    await page.goto(origin + '/accounts?project=' + project.id, {
      waitUntil: 'networkidle0',
    })
    await page.waitForSelector('[aria-label="编辑 名称：原有账号"]')
    assert(!(await page.content()).includes('legacy-browser-secret'))
    await click('[aria-label="编排列"]')
    await text('添加列')
    await text('开关', '[role=menuitem]')
    await fill('#column-name', '已验证')
    await click('#column-default')
    await text('保存编排')
    await closed()
    assert.equal(
      (await tableData(primaryTableId)).rows[0].values[
        (await tableData(primaryTableId)).table.columns.find(
          (c) => c.name === '已验证',
        ).id
      ],
      true,
    )
    pass(
      'Original accounts gain custom columns without re-entry; passwords stay masked',
    )

    await text('新建表格')
    await fill('#table-name', '团队账号')
    await fill('#table-description', '按你的工作方式管理账号、状态和订阅。')
    await text('添加列')
    await text('单选', '[role=menuitem]')
    await fill('#column-name', '状态')
    await fill('#column-options', '正常\n备用\n停用')
    await fill('#column-width', '180')
    await click('#column-default')
    await text('正常', '[role=option]')
    await click('[aria-label="上移 状态"]')
    await page.waitForFunction(() =>
      document
        .querySelector('[aria-label="列顺序"]')
        .children[5].textContent.includes('状态'),
    )
    await click('[aria-label="上移 状态"]')
    await page.waitForFunction(() =>
      document
        .querySelector('[aria-label="列顺序"]')
        .children[4].textContent.includes('状态'),
    )
    await text('添加列')
    await text('数字', '[role=menuitem]')
    await fill('#column-name', '配额')
    await fill('#column-default', '0')
    await text('已启用', '[role=dialog] button')
    await click('#column-required')
    await settled()
    assert(
      await page.$eval('#column-default', (control) => {
        const { width, height } = control.getBoundingClientRect()
        return height > 0 && width <= height * 3
      }),
      'Default switch must stay compact inside a vertical field',
    )
    await page.screenshot({
      path: output + '/builder-desktop.png',
      fullPage: true,
    })
    await text('创建表格')
    await closed()
    const tableId = new URL(page.url()).searchParams.get('table')
    assert(tableId && tableId !== 'default')
    let data = await tableData(tableId)
    const col = (name) => data.table.columns.find((c) => c.name === name).id
    assert.deepEqual(
      data.table.columns.map((c) => c.name),
      ['名称', '账号', '密码', '已启用', '状态', '登录网址', '备注', '配额'],
    )
    pass(
      'Create independent table with custom select options, number defaults, widths and column order',
    )

    await text('新增记录')
    await page.waitForSelector('#record-' + col('已启用'), { visible: true })
    assert(
      await page.$eval('#record-' + col('已启用'), (control) => {
        const { width, height } = control.getBoundingClientRect()
        return height > 0 && width <= height * 3
      }),
      'Record switch must stay compact inside a vertical field',
    )
    await fill('#record-' + col('名称'), '运营主账号')
    await fill('#record-' + col('账号'), 'hello@example.com')
    await fill('#record-' + col('密码'), 'browser-secret-sentinel')
    await fill('#record-' + col('登录网址'), 'https://example.com/login')
    await fill('#record-' + col('备注'), '多行备注\n独立保存')
    await click('#record-' + col('已启用'))
    await text('保存记录')
    await closed()
    data = await tableData(tableId)
    assert.equal(data.rows[0].values[col('状态')], '正常')
    assert.equal(data.rows[0].values[col('配额')], 0)
    assert(data.rows[0].secrets[col('密码')])
    assert(!JSON.stringify(data).includes('browser-secret-sentinel'))
    pass(
      'Dynamic record form persists typed data and defaults while redacting passwords',
    )

    await click('tbody [aria-label="已启用"]')
    await waitSaved()
    assert.equal(
      (await tableData(tableId)).rows[0].values[col('已启用')],
      false,
    )
    await click('[aria-label="编辑 账号：hello@example.com"]')
    assert.equal(await page.$('tbody input[aria-label="账号"]'), null)
    const rowBeforeEdit = (await tableData(tableId)).rows[0]
    await click('[aria-label="双击编辑 密码"]')
    assert.equal(await page.$('tbody input[aria-label="密码"]'), null)
    assert.deepEqual((await tableData(tableId)).rows[0], rowBeforeEdit)
    await click('[aria-label="编辑 账号：hello@example.com"]', {
      count: 2,
    })
    await fill('tbody input[aria-label="账号"]', 'updated@example.com')
    await click('[aria-label="保存 账号"]')
    await waitSaved()
    await page.reload({ waitUntil: 'networkidle0' })
    await page.waitForSelector('[aria-label="编辑 账号：updated@example.com"]')
    await click('[aria-label="双击编辑 密码"]', { count: 2 })
    await page.waitForSelector('tbody input[aria-label="密码"]')
    await fill('tbody input[aria-label="密码"]', 'discarded-secret')
    await click('[aria-label="取消编辑 密码"]')
    assert.equal(await page.$('tbody input[aria-label="密码"]'), null)
    await click('[aria-label="查看 密码"]')
    await page.waitForFunction(() =>
      document
        .querySelector('tbody')
        ?.textContent.includes('browser-secret-sentinel'),
    )
    await click('[aria-label="隐藏 密码"]')
    assert(
      !(await page.$eval('tbody', (e) => e.textContent)).includes(
        'browser-secret-sentinel',
      ),
    )
    pass(
      'Single clicks leave account/password cells unchanged; double-click editing saves text and cancels password changes; reveal/hide works',
    )
    await click('[aria-label="编辑 账号：updated@example.com"]')
    await page.keyboard.press('Enter')
    await fill('tbody input[aria-label="账号"]', 'discarded@example.com')
    await page.keyboard.press('Escape')
    assert.equal(
      (await tableData(tableId)).rows[0].values[col('账号')],
      'updated@example.com',
    )
    await page.focus('[aria-label="编辑 账号：updated@example.com"]')
    await page.keyboard.press('Space')
    await page.waitForSelector('tbody input[aria-label="账号"]')
    await page.keyboard.press('Escape')
    pass('Enter and Space start keyboard edits; Escape cancels without saving')

    await click('[aria-label="编排列"]')
    await text('账号', '[role=dialog] button')
    await fill('#column-name', '登录账号')
    await fill('#column-width', '280')
    await text('备注', '[role=dialog] button')
    await click('#column-visible')
    await text('保存编排')
    await closed()
    await page.waitForSelector('[aria-label="配置 登录账号"]')
    assert(!(await page.$('[aria-label="配置 备注"]')))
    data = await tableData(tableId)
    assert.equal(data.rows[0].values[col('登录账号')], 'updated@example.com')
    assert.equal(data.rows[0].values[col('备注')], '多行备注\n独立保存')
    pass('Rename, resize and hide columns without losing existing values')

    await fill('[aria-label="搜索表格"]', 'does-not-exist')
    await page.waitForFunction(() =>
      document.body.textContent.includes('没有匹配的记录'),
    )
    await text('清除筛选')
    await page.waitForSelector('tbody tr')
    await settled()
    await page.screenshot({
      path: output + '/table-desktop.png',
      fullPage: true,
    })
    await page.setViewport({ width: 390, height: 844 })
    await settled()
    await page.screenshot({
      path: output + '/table-mobile.png',
      fullPage: true,
    })
    assert(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    )
    assert(
      await page.$eval(
        '[data-slot=table-container]',
        (e) => e.scrollWidth > e.clientWidth,
      ),
    )
    await click('[aria-label="编排列"]')
    await text('登录账号', '[role=dialog] button')
    await settled()
    assert(
      await page.$eval('#column-name', (e) => {
        const r = e.getBoundingClientRect()
        return r.top >= 0 && r.bottom <= innerHeight
      }),
      'Selecting a column on mobile must bring its settings into view',
    )
    await page.screenshot({
      path: output + '/builder-mobile.png',
      fullPage: true,
    })
    assert(
      await page.evaluate(
        () =>
          document.querySelector('[role=dialog]').getBoundingClientRect()
            .width <= innerWidth,
      ),
    )
    await text('取消')
    await closed()
    await click('[aria-label="记录 1 操作"]')
    await text('编辑记录', '[role=menuitem]')
    await fill('#record-' + col('备注'), '手机编辑隐藏列\n密码保留')
    await text('保存记录')
    await closed()
    await page.reload({ waitUntil: 'networkidle0' })
    data = await tableData(tableId)
    assert.equal(data.rows[0].values[col('备注')], '手机编辑隐藏列\n密码保留')
    assert.equal(
      (
        await api(
          `/api/account-tables/${tableId}/rows/${data.rows[0].id}/reveal`,
          'POST',
          { columnId: col('密码') },
        )
      ).value,
      'browser-secret-sentinel',
    )
    pass(
      'Mobile selection reveals field settings; editing hidden values preserves the password after reload',
    )
    pass('Search and mobile layout work; wide tables scroll within the page')

    await page.setViewport({ width: 1440, height: 1000 })
    await text('新增记录')
    await fill('#record-' + col('名称'), '备用账号')
    await text('保存记录')
    await closed()
    data = await tableData(tableId)
    const spare = data.rows.find((r) => r.values[col('名称')] === '备用账号')
    assert.equal(spare.values[col('已启用')], false)
    pass(
      'A new required switch saves its visible off state without needing an extra toggle',
    )
    await text('排序')
    await text('名称', '[role=menuitem]')
    await page.waitForFunction(() =>
      document.querySelector('tbody tr')?.textContent.includes('备用账号'),
    )
    await text('名称', 'button')
    await text('名称', '[role=menuitem]')
    await page.waitForFunction(() =>
      document.querySelector('tbody tr')?.textContent.includes('运营主账号'),
    )
    pass('Column sorting switches between ascending and descending order')
    await click('[aria-label="记录 2 操作"]')
    await text('删除记录', '[role=menuitem]')
    await text('取消', '[role=alertdialog] button')
    await page.waitForFunction(
      () => !document.querySelector('[role=alertdialog]'),
    )
    assert((await tableData(tableId)).rows.some((r) => r.id === spare.id))
    await click('[aria-label="记录 2 操作"]')
    await text('删除记录', '[role=menuitem]')
    await text('删除记录', '[role=alertdialog] button')
    await page.waitForFunction(
      () => document.querySelectorAll('tbody tr').length === 1,
    )
    assert(!(await tableData(tableId)).rows.some((r) => r.id === spare.id))
    pass(
      'Record deletion can be cancelled or confirmed without affecting other rows',
    )

    await click('[aria-label="编排列"]')
    await text('配额', '[role=dialog] button')
    await text('删除此列')
    await text('保存编排')
    await text('取消', '[role=alertdialog] button')
    await page.waitForFunction(
      () => !document.querySelector('[role=alertdialog]'),
    )
    assert(
      (await tableData(tableId)).table.columns.some((c) => c.name === '配额'),
    )
    await text('保存编排')
    await text('确认保存并删除')
    await closed()
    data = await tableData(tableId)
    assert(!data.table.columns.some((c) => c.name === '配额'))
    await click('[aria-label="表格操作"]')
    await text('删除表格', '[role=menuitem]')
    await text('取消', '[role=alertdialog] button')
    await page.waitForFunction(
      () => !document.querySelector('[role=alertdialog]'),
    )
    assert(
      (await api('/api/account-tables')).tables.some((t) => t.id === tableId),
    )
    await click('[aria-label="表格操作"]')
    await text('删除表格', '[role=menuitem]')
    await text('删除表格', '[role=alertdialog] button')
    await page.waitForFunction(
      () => !new URL(location.href).searchParams.has('table'),
    )
    assert(
      !(await api('/api/account-tables')).tables.some((t) => t.id === tableId),
    )
    assert(
      (await tableData(primaryTableId)).rows.some(
        (r) => r.values.label === '原有账号',
      ),
    )
    pass(
      'Confirmed column/table deletion persists and leaves other tables intact',
    )
    for (const [template, expected] of [
      ['订阅管理', 7],
      ['空白表格', 1],
    ]) {
      await text('新建表格')
      await text(template, '[role=dialog] button')
      await fill('#table-name', template + '回归')
      await text('创建表格')
      await closed()
      const id = new URL(page.url()).searchParams.get('table')
      const created = await tableData(id)
      assert.equal(created.table.columns.length, expected)
      await click('[aria-label="表格操作"]')
      await text('删除表格', '[role=menuitem]')
      await text('删除表格', '[role=alertdialog] button')
      await page.waitForFunction(
        () => !new URL(location.href).searchParams.has('table'),
      )
    }
    pass('Subscription and blank templates create usable independent tables')

    const legacyData = await tableData(primaryTableId)
    await api(`/api/account-tables/${primaryTableId}`, 'PUT', {
      ...legacyData.table,
      columns: legacyData.table.columns.map((column) =>
        column.id === 'username' ? { ...column, type: 'password' } : column,
      ),
    })
    const legacyAccounts = await api('/api/accounts')
    const legacyAccount = legacyAccounts.accounts.find(
      (account) => account.label === '原有账号',
    )
    assert(legacyAccount)
    assert.equal(legacyAccount.username, '')
    assert(!JSON.stringify(legacyAccounts).includes('legacy-user'))
    assert(!JSON.stringify(legacyAccounts).includes('legacy-browser-secret'))
    const updatedNotes = '旧表单更新备注，保留改为密码的账号字段'
    await api(`/api/accounts/${legacyAccount.id}`, 'PUT', {
      projectId: legacyAccount.projectId,
      label: legacyAccount.label,
      username: legacyAccount.username,
      notes: updatedNotes,
      url: legacyAccount.url,
    })
    for (const [columnId, expected] of [
      ['username', 'legacy-user'],
      ['password', 'legacy-browser-secret'],
    ]) {
      const revealed = await api(
        `/api/account-tables/${primaryTableId}/rows/${legacyAccount.id}/reveal`,
        'POST',
        { columnId },
      )
      assert.equal(revealed.value, expected)
    }
    await page.reload({ waitUntil: 'networkidle0' })
    await page.waitForSelector('[aria-label="编辑 名称：原有账号"]')
    const savedLegacy = (await tableData(primaryTableId)).rows.find(
      (row) => row.id === legacyAccount.id,
    )
    assert.equal(savedLegacy.values.notes, updatedNotes)
    const legacySwitch = legacyData.table.columns.find(
      (column) => column.name === '已验证',
    )
    assert.equal(savedLegacy.values[legacySwitch.id], true)
    assert(savedLegacy.secrets.username && savedLegacy.secrets.password)
    assert(!JSON.stringify(savedLegacy).includes('legacy-user'))
    assert(!(await page.content()).includes('legacy-browser-secret'))
    pass(
      'Legacy form edits preserve retyped passwords and redact them after reload',
    )
    const firstSnapshot = await tableData(primaryTableId)
    await text('新建项目')
    await fill('#project-name', '独立项目乙')
    await text('保存项目')
    await closed()
    await page.waitForFunction(() =>
      document
        .querySelector('[aria-labelledby="account-project-label"]')
        ?.textContent.includes('独立项目乙'),
    )
    const secondProjectId = new URL(page.url()).searchParams.get('project')
    const secondTableId = `project:${secondProjectId}`
    await page.waitForSelector('[aria-label="配置 名称"]')
    assert.equal((await tableData(secondTableId)).table.columns.length, 6)
    assert.equal((await tableData(secondTableId)).rows.length, 0)
    await click('[aria-label="编排列"]')
    assert(
      (await page.$eval('[role=dialog]', (e) => e.textContent)).includes(
        '独立项目乙',
      ),
    )
    await fill('#column-name', '乙项目名称')
    await text('保存编排')
    await closed()
    await page.waitForSelector('[aria-label="配置 乙项目名称"]')
    const secondTable = (await tableData(secondTableId)).table
    const secondRow = await api(
      `/api/account-tables/${secondTableId}/rows`,
      'POST',
      {
        tableRevision: secondTable.revision,
        values: {
          label: '乙的记录',
          username: 'beta-account',
          password: 'beta-secret',
        },
      },
    )
    await page.reload({ waitUntil: 'networkidle0' })
    await page.waitForSelector('[aria-label="编辑 乙项目名称：乙的记录"]')
    await click('[aria-labelledby="account-project-label"]')
    await text('浏览器回归', '[role=option]')
    await page.waitForSelector('[aria-label="编辑 名称：原有账号"]')
    assert(!(await page.$('[aria-label="配置 乙项目名称"]')))
    assert.deepEqual(await tableData(primaryTableId), firstSnapshot)
    assert(!(await page.content()).includes('beta-account'))
    await click('[aria-labelledby="account-project-label"]')
    await text('独立项目乙', '[role=option]')
    await page.waitForSelector('[aria-label="编辑 乙项目名称：乙的记录"]')
    await page.reload({ waitUntil: 'networkidle0' })
    await page.waitForSelector('[aria-label="编辑 乙项目名称：乙的记录"]')
    assert.equal(
      new URL(page.url()).searchParams.get('project'),
      secondProjectId,
    )
    assert.deepEqual(await tableData(primaryTableId), firstSnapshot)
    await page.screenshot({
      path: output + '/project-independent-desktop.png',
      fullPage: true,
    })
    await page.setViewport({ width: 390, height: 844 })
    await click('[aria-labelledby="account-project-label"]')
    await text('浏览器回归', '[role=option]')
    await page.waitForSelector('[aria-label="编辑 名称：原有账号"]')
    assert(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    )
    await page.screenshot({
      path: output + '/project-independent-mobile.png',
      fullPage: true,
    })
    pass(
      'Projects retain independent columns and rows across switching, reload and mobile navigation',
    )
    // A custom table created within a project must retain its scope after navigation.
    await page.setViewport({ width: 1440, height: 1000 })
    await text('新建表格')
    await text('空白表格')
    await fill('#table-name', '甲专用表')
    await text('创建表格')
    await closed()
    await page.waitForFunction(() =>
      new URL(location.href).searchParams.has('table'),
    )
    const scopedId = new URL(page.url()).searchParams.get('table')
    const scoped = await tableData(scopedId)
    assert.equal(scoped.table.projectId, project.id)
    await click('[aria-labelledby="account-project-label"]')
    await text('独立项目乙', '[role=option]')
    await page.waitForSelector('[aria-label="编辑 乙项目名称：乙的记录"]')
    assert(
      !(await page.$(
        '[role=tab][data-state=active][value="' + scopedId + '"]',
      )),
    )
    assert(
      !(
        await page.$$eval('[role=tab]', (tabs) =>
          tabs.map((t) => t.textContent),
        )
      ).some((name) => name.includes('甲专用表')),
    )
    await api(`/api/account-tables/${scopedId}`, 'DELETE', {
      revision: scoped.table.revision,
    })
    await api(
      `/api/account-tables/${secondTableId}/rows/${secondRow.id}`,
      'DELETE',
      { revision: secondRow.revision },
    )
    await api(`/api/projects/${secondProjectId}`, 'DELETE')
    pass(
      'New custom tables belong to the selected project and are hidden in other projects',
    )
    assert.deepEqual(report.errors, [])
  } catch (e) {
    await page.screenshot({ path: output + '/failure.png', fullPage: true })
    report.failure = e.stack
    throw e
  } finally {
    fs.writeFileSync(output + '/report.json', JSON.stringify(report, null, 2))
    await browser.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
