/** Public entry point for the current browser edition. */
export const FOCALE_WEB_URL = 'https://web.focale-editor.app'

/** Public origin of the file converter. */
const FOCALE_CONVERT_URL = 'https://convert.focale-editor.app'

/**
 * Localized address of the converter, or of one of its conversions.
 *
 * Both sites share their locale codes. The converter's root follows the browser
 * language, so English needs an explicit choice there.
 */
export function focaleConvertUrl(locale: string, conversion?: string): string {
  const root = locale === 'en' ? FOCALE_CONVERT_URL : `${FOCALE_CONVERT_URL}/${locale}`
  if (conversion) {
    return `${root}/${conversion}/`
  }
  return locale === 'en' ? `${root}/?lang=en` : `${root}/`
}
