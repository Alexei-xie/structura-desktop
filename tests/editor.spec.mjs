import { test, expect } from '@playwright/test'

const errors = new WeakMap()
test.beforeEach(async ({ page }) => {
  errors.set(page, [])
  page.on('pageerror', e => errors.get(page).push(e.message))
  page.on('console', m => {
    if (/MonacoEnvironment|Could not create web worker/i.test(m.text())) errors.get(page).push(m.text())
  })
  await page.goto('/')
  await expect(page.locator('.editor-panel .view-line').first()).toBeVisible()
})
test.afterEach(({ page }) => { expect(errors.get(page)).toEqual([]) })

async function upload(page, source, right = false) {
  const selector = right ? '.diff-toolbar' : '.command-rail'
  await page.locator(selector + ' input[type=file]').setInputFiles({
    name: 'test.json', mimeType: 'application/json', buffer: Buffer.from(source),
  })
  await expect(page.locator('.toast')).toContainText('test.json')
}
const history = page => page.evaluate(() => JSON.parse(localStorage.getItem('structura.history.v1')))
async function snapshot(page) {
  await page.getByText('保存快照', { exact: false }).first().click()
  return (await history(page))[0].text
}

test('compare preview never writes either model back and disposes safely', async ({ page }) => {
  const left = '{/* keep */"id":9007199254740993,"a":1}'
  const right = '{ // right\r\n  "id":9007199254740992,"a":1}'
  await upload(page, left)
  await page.locator('.view-tabs').getByText('比较').click()
  await upload(page, right, true)
  const normalize = page.getByLabel('格式化后比较')
  await normalize.check()
  await expect(page.locator('.diff-editor-wrap .view-line').first()).toBeVisible()
  await expect(page.locator('.diff-summary .modified')).not.toHaveText('~0 修改')
  await normalize.uncheck()
  expect(await snapshot(page)).toBe(left)
  await normalize.check()
  await page.getByText('交换', { exact: false }).click()
  await page.locator('.view-tabs').getByText('树视图').click()
  expect(await snapshot(page)).toBe(right)
  await page.locator('.view-tabs').getByText('比较').click()
  await normalize.uncheck()
  await page.getByText('交换', { exact: false }).click()
  expect(await snapshot(page)).toBe(left)
  await expect.poll(() => page.workers().map(w => w.url()).join(' ')).toMatch(/json\.worker-/)
  await expect.poll(() => page.workers().map(w => w.url()).join(' ')).toMatch(/editor\.worker-/)
})

test('compression retains previous snapshot and exact raw numbers', async ({ page }) => {
  const source = '{"id": 9007199254740993, /* x */ "n": 1e400}'
  await upload(page, source)
  await page.getByText('压缩', { exact: true }).click()
  expect((await history(page))[0]).toMatchObject({ text: source, label: '压缩前快照' })
  expect(await snapshot(page)).toBe('{"id":9007199254740993,/* x */"n":1e400}')
  await page.locator('.view-tabs').getByText('历史').click()
  await page.getByText('压缩前快照').click()
  expect(await snapshot(page)).toBe(source)
})

test('tree selects exact repeated fields, graph loads on demand', async ({ page }) => {
  await upload(page, '{"a":{"id":1},"b":{"id":2}}')
  await page.locator('[data-tree-path="$.b.id"]').click({ position: { x: 45, y: 12 } })
  await expect(page.locator('.path-bar code')).toHaveText('$.b.id')
  await page.locator('.view-tabs').getByText('关系图').click()
  await expect(page.locator('.graph-card').first()).toBeVisible()
})

test('virtual tree scrolls to a search result outside the first page', async ({ page }) => {
  await upload(page, JSON.stringify(Array.from({ length: 4000 }, (_, i) => 'entry-' + i)))
  await expect(page.locator('.tree-count')).toContainText('4000')
  const search = page.getByLabel('搜索树节点')
  await search.fill('entry-3999')
  await search.press('Enter')
  await expect(page.locator('[data-tree-path="$[3999]"]')).toBeInViewport()
  expect(await page.locator('.tree-row').count()).toBeLessThan(100)
})

test('conversion failure leaves the original available', async ({ page }) => {
  const text = '{"1 bad": true}'
  await upload(page, text)
  await page.getByText('转为 XML').click()
  await expect(page.locator('.toast')).toContainText('无效的 XML 名称')
  expect(await snapshot(page)).toBe(text)
})

test('large documents keep a session backup before clearing', async ({ page }) => {
  const source = '{"large":"' + 'a'.repeat(750001) + '"}'
  await upload(page, source)
  await page.locator('.command-rail').getByText('清空').click()
  await expect(page.locator('.toast')).toContainText('本次会话')
  expect((await history(page)).some(entry => entry.text === source)).toBe(false)
  await page.locator('.view-tabs').getByText('历史').click()
  await page.getByText('清空前快照').click()
  await page.locator('.view-tabs').getByText('树视图').click()
  await expect(page.locator('[data-tree-path="$.large"]')).toBeVisible()
  const download = page.waitForEvent('download')
  await page.getByText('导出文件').click()
  const data = await (await download).createReadStream()
  const chunks = []
  for await (const chunk of data) chunks.push(chunk)
  expect(Buffer.concat(chunks).toString() === source).toBe(true)
})

test('quota failure keeps the snapshot in memory and warns after processing', async ({ page }) => {
  await page.evaluate(() => {
    const save = Storage.prototype.setItem
    Storage.prototype.setItem = function (key, value) {
      if (key === 'structura.history.v1') throw new DOMException('quota', 'QuotaExceededError')
      return save.call(this, key, value)
    }
  })
  await page.getByText('压缩', { exact: true }).click()
  await expect(page.locator('.toast')).toContainText('存储失败')
  await page.locator('.view-tabs').getByText('历史').click()
  await expect(page.getByText('压缩前快照')).toBeVisible()
})

test('disabling automatic snapshots prevents writes; cancelling clear preserves input', async ({ page }) => {
  await page.locator('.view-tabs').getByText('历史').click()
  await page.getByLabel('自动快照').uncheck()
  await page.getByText('压缩', { exact: true }).click()
  expect(await history(page)).toBeNull()
  page.once('dialog', dialog => dialog.dismiss())
  await page.locator('.command-rail').getByText('清空').click()
  expect(await snapshot(page)).toContain('Structura')
})

test('conversion preview, apply and restore work with XML arrays', async ({ page }) => {
  const original = '{"items":[1,2]}'
  await upload(page, original)
  await page.locator('.view-tabs').getByText('转换预览').click()
  await page.getByText('应用转换').click()
  await expect(page.locator('[data-tree-path="/items/item[2]"] .node-value')).toHaveText('2')
  await page.locator('.view-tabs').getByText('历史').click()
  await page.getByText('JSON 转换前').click()
  expect(await snapshot(page)).toBe(original)
})

test('can leave comparison immediately during initial diff computation', async ({ page }) => {
  for (let i = 0; i < 4; i++) {
    await page.locator('.view-tabs').getByText('比较').click()
    await expect(page.locator('.diff-editor-wrap .view-line').first()).toBeVisible()
    await page.locator('.view-tabs').getByText('树视图').click()
  }
  await expect(page.locator('.tree-row').first()).toBeVisible()
})
