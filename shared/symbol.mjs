export const indexes = ['sh000001', 'sz399001', 'sz399006', 'sh000300', 'hkHSI', 'us.DJI', 'us.IXIC']
export function norm(s) {
  const v = s.trim().toUpperCase()
  if (/^\d{6}$/.test(v)) return (/^[569]/.test(v) ? 'sh' : 'sz') + v
  if (/^\d{4,5}$/.test(v)) return 'hk' + v.padStart(5, '0')
  if (/^(SH|SZ|BJ)\d{6}$|^HK(\d{5}|HSI)$|^US\.[A-Z]{3,6}$/.test(v))
    return v.slice(0, 2).toLowerCase() + v.slice(2)
  if (/^F\d{6}$/.test(v)) return v.toLowerCase()
  if (/^us[A-Z.]{1,10}$/.test(s.trim()) || /^US:[A-Z.]{1,10}$/.test(v))
    return 'us' + v.slice(2).replace(':', '')
  if (/^[A-Z]{1,6}(\.[A-Z])?$/.test(v)) return 'us' + v
  return ''
}
export const ticker = (s) => (s.startsWith('f') ? s.slice(1) : s.slice(2))
export const currency = (s) => (s.startsWith('hk') ? 'HKD' : s.startsWith('us') ? 'USD' : 'CNY')
