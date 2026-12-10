/** Resolves Chinese script from an explicit tag or its customary regional script. */
export function chineseScript(tag: string): 'zh-Hans' | 'zh-Hant' {
  try {
    return new Intl.Locale(tag).maximize().script === 'Hant' ? 'zh-Hant' : 'zh-Hans'
  }
  catch {
    return 'zh-Hans'
  }
}
