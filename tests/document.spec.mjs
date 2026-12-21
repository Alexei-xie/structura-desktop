import { test, expect } from '@playwright/test'
import { build } from 'vite'

// Exercise the actual TypeScript with the browser's DOMParser and XMLSerializer.
let library
test.beforeAll(async () => {
  const output = await build({
    configFile: false, logLevel: 'silent',
    build: {
      write: false,
      lib: { entry: 'tests/library.ts', name: 'docs', formats: ['iife'] },
    },
  })
  library = output[0].output[0].code
})
test.beforeEach(async ({ page }) => { await page.addScriptTag({ content: library }) })

test('JSONC changes only whitespace outside tokens', async ({ page }) => {
  const raw = '{"id":9007199254740993,/*x*/"id":-0,"v":1e400,//中文\r\n"url":"https://a//b","escaped":"\\u0061","n":1.2300}'
  const [compact, valid, warning, values] = await page.evaluate(text => {
    const pretty = docs.formatDocument(text, 'json')
    const compact = docs.formatDocument(pretty, 'json', true)
    const parsed = docs.parseDocument(pretty)
    const { tree, warning } = docs.toTreeLimited(parsed)
    return [compact, parsed.ok, warning, tree.children.map(n => n.copyValue)]
  }, raw)
  expect(compact).toBe(raw)
  expect(valid).toBeTruthy()
  expect(warning).toContain('重复属性')
  expect(values).toEqual(['9007199254740993', '-0', '1e400', 'https://a//b', 'a', '1.2300'])
})

test('XML outputs have one root and preserve numeric text', async ({ page }) => {
  const results = await page.evaluate(() => [
    '{"items":[1,2]}', '{"items":[]}', '[1,2]', '[]', '{"id":9007199254740993}', '{"n":1e400}',
  ].map(text => {
    const xml = docs.convertDocument(text, 'json').text
    const parsed = docs.parseDocument(xml, 'xml')
    return [parsed.ok, parsed.value?.documentElement.tagName, parsed.value?.documentElement.textContent.trim().replace(/\s/g,'')]
  }))
  expect(results).toEqual([[true,'items','12'], [true,'items',''], [true,'root','12'], [true,'root',''],
    [true,'id','9007199254740993'], [true,'n','1e400']])
})

test('malformed XML, duplicate properties and invalid XML names are rejected', async ({ page }) => {
  const results = await page.evaluate(() => {
    const bad = ['{"x":1,"x":2}', '{"1 bad":2}', '{"item":{"@1bad":1}}', '{"prefix:item":1}']
    return [docs.parseDocument('<a><b></a>').ok, docs.parseDocument('<parsererror/>').ok,
      ...bad.map(text => { try { docs.convertDocument(text, 'json'); return true } catch { return false } })]
  })
  expect(results).toEqual([false, true, false, false, false, false])
})

test('mixed content, protected spaces, attribute character references and special names', async ({ page }) => {
  const out = await page.evaluate(() => {
    const mixed = '<p>Hello <b>world</b>!</p>'
    const back = docs.convertDocument(docs.convertDocument(mixed,'xml').text,'json')
    const source = '<a xml:space="preserve" v="&#9;&#10;&#13;"><b>A</b> <b>B</b><c>   </c></a>'
    return [
      back.text.split('\n').slice(1).join('\n'),
      docs.formatDocument(mixed,'xml'),
      ...[false,true].map(compact => docs.formatDocument(source,'xml',compact)),
      docs.convertDocument('<root><constructor>ok</constructor><__proto__>yes</__proto__></root>','xml').text,
      docs.convertDocument('{"p":{"#text":"hello","b":"world"}}','json').text,
    ]
  })
  expect(out[0]).toBe('<p>Hello <b>world</b>!</p>')
  expect(out[1]).toBe(out[0])
  expect(out[2]).toContain('v="&#9;&#10;&#13;"><b>A</b> <b>B</b><c>   </c>')
  expect(out[3]).toBe(out[2])
  expect(JSON.parse(out[4]).root.constructor).toBe('ok')
  expect(JSON.parse(out[4]).root['__proto__']).toBe('yes')
  expect(out[5]).toContain('<p>hello<b>world</b></p>')
})

test('index handles escaped keys, arrays, comments, same-name elements and attributes', async ({ page }) => {
  const paths = await page.evaluate(() => {
    const json = '{\r\n  "a":[{"id":1},/*x*/{"i\\u0064":2}]}'
    const xml = '<?xml version="1.0"?><根><项 a=">"/><!-- <项/> --><项 a="x"><值>text</值></项></根>'
    return [json, xml].map(text => {
      const { tree } = docs.toTreeLimited(docs.parseDocument(text))
      return (text === json ? ['i\\u0064', '2}'] : ['a="x"', 'text', '</项>']).map(needle => {
        const node = docs.nodeAtOffset(tree, text.indexOf(needle))
        return [node.path, text.slice(node.start,node.focusEnd)]
      })
    })
  })
  expect(paths[0]).toEqual([['$.a[1].id','"i\\u0064"'], ['$.a[1].id','"i\\u0064"']])
  expect(paths[1]).toEqual([['/根/项[2]/@a','a'], ['/根/项[2]/值','<值'], ['/根/项[2]','<项']])
})

test('bounded wide trees and deep structures', async ({ page }) => {
  const results = await page.evaluate(() => {
    const xml = '<root>' + '<item>1</item>'.repeat(4000) + '</root>'
    const json = '[' + '1,'.repeat(3999) + '1]'
    return [xml, json, '['.repeat(400) + '0' + ']'.repeat(400)].map(text => {
      const parsed = docs.parseDocument(text)
      const small = docs.toTreeLimited(parsed, 10)
      const full = docs.toTreeLimited(parsed)
      return [small.totalNodes, small.truncated, full.totalNodes, full.tree.children.at(-1).path]
    })
  })
  expect(results).toEqual([[10,true,4001,'/root/item[4000]'],[10,true,4001,'$[3999]'],[10,true,256,'$[0]']])
})
