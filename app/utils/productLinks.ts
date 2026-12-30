/** Public entry point for the current browser edition. */
export const FOCALE_WEB_URL = 'https://web.focale-editor.app'

/** Public origins of the online tools, keyed by their translation namespace. */
const onlineTools = {
  converter: 'https://convert.focale-editor.app',
  compressor: 'https://compress.focale-editor.app',
  booklet: 'https://booklet.focale-editor.app',
} as const

export type OnlineTool = keyof typeof onlineTools

/**
 * Localized address of an online tool, or of one of its pages.
 *
 * The tools share this site's locale codes. Their root follows the browser
 * language, so English needs an explicit choice there.
 */
export function onlineToolUrl(tool: OnlineTool, locale: string, page?: string): string {
  const root = locale === 'en' ? onlineTools[tool] : `${onlineTools[tool]}/${locale}`
  if (page) {
    return `${root}/${page}/`
  }
  return locale === 'en' ? `${root}/?lang=en` : `${root}/`
}
