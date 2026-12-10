import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { webcrypto } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'
import test from 'node:test'
import vm from 'node:vm'
import { JSDOM, VirtualConsole } from 'jsdom'

const output = resolve(process.env.FOCALE_OUTPUT || fileURLToPath(new URL('../.output/public', import.meta.url)))
const origin = 'https://focale-editor.app'
const locales = ['en', 'fr', 'es', 'it', 'pt', 'de', 'pl', 'ru', 'ja', 'zh-Hans', 'zh-Hant']

async function source(url) {
  const { pathname } = new URL(url)
  const path = /\.[a-z0-9]+$/i.test(pathname) ? pathname : `${pathname.replace(/\/$/, '')}/index.html`
  return await readFile(resolve(output, `.${path}`), 'utf8')
}

test('/issues provides a static redirect to the community issue chooser without JavaScript', async () => {
  const destination = 'https://github.com/focale-editor/community/issues/new/choose'
  const dom = new JSDOM(await source(`${origin}/issues`))
  try {
    const refresh = dom.window.document.querySelector('meta[http-equiv="refresh"]')?.content
    assert.ok(refresh, 'the generated alias redirects without the Nuxt client')
    assert.equal(refresh.match(/^0;\s*url=(.+)$/i)?.[1], destination)
    assert.equal(dom.window.document.querySelector('a')?.href, destination, 'a fallback link remains available')
    assert.equal(dom.window.document.querySelector('link[rel="canonical"]')?.href, destination)
  }
  finally {
    dom.window.close()
  }
})

/** Execute the generated client bundle over its SSR HTML, with browser parsing. */
async function hydrate({ path = '/', language = 'en-US', cookie, expectedLocale = 'en', expectedPath = path, interact, fetchCatalog = () => new Response('{"releases":[]}', { headers: { 'Content-Type': 'application/json' } }) } = {}) {
  const url = `${origin}${path}`
  const messages = []
  const virtualConsole = new VirtualConsole()
  for (const level of ['warn', 'error', 'jsdomError']) {
    virtualConsole.on(level, (...values) => messages.push(values.map(String).join(' ')))
  }
  // "outside-only" disables the HTML parser's scripting flag and falsely parses
  // noscript contents as elements. Enable scripting to reproduce browser DOMs.
  // jsdom does not load external scripts here; module execution is handled below.
  const dom = new JSDOM(await source(url), { url, runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole })
  const { window } = dom
  try {
    Object.defineProperty(window.navigator, 'languages', { value: [language] })
    Object.defineProperty(window.navigator, 'language', { value: language })
    Object.defineProperty(window, 'crypto', { value: webcrypto })
    if (cookie) window.document.cookie = `focale_locale=${cookie};path=/`
    for (const name of ['Request', 'Response', 'Headers', 'AbortController', 'AbortSignal', 'TextEncoder', 'TextDecoder', 'structuredClone']) {
      window[name] = globalThis[name]
    }
    window.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} }
    window.IntersectionObserver = class { observe() {} unobserve() {} disconnect() {} }
    window.matchMedia = media => ({ matches: false, media, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} })
    window.scrollTo = () => {}
    window.HTMLElement.prototype.scrollIntoView = () => {}
    // Keep the live distribution service out of this deterministic static test.
    window.fetch = async (input) => {
      const target = new URL(typeof input === 'string' ? input : input.url, url)
      if (target.origin !== origin) {
        return await fetchCatalog()
      }
      return new Response(await source(target.href), { headers: { 'Content-Type': target.pathname.endsWith('.json') ? 'application/json' : 'text/javascript' } })
    }
    // CSS layout is outside this DOM test; unblock Vite's stylesheet preloads.
    new window.MutationObserver((records) => {
      for (const record of records) {
        for (const element of record.addedNodes) {
          if (element.tagName === 'LINK' && element.rel === 'stylesheet') element.dispatchEvent(new window.Event('load'))
        }
      }
    }).observe(window.document.head, { childList: true })

    const context = dom.getInternalVMContext()
    const imports = JSON.parse(window.document.querySelector('script[type="importmap"]')?.textContent || '{}').imports || {}
    const resolveModule = (specifier, parent) => new URL(imports[specifier] || specifier, parent).href
    const modules = new Map()
    async function moduleAt(url) {
      if (!modules.has(url)) {
        modules.set(url, source(url).then(code => new vm.SourceTextModule(code, {
          context,
          identifier: url,
          initializeImportMeta(meta) { meta.url = url },
          async importModuleDynamically(specifier, parent) {
            const child = await moduleAt(resolveModule(specifier, parent.identifier))
            if (child.status === 'unlinked') await child.link(linker)
            if (child.status === 'linked') await child.evaluate()
            return child
          },
        })))
      }
      return await modules.get(url)
    }
    async function linker(specifier, parent) {
      return await moduleAt(resolveModule(specifier, parent.identifier))
    }
    const entry = await moduleAt(window.document.querySelector('script[type="module"][src]').src)
    await entry.link(linker)
    await entry.evaluate()

    let nuxt
    const deadline = Date.now() + 5000
    while (Date.now() < deadline) {
      nuxt = window.document.getElementById('__nuxt').__vue_app__?.config.globalProperties.$nuxt
      if (nuxt && !nuxt.isHydrating && nuxt.$i18n.locale.value === expectedLocale && window.location.pathname === expectedPath) break
      await new Promise(resolve => setTimeout(resolve, 20))
    }
    // Let pending page effects run so late hydration warnings are also captured.
    await new Promise(resolve => setTimeout(resolve, 50))
    assert.ok(nuxt, 'the generated Nuxt app mounts')
    assert.equal(nuxt.isHydrating, false, 'hydration completes')
    assert.equal(nuxt.$i18n.locale.value, expectedLocale)
    assert.equal(window.location.pathname, expectedPath)
    await interact?.({ window, nuxt })
    await new Promise(resolve => setTimeout(resolve, 50))
    assert.deepEqual(messages, [], 'no hydration warnings or runtime errors')
    return {
      search: window.location.search,
      hash: window.location.hash,
      cookie: window.document.cookie,
      path: window.location.pathname,
      locale: nuxt.$i18n.locale.value,
    }
  }
  finally {
    dom.window.close()
  }
}

/** Wait for an async catalog response to become visible in the generated app. */
async function waitFor(check) {
  const deadline = Date.now() + 5000
  while (!check() && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 20))
  assert.ok(check(), 'the download state becomes visible')
}

function assertDownloadActions(document, home) {
  assert.equal(document.querySelector('input[type="email"], .newsletter-form'), null)
  assert.equal(document.querySelector('.header-cta')?.getAttribute('href'), `${home}#downloads`)
  assert.equal(document.querySelector('.hero-actions a')?.getAttribute('href'), '#downloads')
  for (const selector of ['.header-cta', '.hero-actions a']) {
    assert.ok(document.querySelector(`${selector} svg[aria-hidden="true"]`), 'download buttons include a decorative icon')
  }
  assert.ok(document.querySelector('.hero-actions a[href="#web"].p-button-link'), 'the hero links to the web section with a link-style button')
  assert.ok(document.querySelector('section#web[aria-labelledby="web-title"]'), 'the web edition has its own labelled section')
  assert.equal(document.querySelector('#downloads #web'), null, 'web and desktop have separate sections')
  assert.ok(document.getElementById('downloads').compareDocumentPosition(document.getElementById('web')) & 4, 'the web section follows downloads')
  for (const selector of ['#web', 'footer']) {
    assert.ok(document.querySelector(`${selector} a[href="https://web.focale-editor.app"]`), 'the web edition remains accessible independently of the desktop catalog')
  }
}

for (const failure of ['unreachable', 'invalid']) {
  test(`an ${failure} catalog shows a warning and a direct release link`, async () => {
    await hydrate({
      path: '/fr/', expectedLocale: 'fr',
      fetchCatalog: () => {
        if (failure === 'unreachable') throw new TypeError('Network unavailable')
        return new Response('{"releases":[{"version":"0.1.1"}]}', { headers: { 'Content-Type': 'application/json' } })
      },
      interact: async ({ window }) => {
        const document = window.document
        await waitFor(() => document.querySelector('.download-fallback-link'))
        assert.equal(document.querySelector('.download-fallback-link').href, 'https://github.com/focale-editor/get-focale/releases')
        assert.equal(document.querySelector('.download-list'), null)
        assertDownloadActions(document, '/fr')
      },
    })
  })
}

test('loading shows an informational status, then a complete release replaces it with downloads', async () => {
  let finishCatalog
  const catalogReady = new Promise(resolve => (finishCatalog = resolve))
  const version = '0.1.1'
  const filenames = {
    'windows-x64': `focale-${version}-windows-x64-setup.exe`,
    'macos-arm64': `focale-${version}-macos-arm64.dmg`,
    'macos-x64': `focale-${version}-macos-x64.dmg`,
    'linux-x64': `focale-${version}-linux-x64.zip`,
  }
  const downloads = Object.fromEntries(Object.entries(filenames).map(([target, filename]) => [target, {
    url: `https://github.com/focale-editor/get-focale/releases/download/${version}/${filename}`, platformSigned: true,
  }]))
  try {
    await hydrate({
      path: '/fr/', expectedLocale: 'fr',
      fetchCatalog: async () => {
        await catalogReady
        return new Response(JSON.stringify({ releases: [{ version, tag: version, downloads }] }), { headers: { 'Content-Type': 'application/json' } })
      },
      interact: async ({ window }) => {
        const document = window.document
        const translations = JSON.parse(await readFile(new URL('../i18n/locales/fr.json', import.meta.url), 'utf8'))
        assert.equal(document.querySelector('.download-notice p')?.textContent, translations.downloads.loading)
        assert.equal(document.querySelector('.download-notice')?.getAttribute('role'), 'status')
        assert.equal(document.querySelector('.download-fallback-link'), null, 'loading must not announce a failure')
        assertDownloadActions(document, '/fr')
        finishCatalog()
        await waitFor(() => document.querySelector('.download-list'))
        assert.equal(document.querySelector('.download-notice'), null)
        assert.equal(document.querySelector('.hero-status')?.textContent.trim(), translations.downloads.available.replace('{version}', version))
        assert.equal(document.querySelectorAll('.download-card').length, 3)
        assertDownloadActions(document, '/fr')
        for (const [target, asset] of Object.entries(downloads)) {
          if (target === 'linux-x64') continue // This download is offered inside its instructions dialog.
          assert.ok([...document.querySelectorAll('.download-option[href]')].some(link => link.href === asset.url))
        }
        assert.equal(document.querySelector('#downloads-windows a[href="https://www.microsoft.com/store/apps/9NTBHV06W242"] .option-label')?.textContent.trim(), 'Microsoft Store')
        assert.equal(document.querySelector('#downloads-linux a[href="https://snapcraft.io/focale"] .option-label')?.textContent.trim(), 'Snap')
        const macStore = document.querySelector('#downloads-macos a[href="https://apps.apple.com/app/id6819044826"]')
        assert.equal(macStore?.querySelector('.option-label')?.textContent.trim(), 'Mac App Store')
        assert.equal(macStore?.querySelector('.option-note')?.textContent.trim(), translations.downloads.storeHint.replace('{store}', 'Mac App Store'))
        assert.equal(document.querySelectorAll('.download-option-disabled, .download-option[aria-disabled="true"]').length, 0, 'published stores are actionable links')

        document.querySelector('button[aria-controls="downloads-linux"]').click()
        await waitFor(() => document.querySelector('#downloads-linux').style.display !== 'none')
        assert.equal(document.querySelector('#downloads-linux code'), null, 'installation instructions stay out of the compact menu')
        const triggers = [...document.querySelectorAll('#downloads-linux button[aria-haspopup="dialog"]')]
        const archiveTrigger = triggers.find(button => button.querySelector('.option-label')?.textContent.trim() === translations.downloads.archive.replace('{format}', 'ZIP'))
        const commandTrigger = triggers.find(button => button.querySelector('.option-label')?.textContent.trim() === translations.downloads.oneCommand)
        assert.ok(archiveTrigger)
        assert.ok(commandTrigger)

        archiveTrigger.focus()
        archiveTrigger.click()
        await waitFor(() => document.querySelector('[role="dialog"]'))
        let dialog = document.querySelector('[role="dialog"]')
        assert.equal(dialog.getAttribute('aria-modal'), 'true')
        assert.equal(document.getElementById(dialog.getAttribute('aria-labelledby'))?.textContent, translations.downloads.archiveInstructionsTitle)
        assert.equal(dialog.querySelectorAll('ol li').length, 2)
        assert.equal(dialog.querySelector('code')?.textContent, './install.sh')
        assert.equal(dialog.querySelector('a')?.href, downloads['linux-x64'].url)
        document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }))
        await waitFor(() => !document.querySelector('[role="dialog"]'))
        assert.equal(document.activeElement, archiveTrigger, 'closing restores keyboard focus to the ZIP option')

        let copiedCommand = ''
        Object.defineProperty(window.navigator, 'clipboard', {
          configurable: true,
          value: { writeText: async value => (copiedCommand = value) },
        })
        commandTrigger.focus()
        commandTrigger.click()
        await waitFor(() => document.querySelector('[role="dialog"]'))
        dialog = document.querySelector('[role="dialog"]')
        const command = 'curl -fsSL https://get.focale-editor.app/install.sh | bash'
        assert.equal(document.getElementById(dialog.getAttribute('aria-labelledby'))?.textContent, translations.downloads.oneCommand)
        assert.equal(dialog.querySelector('code')?.textContent, command)
        dialog.querySelector('.copy-command').click()
        await waitFor(() => dialog.querySelector('[role="status"]')?.textContent.trim() === translations.downloads.commandCopied)
        assert.equal(copiedCommand, command, 'the copy action writes the displayed installer command')

        window.navigator.clipboard.writeText = async () => {
          throw new Error('Clipboard blocked')
        }
        dialog.querySelector('.copy-command').click()
        await waitFor(() => dialog.querySelector('[role="status"]')?.textContent.trim() === translations.downloads.commandCopyError)
        assert.equal(dialog.querySelector('code')?.textContent, command, 'the command remains selectable after a copy error')
        dialog.querySelector(`button[aria-label="${translations.downloads.close}"]`).click()
        await waitFor(() => !document.querySelector('[role="dialog"]'))
        assert.equal(document.activeElement, commandTrigger)

        commandTrigger.click()
        await waitFor(() => document.querySelector('[role="dialog"]'))
        dialog = document.querySelector('[role="dialog"]')
        assert.equal(dialog.querySelector('[role="status"]')?.textContent.trim(), '', 'reopening clears stale clipboard feedback')
        dialog.querySelector(`button[aria-label="${translations.downloads.close}"]`).click()
        await waitFor(() => !document.querySelector('[role="dialog"]'))
      },
    })
  }
  finally {
    finishCatalog()
  }
})

for (const locale of locales) {
  const path = locale === 'en' ? '/' : `/${locale}/`
  test(`prerenders and hydrates the changelog in ${locale}`, async () => {
    const route = `${path}changelog`
    const translations = JSON.parse(await readFile(new URL(`../i18n/locales/${locale}.json`, import.meta.url), 'utf8'))
    const catalogue = JSON.parse(await source(`${origin}/changelog.json`))
    const translationsFile = new URL(`../i18n/release-notes/${locale}.json`, import.meta.url)
    const notes = await readFile(translationsFile, 'utf8').then(JSON.parse).catch((error) => {
      if (error.code === 'ENOENT') return {}
      throw error
    })
    const dom = new JSDOM(await source(`${origin}${route}`))
    try {
      const document = dom.window.document
      assert.equal(document.querySelector('h1')?.textContent.trim(), translations.changelog.title)
      assert.equal(document.querySelector('link[rel="canonical"]')?.href.replace(/\/$/, ''), `${origin}${route}`)
      assert.equal(document.querySelectorAll('.changelog-release').length, catalogue.releases.length)
      assert.ok(document.querySelector(`footer a[href="${route}"]`))
      if (!catalogue.releases.length) {
        assert.equal(document.querySelector('#changelog-empty-title')?.textContent.trim(), translations.changelog.emptyTitle)
      }
      for (const release of catalogue.releases) {
        const article = document.getElementById(`v${release.version}`)
        assert.equal(article?.querySelector('time')?.dateTime, release.date)
        assert.deepEqual([...article.querySelectorAll('.release-changes li span')].map(item => item.textContent), release.changes.map(change => notes[change.description] ?? change.description))
        assert.equal(article.querySelectorAll('script, img').length, 0, 'notes cannot inject HTML')
      }
    }
    finally {
      dom.window.close()
    }
    await hydrate({ path: route, language: 'en-US', expectedLocale: locale })
  })
  test(`hydrates ${path} in ${locale} with JavaScript enabled`, async () => {
    // A different browser preference must not change explicitly localized URLs.
    const translations = JSON.parse(await readFile(new URL(`../i18n/locales/${locale}.json`, import.meta.url), 'utf8'))
    await hydrate({
      path, language: 'en-US', expectedLocale: locale,
      interact: async ({ window }) => {
        const document = window.document
        await waitFor(() => document.querySelector('.download-fallback-link'))
        assertDownloadActions(document, locale === 'en' ? '/' : `/${locale}`)
        assert.equal(document.querySelector('.hero-actions a[href="#web"]')?.textContent.trim(), translations.webEdition.discover)
        assert.equal(document.querySelector('.web-edition-action')?.textContent.trim(), translations.webEdition.action)
        const faqRoute = `${path}docs/faq`
        for (const selector of ['.header-nav', 'footer']) {
          assert.equal(document.querySelector(`${selector} a[href="${faqRoute}"]`)?.textContent.trim(), translations.nav.faq)
        }
        const cards = [...document.querySelectorAll('.features-cell')]
        const vectorCard = cards.find(card => card.querySelector('h3')?.textContent.trim() === translations.features.items.vector.title)
        assert.ok(vectorCard, 'the vector workspace has a feature card')
        assert.notEqual(vectorCard.style.display, 'none', 'vector editing is visible before expanding the features')
        document.querySelector('.features-toggle').click()
        await waitFor(() => document.querySelector('.features-toggle')?.getAttribute('aria-expanded') === 'true')
        for (const id of ['vectorDrawing', 'vectorTypography', 'vectorResources']) {
          const card = cards.find(card => card.querySelector('h3')?.textContent.trim() === translations.features.items[id].title)
          assert.ok(card, `${id} is translated and rendered`)
          assert.notEqual(card.style.display, 'none')
        }
        const screenshots = [...document.querySelectorAll('.preview-image')]
        assert.equal(screenshots.length, 6)
        assert.ok(screenshots.at(-1).getAttribute('src').includes('06-home'), 'Home stays last')
        assert.equal(screenshots[3].alt, `${translations.preview.slides.typography.alt} — ${translations.preview.themes.dark}`)
        for (const screenshot of screenshots) {
          assert.ok(screenshot.getAttribute('src').startsWith(`/images/screenshots/${locale}/`), 'the gallery uses the translated interface')
        }
        assert.equal(document.querySelector('.download-notice p')?.textContent, translations.downloads.unavailable)
        assert.equal(document.querySelector('.download-notice')?.getAttribute('aria-live'), 'polite')
        assert.equal(document.querySelector('.download-fallback-link').textContent.trim(), translations.downloads.browseReleases)
      },
    })
  })
  test(`redirects / to the ${locale} browser locale after hydration`, async () => {
    const result = await hydrate({ language: locale, expectedLocale: locale, expectedPath: locale === 'en' ? '/' : `/${locale}` })
    assert.equal(result.cookie, '', 'automatic detection must not save a manual preference')
  })
  test(`keeps a localized download link without JavaScript (${locale})`, async () => {
    const dom = new JSDOM(await source(`${origin}${path}`))
    try {
      const link = dom.window.document.querySelector('noscript a')
      const messages = JSON.parse(await readFile(new URL(`../i18n/locales/${locale}.json`, import.meta.url), 'utf8'))
      assert.ok(link, 'download fallback is available without JavaScript')
      assert.equal(link.href, 'https://github.com/focale-editor/get-focale/releases')
      assert.equal(link.textContent, messages.downloads.title)
      assertDownloadActions(dom.window.document, locale === 'en' ? '/' : `/${locale}`)
      assert.equal(dom.window.document.querySelector('.download-notice p')?.textContent, messages.downloads.loading)
    }
    finally {
      dom.window.close()
    }
  })
}

for (const [language, script] of [['zh-CN', 'zh-Hans'], ['zh-TW', 'zh-Hant'], ['zh-Hans-HK', 'zh-Hans']]) {
  test(`redirects the ${language} browser to the ${script} site`, async () => {
    await hydrate({ language, expectedLocale: script, expectedPath: `/${script}` })
  })
}

test('the saved English choice wins over a French browser', async () => {
  await hydrate({ language: 'fr-FR', cookie: 'manual:en' })
})

for (const cookie of ['en', 'de', 'manual:xx']) {
  test(`ignores the stale preference ${cookie} in an existing French session`, async () => {
    const result = await hydrate({ language: 'fr-FR', cookie, expectedLocale: 'fr', expectedPath: '/fr' })
    assert.equal(result.cookie, '', 'the stale preference is cleared')
  })
}

test('following an explicit localized URL does not save a manual choice', async () => {
  const result = await hydrate({
    path: '/fr/', language: 'fr-FR', expectedLocale: 'fr',
    interact: async ({ nuxt }) => {
      await nuxt.runWithContext(() => nuxt.$router.push('/de/docs/faction/'))
    },
  })
  assert.equal(result.locale, 'de')
  assert.equal(result.cookie, '')
})

test('a selection in the language menu saves an explicit preference', async () => {
  const result = await hydrate({
    path: '/fr/', language: 'fr-FR', expectedLocale: 'fr',
    interact: async ({ window, nuxt }) => {
      const select = window.document.querySelector('.locale-switcher-select')
      select.dispatchEvent(new window.MouseEvent('click', { bubbles: true }))
      await new Promise(resolve => setTimeout(resolve, 20))
      const english = [...window.document.querySelectorAll('[role="option"]')].find(option => option.textContent === 'English')
      assert.ok(english, 'the language menu offers English')
      english.dispatchEvent(new window.MouseEvent('mousedown', { bubbles: true }))
      english.dispatchEvent(new window.MouseEvent('mouseup', { bubbles: true }))
      english.dispatchEvent(new window.MouseEvent('click', { bubbles: true }))
      const deadline = Date.now() + 5000
      while (Date.now() < deadline && (nuxt.$i18n.locale.value !== 'en' || window.location.pathname !== '/')) {
        await new Promise(resolve => setTimeout(resolve, 20))
      }
    },
  })
  assert.equal(result.locale, 'en')
  assert.equal(result.path, '/')
  assert.match(decodeURIComponent(result.cookie), /focale_locale=manual:en(?:;|$)/)
})

test('automatic redirection retains query parameters and anchors', async () => {
  const result = await hydrate({ path: '/?source=community#downloads', language: 'fr-FR', expectedLocale: 'fr', expectedPath: '/fr' })
  assert.equal(result.search, '?source=community')
  assert.equal(result.hash, '#downloads')
})

test('an explicit documentation route hydrates without browser redirection', async () => {
  await hydrate({ path: '/fr/docs/faction/', language: 'de-DE', expectedLocale: 'fr' })
})

for (const locale of locales) {
  test(`${locale} renders every new native preset page with a downloadable schema`, async () => {
    const prefix = locale === 'en' ? '' : `/${locale}`
    const specifications = [
      ['flevels', 'levels', 'adjustment-presets.md'],
      ['fhuesaturation', 'hueSaturation', 'adjustment-presets.md'],
      ['fselectivecolor', 'selectiveColor', 'adjustment-presets.md'],
      ['fchannelmixer', 'channelMixer', 'adjustment-presets.md'],
      ['fcontour', null, 'contour-presets.md'],
      ['fblackandwhite', 'blackAndWhite', 'adjustment-presets.md'],
      ['fcolorlookup', 'colorLookup', 'adjustment-presets.md'],
      ['fduotone', null, 'duotone-presets.md'],
      ['fcameraraw', null, 'camera-raw-presets.md'],
    ]
    for (const [extension, kind, reference] of specifications) {
      const dom = new JSDOM(await source(`${origin}${prefix}/docs/${extension}/`))
      try {
        const document = dom.window.document
        assert.ok(document.querySelector('h1')?.textContent.includes(`.${extension}`))
        const example = JSON.parse(document.querySelector('#schema pre code')?.textContent || 'null')
        assert.equal(example.version, 1)
        if (kind) {
          assert.equal(example.format, 'focale-adjustment-preset')
          assert.equal(example.kind, kind)
          if (kind === 'colorLookup') {
            assert.deepEqual(example.settings, {})
            assert.equal(example.lookupTable.values.length, example.lookupTable.size ** 3 * 3)
          }
          else assert.ok(Object.keys(example.settings).length >= 3)
        }
        else if (extension === 'fduotone') {
          assert.equal(example.format, 'focale-duotone-preset')
          assert.equal(Buffer.from(example.settings.inks[0].curve, 'base64').length, 256)
        }
        else if (extension === 'fcameraraw') {
          assert.equal(example.format, 'focale-camera-raw-preset')
          assert.equal(example.settings.whiteBalance, 'camera')
          assert.ok(Object.keys(example.settings).length >= 40)
        }
        else {
          assert.equal(example.format, 'focale-contour-presets')
          assert.equal(example.presets[0].curve[1][2], 1)
        }
        const download = document.querySelector(`a[download][href="/docs/reference/${reference}"]`)
        assert.ok(download, 'the full technical contract is downloadable')
        assert.ok((await readFile(resolve(output, `docs/reference/${reference}`), 'utf8')).includes(`.${extension}`))
      }
      finally {
        dom.window.close()
      }
    }
  })
}

test('native adjustment and contour pages hydrate and navigate in French', async () => {
  await hydrate({
    path: '/fr/docs/flevels/', language: 'de-DE', expectedLocale: 'fr',
    interact: async ({ window, nuxt }) => {
      await nuxt.runWithContext(() => nuxt.$router.push('/fr/docs/fcontour/'))
      assert.ok(window.document.querySelector('h1')?.textContent.includes('.fcontour'))
      for (const extension of ['fblackandwhite', 'fduotone', 'fcameraraw', 'fcolorlookup']) {
        await nuxt.runWithContext(() => nuxt.$router.push(`/fr/docs/${extension}/`))
        assert.ok(window.document.querySelector('h1')?.textContent.includes(`.${extension}`))
      }
    },
  })
})

for (const locale of locales) {
  test(`${locale} documents ACB, embedded style patterns and the current bounds`, async () => {
    const prefix = locale === 'en' ? '' : `/${locale}`
    for (const [page, expected] of [
      ['fstyle', ['256', 'patterns']],
      ['fswatch', ['ACB', 'ADO']],
      ['preset-formats', ['BLW', 'ADO', 'XMP', 'CUBE', '.fcameraraw', '.fcolorlookup', '.fduotone']],
      ['formats', ['.fvector', 'SVGZ', 'XCF', '.xcf.gz']],
      ['vector-guide', ['.fvector', 'SVGZ', 'PDF/X-4']],
      ['project-format', ['.fvector']],
    ]) {
      const dom = new JSDOM(await source(`${origin}${prefix}/docs/${page}/`))
      try {
        const text = dom.window.document.querySelector('main')?.textContent || ''
        for (const fragment of expected) assert.ok(text.includes(fragment), `${page} must document ${fragment}`)
      }
      finally { dom.window.close() }
    }
  })
}

for (const locale of locales) {
  test(`${locale} footer links to every social profile`, async () => {
    const prefix = locale === 'en' ? '' : `/${locale}`
    for (const page of ['', '/support']) {
      const dom = new JSDOM(await source(`${origin}${prefix}${page}/`))
      try {
        for (const href of [
          'https://www.instagram.com/pixels__in__progress/',
          'https://www.tiktok.com/@pixelsinprogress',
          'https://www.youtube.com/@pixelsinprogress',
        ]) {
          const links = [...dom.window.document.querySelectorAll(`a[href="${href}"]`)]
          assert.ok(links.length >= (page ? 2 : 1), `${prefix}${page}/ must link to ${href}`)
          for (const link of links) {
            assert.equal(link.getAttribute('rel'), 'noopener noreferrer')
            assert.ok(link.getAttribute('aria-label') || link.textContent.trim(), `${href} needs an accessible name`)
          }
        }
      }
      finally { dom.window.close() }
    }
  })
}
