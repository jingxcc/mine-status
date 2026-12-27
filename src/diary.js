export const weekday = ['日', '一', '二', '三', '四', '五', '六']
export const levels = ['無尿意', '輕微', '明顯', '急迫']
export const labels = { urine: '排尿', water: '喝水', wake: '起床', sleep: '睡覺' }
export const amounts = ['少', '中', '多']
const pad = n => String(n).padStart(2, '0')

export function createEntryId(source = globalThis.crypto) {
  if (typeof source.randomUUID === 'function') return source.randomUUID()

  // Safari exposes getRandomValues but not randomUUID over LAN HTTP.
  const bytes = source.getRandomValues(new Uint8Array(16))
  bytes[6] = (bytes[6] & 0x0f) | 0x40
  bytes[8] = (bytes[8] & 0x3f) | 0x80
  const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-')
}

export function localDate(now = new Date()) {
  return [now.getFullYear(), pad(now.getMonth() + 1), pad(now.getDate())].join('-')
}

export function localTime(now = new Date()) {
  return pad(now.getHours()) + ':' + pad(now.getMinutes())
}

export function dayAt(date, offset = 0) {
  const day = new Date(date + 'T12:00:00')
  day.setDate(day.getDate() + offset)
  return day
}

export const addDays = (date, offset) => localDate(dayAt(date, offset))

export function weekOf(date, firstDay = 1) {
  const shift = (dayAt(date).getDay() + 7 - firstDay) % 7
  return Array.from({ length: 7 }, (_, i) => addDays(date, i - shift))
}

// The original diary stored only urination records, without a type field.
const typeOf = entry => entry.type === undefined ? 'urine' : entry.type
export const isUrine = entry => typeOf(entry) === 'urine'

export function summary(entries, volumeEntries) {
  const urine = entries.filter(isUrine)
  const recorded = (volumeEntries ?? urine).filter(e => e.volume !== null)
  const estimated = recorded.filter(e => e.estimate).length
  const water = entries.filter(e => e.type === 'water')
  const total = items => items.length ? items.reduce((sum, item) => sum + item.volume, 0) : null
  const latest = items => items.reduce((last, item) =>
    !last || item.date + item.time > last.date + last.time ? item : last, null)?.time ?? ''
  return {
    count: urine.length,
    measured: recorded.length - estimated,
    estimated,
    total: total(recorded),
    latest: latest(urine),
    water: total(water),
    wake: latest(entries.filter(e => e.type === 'wake')),
    sleep: latest(entries.filter(e => e.type === 'sleep'))
  }
}

export function validEntry(entry, { allowLegacyVolume = false } = {}) {
  if (typeof entry?.id !== 'string' || typeof entry.note !== 'string'
      || !/^\d{4}-\d{2}-\d{2}$/.test(entry.date) || addDays(entry.date, 0) !== entry.date
      || !/^([01]\d|2[0-3]):[0-5]\d$/.test(entry.time)) return false
  const type = typeOf(entry)
  const positiveVolume = Number.isSafeInteger(entry.volume) && entry.volume > 0
  if (entry.estimate !== undefined && (type !== 'urine' || !amounts.includes(entry.estimate)
      || !positiveVolume)) return false
  if (type === 'urine') {
    const legacyVolume = allowLegacyVolume && (entry.volume === null || entry.volume === 0)
    return (positiveVolume || legacyVolume) && (entry.urge === '' || levels.includes(entry.urge))
  }
  if (entry.urge !== '') return false
  if (type === 'water') return positiveVolume
  return (type === 'wake' || type === 'sleep') && entry.volume === null
}

// These records have only scalar fields. Key order can change on legacy reads.
export function sameEntry(current, original) {
  return !!current && Object.keys(current).length === Object.keys(original).length
    && Object.keys(original).every(key => current[key] === original[key])
}

export function readDiary(raw) {
  if (raw === null) return []
  const entries = JSON.parse(raw)
  // Older diaries allowed blank or zero measurements. Enforce positive volumes on edit.
  if (!Array.isArray(entries) || !entries.every(entry => validEntry(entry, { allowLegacyVolume: true }))) {
    throw new Error('日誌格式錯誤')
  }
  return entries.map(entry => ({ type: typeOf(entry), ...entry }))
}
