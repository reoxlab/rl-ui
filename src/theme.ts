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

// rl-ui — temas claro / oscuro / sistema.
//
// Selector de tema compartido por las herramientas web de Reox Lab
// (TableRL, PlotRL, DifRL y las que vengan). Antes vivía copiado en cada
// herramienta (~50 líneas repetidas en cada `src/theme.ts`); ahora vive
// aquí, en un solo lugar, y se arregla una vez para todas.
//
// La elección del usuario se guarda en localStorage bajo la clave que pasa
// cada herramienta (por ejemplo `plotrl-theme-v1`), así cada una conserva
// SU clave y SU comportamiento. Por defecto la elección es «system», que
// sigue a `prefers-color-scheme` del sistema operativo y reacciona a
// cambios en caliente. El tema efectivo se escribe en
// `document.documentElement.dataset.theme` (`data-theme="light" | "dark"`)
// y la elección en `document.documentElement.dataset.themeChoice`
// (`data-theme-choice="system" | "light" | "dark"`).
//
// Nota sobre parámetros de URL (`?tema=`): a diferencia de Linuxtlan, las
// herramientas *RL intencionadamente NO leen `?tema=` de la URL porque varias
// utilizan parámetros de consulta para compartir ejercicios, fórmulas o
// gráficas y no existe contrato de enlaces con `?tema=`.
//
// Dos niveles de uso:
// - Funciones puras (`resolveTheme`, `isThemeChoice`, `loadThemeChoice`,
//   `saveThemeChoice`, `clearThemeChoice`, `nextThemeChoice`,
//   `formatThemeButtonLabel`): superficie sin efectos secundarios del DOM.
// - `createThemeController`: cablea todo el bloque que antes se repetía en
//   cada `main.ts` (carga tolerante a fallos, botón cíclico de 3 estados,
//   `matchMedia` con guarda de entorno, escritura de `data-theme` y
//   `data-theme-choice`) con una sola llamada.

export interface StorageLike {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem(key: string): void
}

export type ThemeChoice = 'light' | 'dark' | 'system'
export type Theme = 'light' | 'dark'

export function resolveTheme(choice: ThemeChoice, prefersDark: boolean): Theme {
  if (choice === 'dark') return 'dark'
  if (choice === 'light') return 'light'
  return prefersDark ? 'dark' : 'light'
}

export function isThemeChoice(value: string | null): value is ThemeChoice {
  return value === 'light' || value === 'dark' || value === 'system'
}

export function nextThemeChoice(choice: ThemeChoice): ThemeChoice {
  if (choice === 'system') return 'light'
  if (choice === 'light') return 'dark'
  return 'system'
}

export function formatThemeButtonLabel(
  choice: ThemeChoice,
  effectiveTheme: Theme,
): string {
  if (choice === 'light') return 'Tema claro. Cambiar a modo oscuro'
  if (choice === 'dark') return 'Tema oscuro. Cambiar a tema del sistema'
  const now = effectiveTheme === 'dark' ? 'oscuro' : 'claro'
  return `Tema del sistema (ahora ${now}). Fijar modo claro`
}

export function loadThemeChoice(storage: StorageLike, storageKey: string): ThemeChoice {
  try {
    const raw = storage.getItem(storageKey)
    if (isThemeChoice(raw)) return raw
  } catch {
    // Almacenamiento bloqueado o inaccesible: fallback seguro a «system».
  }
  return 'system'
}

export function saveThemeChoice(
  storage: StorageLike,
  choice: ThemeChoice,
  storageKey: string,
): void {
  try {
    storage.setItem(storageKey, choice)
  } catch {
    // Cuota excedida o almacenamiento bloqueado: no impedir el cambio visual.
  }
}

export function clearThemeChoice(storage: StorageLike, storageKey: string): void {
  try {
    storage.removeItem(storageKey)
  } catch {
    // Ignorar errores si el almacenamiento está bloqueado.
  }
}

export interface ThemeControllerOptions {
  /** Clave de localStorage propia de la herramienta, p. ej. `difrl-theme-v1`. */
  storageKey: string
  /** Almacenamiento; por defecto `window.localStorage` (con fallback en memoria si falla). */
  storage?: StorageLike | null
  /** Botón cíclico `#theme-toggle` de 3 estados (sistema → claro → oscuro → sistema). */
  button?: HTMLButtonElement | null
  /**
   * @deprecated Sustituido por `button`. Ninguna herramienta *RL nueva o
   * actualizada debe pasarlo.
   */
  select?: HTMLSelectElement | null
  /** Se llama cada vez que se aplica el tema (también al iniciar). */
  onThemeChange?: (theme: Theme, choice: ThemeChoice) => void
}

export interface ThemeController {
  /** Elección guardada del usuario (`light`, `dark` o `system`). */
  getChoice(): ThemeChoice
  /** Tema efectivo (`light` o `dark`) según la elección y el sistema. */
  getTheme(): Theme
  /** Guarda la elección, la aplica y sincroniza el botón (o select heredado). */
  setChoice(choice: ThemeChoice): void
  /** Reaplica el tema efectivo y sincroniza atributos del DOM y controles. */
  apply(): void
  /** Quita los listeners del botón, del select heredado y de `matchMedia`. */
  dispose(): void
}

export function createThemeController(options: ThemeControllerOptions): ThemeController {
  const storage = options.storage ?? defaultStorage()
  const button = options.button ?? null
  const select = options.select ?? null
  let choice = loadThemeChoice(storage, options.storageKey)
  const mediaQuery = defaultMediaQuery()

  function prefersDark(): boolean {
    return mediaQuery ? mediaQuery.matches : false
  }

  function apply(): void {
    const theme = resolveTheme(choice, prefersDark())
    if (typeof document !== 'undefined') {
      document.documentElement.dataset.theme = theme
      document.documentElement.dataset.themeChoice = choice
    }
    if (button) {
      const label = formatThemeButtonLabel(choice, theme)
      button.setAttribute('aria-label', label)
      button.setAttribute('title', label)
    }
    if (select) select.value = choice
    options.onThemeChange?.(theme, choice)
  }

  function setChoice(next: ThemeChoice): void {
    if (!isThemeChoice(next)) return
    choice = next
    saveThemeChoice(storage, choice, options.storageKey)
    apply()
  }

  function onButtonClick(): void {
    setChoice(nextThemeChoice(choice))
  }

  function onSelectChange(): void {
    if (!select) return
    setChoice(select.value as ThemeChoice)
  }

  function onMediaChange(): void {
    if (choice === 'system') apply()
  }

  if (button) button.addEventListener('click', onButtonClick)
  if (select) select.addEventListener('change', onSelectChange)
  if (mediaQuery) mediaQuery.addEventListener('change', onMediaChange)
  apply()

  return {
    getChoice: () => choice,
    getTheme: () => resolveTheme(choice, prefersDark()),
    setChoice,
    apply,
    dispose: () => {
      if (button) button.removeEventListener('click', onButtonClick)
      if (select) select.removeEventListener('change', onSelectChange)
      if (mediaQuery) mediaQuery.removeEventListener('change', onMediaChange)
    },
  }
}

function createMemoryStorage(): StorageLike {
  const map = new Map<string, string>()
  return {
    getItem(key: string): string | null {
      return map.get(key) ?? null
    },
    setItem(key: string, value: string): void {
      map.set(key, value)
    },
    removeItem(key: string): void {
      map.delete(key)
    },
  }
}

function defaultStorage(): StorageLike {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage
    }
  } catch {
    // Si acceder a window.localStorage lanza SecurityError, usar fallback en memoria.
  }
  return createMemoryStorage()
}

function defaultMediaQuery(): MediaQueryList | null {
  try {
    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      return window.matchMedia('(prefers-color-scheme: dark)')
    }
  } catch {
    return null
  }
  return null
}
