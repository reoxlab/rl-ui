// Copyright (C) 2026 Francisco Peña Gallardo (Reox Lab)
//
// This file is part of rl-ui.
//
// rl-ui is free software: you can redistribute it and/or modify
// it under the terms of the GNU General Public License as published by
// the Free Software Foundation, either version 3 of the License, or
// (at your option) any later version.
//
// rl-ui is distributed in the hope that it will be useful,
// but WITHOUT ANY WARRANTY; without even the implied warranty of
// MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
// GNU General Public License for more details.
//
// You should have received a copy of the GNU General Public License
// along with rl-ui. If not, see <https://www.gnu.org/licenses/>.

// Pruebas del selector de tema. Sin framework: node:assert.
// Se ejecuta con esbuild + node (ver `npm test`).

import assert from 'node:assert/strict'
import {
  clearThemeChoice,
  createThemeController,
  formatThemeButtonLabel,
  isThemeChoice,
  loadThemeChoice,
  nextThemeChoice,
  resolveTheme,
  saveThemeChoice,
  type StorageLike,
  type Theme,
  type ThemeChoice,
} from '../src/index.js'

class MemoryStorage implements StorageLike {
  private map = new Map<string, string>()
  getItem(key: string): string | null {
    return this.map.get(key) ?? null
  }
  setItem(key: string, value: string): void {
    this.map.set(key, value)
  }
  removeItem(key: string): void {
    this.map.delete(key)
  }
}

class ThrowingStorage implements StorageLike {
  getItem(_key: string): string | null {
    throw new Error('SecurityError: storage blocked')
  }
  setItem(_key: string, _value: string): void {
    throw new Error('QuotaExceededError: storage full')
  }
  removeItem(_key: string): void {
    throw new Error('SecurityError: storage blocked')
  }
}

function createButtonStub() {
  const attrs = new Map<string, string>()
  const listeners: Array<() => void> = []
  const stub = {
    getAttribute: (name: string) => attrs.get(name) ?? null,
    setAttribute: (name: string, value: string) => {
      attrs.set(name, value)
    },
    addEventListener: (type: string, fn: () => void) => {
      if (type === 'click') listeners.push(fn)
    },
    removeEventListener: (type: string, fn: () => void) => {
      if (type !== 'click') return
      const i = listeners.indexOf(fn)
      if (i >= 0) listeners.splice(i, 1)
    },
  } as unknown as HTMLButtonElement
  return {
    stub,
    attrs,
    listeners,
    click: () => {
      for (const fn of [...listeners]) fn()
    },
  }
}

function createMediaQueryStub(initialMatches: boolean) {
  const listeners: Array<() => void> = []
  const stub = {
    matches: initialMatches,
    addEventListener: (type: string, fn: () => void) => {
      if (type === 'change') listeners.push(fn)
    },
    removeEventListener: (type: string, fn: () => void) => {
      if (type !== 'change') return
      const i = listeners.indexOf(fn)
      if (i >= 0) listeners.splice(i, 1)
    },
  }
  return {
    stub,
    listeners,
    fireChange: (nextMatches: boolean) => {
      stub.matches = nextMatches
      for (const fn of [...listeners]) fn()
    },
  }
}

function installGlobals(
  dataset: Record<string, string>,
  windowObj: Record<string, unknown>,
) {
  ;(globalThis as unknown as { document: unknown }).document = {
    documentElement: { dataset },
  }
  ;(globalThis as unknown as { window: unknown }).window = windowObj
}

// -- 1. Funciones puras ------------------------------------------------------

assert.equal(resolveTheme('dark', false), 'dark')
assert.equal(resolveTheme('dark', true), 'dark')
assert.equal(resolveTheme('light', true), 'light')
assert.equal(resolveTheme('light', false), 'light')
assert.equal(resolveTheme('system', true), 'dark')
assert.equal(resolveTheme('system', false), 'light')

assert.equal(isThemeChoice('light'), true)
assert.equal(isThemeChoice('dark'), true)
assert.equal(isThemeChoice('system'), true)
assert.equal(isThemeChoice('sepia'), false)
assert.equal(isThemeChoice(null), false)

assert.equal(nextThemeChoice('system'), 'light')
assert.equal(nextThemeChoice('light'), 'dark')
assert.equal(nextThemeChoice('dark'), 'system')

assert.equal(
  formatThemeButtonLabel('system', 'light'),
  'Tema del sistema (ahora claro). Fijar modo claro',
)
assert.equal(
  formatThemeButtonLabel('system', 'dark'),
  'Tema del sistema (ahora oscuro). Fijar modo claro',
)
assert.equal(
  formatThemeButtonLabel('light', 'light'),
  'Tema claro. Cambiar a modo oscuro',
)
assert.equal(
  formatThemeButtonLabel('dark', 'dark'),
  'Tema oscuro. Cambiar a tema del sistema',
)

const storage = new MemoryStorage()
const KEY = 'prueba-theme-v1'

// Sin nada guardado, la elección es «system».
assert.equal(loadThemeChoice(storage, KEY), 'system')

saveThemeChoice(storage, 'dark', KEY)
assert.equal(loadThemeChoice(storage, KEY), 'dark')
assert.equal(storage.getItem(KEY), 'dark')

// Un valor guardado inválido se trata como «system», sin romper nada.
storage.setItem(KEY, 'sepia')
assert.equal(loadThemeChoice(storage, KEY), 'system')

clearThemeChoice(storage, KEY)
assert.equal(storage.getItem(KEY), null)
assert.equal(loadThemeChoice(storage, KEY), 'system')

// Dos herramientas con claves distintas no se pisan.
saveThemeChoice(storage, 'dark', 'herramienta-a-theme-v1')
saveThemeChoice(storage, 'light', 'herramienta-b-theme-v1')
assert.equal(loadThemeChoice(storage, 'herramienta-a-theme-v1'), 'dark')
assert.equal(loadThemeChoice(storage, 'herramienta-b-theme-v1'), 'light')

// StorageLike con excepciones en getItem / setItem / removeItem no rompe nada.
const brokenStorage = new ThrowingStorage()
assert.equal(loadThemeChoice(brokenStorage, KEY), 'system')
assert.doesNotThrow(() => saveThemeChoice(brokenStorage, 'dark', KEY))
assert.doesNotThrow(() => clearThemeChoice(brokenStorage, KEY))

// -- 2. Estado inicial y sincronización en apply() inicial -------------------

{
  const dataset: Record<string, string> = {}
  const mq = createMediaQueryStub(false)
  const btn = createButtonStub()
  const winStorage = new MemoryStorage()
  installGlobals(dataset, { localStorage: winStorage, matchMedia: () => mq.stub })

  const seen: Array<{ theme: Theme; choice: ThemeChoice }> = []
  const ctrl = createThemeController({
    storageKey: 'cronrl-theme-v1',
    button: btn.stub,
    onThemeChange: (theme, choice) => seen.push({ theme, choice }),
  })

  assert.equal(ctrl.getChoice(), 'system')
  assert.equal(ctrl.getTheme(), 'light')
  assert.equal(dataset['theme'], 'light')
  assert.equal(dataset['themeChoice'], 'system')
  assert.equal(
    btn.attrs.get('aria-label'),
    'Tema del sistema (ahora claro). Fijar modo claro',
  )
  assert.equal(
    btn.attrs.get('title'),
    'Tema del sistema (ahora claro). Fijar modo claro',
  )
  assert.equal(btn.attrs.has('aria-pressed'), false)
  assert.deepEqual(seen, [{ theme: 'light', choice: 'system' }])
  ctrl.dispose()
}

{
  const dataset: Record<string, string> = {}
  const mq = createMediaQueryStub(true)
  const btn = createButtonStub()
  const winStorage = new MemoryStorage()
  installGlobals(dataset, { localStorage: winStorage, matchMedia: () => mq.stub })

  const seen: Array<{ theme: Theme; choice: ThemeChoice }> = []
  const ctrl = createThemeController({
    storageKey: 'cronrl-theme-v1',
    button: btn.stub,
    onThemeChange: (theme, choice) => seen.push({ theme, choice }),
  })

  assert.equal(ctrl.getChoice(), 'system')
  assert.equal(ctrl.getTheme(), 'dark')
  assert.equal(dataset['theme'], 'dark')
  assert.equal(dataset['themeChoice'], 'system')
  assert.equal(
    btn.attrs.get('aria-label'),
    'Tema del sistema (ahora oscuro). Fijar modo claro',
  )
  assert.equal(
    btn.attrs.get('title'),
    'Tema del sistema (ahora oscuro). Fijar modo claro',
  )
  assert.deepEqual(seen, [{ theme: 'dark', choice: 'system' }])
  ctrl.dispose()
}

// -- 3. Ciclo completo de 3 clics y persistencia por estado ------------------

{
  const dataset: Record<string, string> = {}
  const mq = createMediaQueryStub(true)
  const btn = createButtonStub()
  const winStorage = new MemoryStorage()
  installGlobals(dataset, { localStorage: winStorage, matchMedia: () => mq.stub })

  const seen: Array<{ theme: Theme; choice: ThemeChoice }> = []
  const ctrl = createThemeController({
    storageKey: 'difrl-theme-v1',
    button: btn.stub,
    onThemeChange: (theme, choice) => seen.push({ theme, choice }),
  })

  // Invocación inicial en apply() del constructor.
  assert.equal(seen.length, 1)
  assert.deepEqual(seen[0], { theme: 'dark', choice: 'system' })

  // Clic 1: system -> light
  btn.click()
  assert.equal(ctrl.getChoice(), 'light')
  assert.equal(ctrl.getTheme(), 'light')
  assert.equal(winStorage.getItem('difrl-theme-v1'), 'light')
  assert.equal(dataset['theme'], 'light')
  assert.equal(dataset['themeChoice'], 'light')
  assert.equal(btn.attrs.get('aria-label'), 'Tema claro. Cambiar a modo oscuro')
  assert.equal(btn.attrs.get('title'), 'Tema claro. Cambiar a modo oscuro')
  assert.deepEqual(seen[1], { theme: 'light', choice: 'light' })

  // Clic 2: light -> dark
  btn.click()
  assert.equal(ctrl.getChoice(), 'dark')
  assert.equal(ctrl.getTheme(), 'dark')
  assert.equal(winStorage.getItem('difrl-theme-v1'), 'dark')
  assert.equal(dataset['theme'], 'dark')
  assert.equal(dataset['themeChoice'], 'dark')
  assert.equal(btn.attrs.get('aria-label'), 'Tema oscuro. Cambiar a tema del sistema')
  assert.equal(btn.attrs.get('title'), 'Tema oscuro. Cambiar a tema del sistema')
  assert.deepEqual(seen[2], { theme: 'dark', choice: 'dark' })

  // Clic 3: dark -> system (con prefersDark = true)
  btn.click()
  assert.equal(ctrl.getChoice(), 'system')
  assert.equal(ctrl.getTheme(), 'dark')
  assert.equal(winStorage.getItem('difrl-theme-v1'), 'system')
  assert.equal(dataset['theme'], 'dark')
  assert.equal(dataset['themeChoice'], 'system')
  assert.equal(
    btn.attrs.get('aria-label'),
    'Tema del sistema (ahora oscuro). Fijar modo claro',
  )
  assert.equal(
    btn.attrs.get('title'),
    'Tema del sistema (ahora oscuro). Fijar modo claro',
  )
  assert.deepEqual(seen[3], { theme: 'dark', choice: 'system' })

  // Total: 1 inicial + 3 clics = 4 invocaciones.
  assert.equal(seen.length, 4)

  // apply() explícito vuelve a sincronizar DOM, botón e invoca onThemeChange.
  dataset['theme'] = ''
  btn.attrs.delete('aria-label')
  ctrl.apply()
  assert.equal(dataset['theme'], 'dark')
  assert.equal(dataset['themeChoice'], 'system')
  assert.equal(
    btn.attrs.get('aria-label'),
    'Tema del sistema (ahora oscuro). Fijar modo claro',
  )
  assert.equal(seen.length, 5)
  assert.deepEqual(seen[4], { theme: 'dark', choice: 'system' })

  ctrl.dispose()
}

// -- 4. Seguimiento en vivo del sistema operativo ----------------------------

{
  const dataset: Record<string, string> = {}
  const mq = createMediaQueryStub(false)
  const btn = createButtonStub()
  const winStorage = new MemoryStorage()
  installGlobals(dataset, { localStorage: winStorage, matchMedia: () => mq.stub })

  const seen: Array<{ theme: Theme; choice: ThemeChoice }> = []
  const ctrl = createThemeController({
    storageKey: 'qrrl-theme-v1',
    button: btn.stub,
    onThemeChange: (theme, choice) => seen.push({ theme, choice }),
  })

  // En «system», cambiar SO de claro a oscuro actualiza todo en caliente.
  mq.fireChange(true)
  assert.equal(ctrl.getTheme(), 'dark')
  assert.equal(dataset['theme'], 'dark')
  assert.equal(dataset['themeChoice'], 'system')
  assert.equal(
    btn.attrs.get('aria-label'),
    'Tema del sistema (ahora oscuro). Fijar modo claro',
  )
  assert.equal(
    btn.attrs.get('title'),
    'Tema del sistema (ahora oscuro). Fijar modo claro',
  )
  assert.equal(seen.length, 2)
  assert.deepEqual(seen[1], { theme: 'dark', choice: 'system' })

  // En «light» o «dark», el cambio del SO no mueve nada ni dispara onThemeChange.
  ctrl.setChoice('light')
  const countAfterLight = seen.length
  mq.fireChange(false)
  mq.fireChange(true)
  assert.equal(dataset['theme'], 'light')
  assert.equal(btn.attrs.get('aria-label'), 'Tema claro. Cambiar a modo oscuro')
  assert.equal(seen.length, countAfterLight)

  ctrl.setChoice('dark')
  const countAfterDark = seen.length
  mq.fireChange(false)
  assert.equal(dataset['theme'], 'dark')
  assert.equal(btn.attrs.get('aria-label'), 'Tema oscuro. Cambiar a tema del sistema')
  assert.equal(seen.length, countAfterDark)

  ctrl.dispose()
}

// -- 5. Valor inválido, StorageLike con errores y matchMedia ausente ---------

{
  for (const garbage of ['sepia', 'basura']) {
    const dataset: Record<string, string> = {}
    const mq = createMediaQueryStub(true)
    const btn = createButtonStub()
    const winStorage = new MemoryStorage()
    winStorage.setItem('bibrl-theme-v1', garbage)
    installGlobals(dataset, { localStorage: winStorage, matchMedia: () => mq.stub })

    const ctrl = createThemeController({
      storageKey: 'bibrl-theme-v1',
      button: btn.stub,
    })
    assert.equal(ctrl.getChoice(), 'system')
    assert.equal(ctrl.getTheme(), 'dark')
    assert.equal(dataset['themeChoice'], 'system')
    assert.equal(
      btn.attrs.get('aria-label'),
      'Tema del sistema (ahora oscuro). Fijar modo claro',
    )
    ctrl.dispose()
  }
}

// StorageLike que lanza excepción en getItem y setItem: no rompe arranque ni setChoice.
{
  const dataset: Record<string, string> = {}
  const mq = createMediaQueryStub(false)
  const btn = createButtonStub()
  installGlobals(dataset, { matchMedia: () => mq.stub })

  const seen: Array<{ theme: Theme; choice: ThemeChoice }> = []
  const ctrl = createThemeController({
    storageKey: 'rayorl-theme-v1',
    storage: new ThrowingStorage(),
    button: btn.stub,
    onThemeChange: (theme, choice) => seen.push({ theme, choice }),
  })

  assert.equal(ctrl.getChoice(), 'system')
  assert.equal(dataset['theme'], 'light')
  assert.equal(dataset['themeChoice'], 'system')
  assert.equal(seen.length, 1)

  // Al hacer clic, setItem lanza pero apply() se ejecuta igualmente.
  btn.click()
  assert.equal(ctrl.getChoice(), 'light')
  assert.equal(dataset['theme'], 'light')
  assert.equal(dataset['themeChoice'], 'light')
  assert.equal(seen.length, 2)

  btn.click()
  assert.equal(ctrl.getChoice(), 'dark')
  assert.equal(dataset['theme'], 'dark')
  assert.equal(dataset['themeChoice'], 'dark')
  assert.equal(seen.length, 3)

  ctrl.dispose()
}

// Acceso a window.localStorage bloqueado (SecurityError): fallback en memoria.
{
  const dataset: Record<string, string> = {}
  const mq = createMediaQueryStub(false)
  const btn = createButtonStub()
  const blockedWindow: Record<string, unknown> = {
    matchMedia: () => mq.stub,
  }
  Object.defineProperty(blockedWindow, 'localStorage', {
    get() {
      throw new Error('SecurityError: access denied')
    },
  })
  installGlobals(dataset, blockedWindow)

  const ctrl = createThemeController({
    storageKey: 'tirorl-theme-v1',
    button: btn.stub,
  })
  assert.equal(ctrl.getChoice(), 'system')
  assert.equal(dataset['theme'], 'light')
  btn.click()
  assert.equal(ctrl.getChoice(), 'light')
  assert.equal(dataset['themeChoice'], 'light')
  ctrl.dispose()
}

// window.matchMedia ausente: fallback seguro a claro ('light').
{
  const dataset: Record<string, string> = {}
  const btn = createButtonStub()
  const winStorage = new MemoryStorage()
  installGlobals(dataset, { localStorage: winStorage })

  const ctrl = createThemeController({
    storageKey: 'integralrl-theme-v1',
    button: btn.stub,
  })
  assert.equal(ctrl.getChoice(), 'system')
  assert.equal(ctrl.getTheme(), 'light')
  assert.equal(dataset['theme'], 'light')
  assert.equal(dataset['themeChoice'], 'system')
  assert.equal(
    btn.attrs.get('aria-label'),
    'Tema del sistema (ahora claro). Fijar modo claro',
  )
  btn.click()
  assert.equal(ctrl.getChoice(), 'light')
  btn.click()
  assert.equal(ctrl.getChoice(), 'dark')
  assert.equal(ctrl.getTheme(), 'dark')
  ctrl.dispose()
}

// -- 6. dispose() ------------------------------------------------------------

{
  const dataset: Record<string, string> = {}
  const mq = createMediaQueryStub(false)
  const btn = createButtonStub()
  const winStorage = new MemoryStorage()
  installGlobals(dataset, { localStorage: winStorage, matchMedia: () => mq.stub })

  const seen: Array<{ theme: Theme; choice: ThemeChoice }> = []
  const ctrl = createThemeController({
    storageKey: 'linealalrl-theme-v1',
    button: btn.stub,
    onThemeChange: (theme, choice) => seen.push({ theme, choice }),
  })

  assert.equal(btn.listeners.length, 1)
  assert.equal(mq.listeners.length, 1)
  const seenBefore = seen.length

  ctrl.dispose()
  assert.equal(btn.listeners.length, 0)
  assert.equal(mq.listeners.length, 0)

  btn.click()
  mq.fireChange(true)
  assert.equal(ctrl.getChoice(), 'system')
  assert.equal(winStorage.getItem('linealalrl-theme-v1'), null)
  assert.equal(dataset['theme'], 'light')
  assert.equal(dataset['themeChoice'], 'system')
  assert.equal(seen.length, seenBefore)
}

// -- 7. Compatibilidad heredada con select (@deprecated) ---------------------

{
  const dataset: Record<string, string> = {}
  const mq = createMediaQueryStub(false)
  const selectListeners: Array<() => void> = []
  const selectStub = {
    value: 'system',
    addEventListener: (_type: string, fn: () => void) => {
      selectListeners.push(fn)
    },
    removeEventListener: (_type: string, fn: () => void) => {
      const i = selectListeners.indexOf(fn)
      if (i >= 0) selectListeners.splice(i, 1)
    },
  } as unknown as HTMLSelectElement
  const winStorage = new MemoryStorage()
  installGlobals(dataset, { localStorage: winStorage, matchMedia: () => mq.stub })

  const ctrl = createThemeController({
    storageKey: 'legacy-theme-v1',
    select: selectStub,
  })
  assert.equal(selectStub.value, 'system')
  selectStub.value = 'dark'
  selectListeners.forEach((fn) => fn())
  assert.equal(ctrl.getChoice(), 'dark')
  assert.equal(dataset['theme'], 'dark')
  assert.equal(dataset['themeChoice'], 'dark')
  ctrl.dispose()
  assert.equal(selectListeners.length, 0)
}

console.log('test-theme: OK')
