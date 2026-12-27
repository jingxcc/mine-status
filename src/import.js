import { parse } from 'csv-parse/browser/esm/sync'
import { amounts, labels, localDate, localTime, addDays, validEntry } from './diary.js'
import { conflictMessage, isRoutine, routineConflicts } from './schedule.js'

const text = cell => String(cell ?? '').trim()
const normalized = cell => text(cell).normalize('NFKC')
const pad = n => String(n).padStart(2, '0')
const fieldName = value => normalized(value).replace(/\s|\((?:ml|cc|毫升)\)/gi, '')
const datePattern = /^(?:(\d{4})[./年-])?(\d{1,2})[./月-](\d{1,2})日?$/

export function parseText(value) {
  const header = value.split(/[\r\n]/).find(line => line.trim())
  const delimiter = header?.includes('\t') ? '\t' : ','
  try {
    return parse(value, { delimiter, bom: true, relax_column_count: true, skip_empty_lines: false })
  } catch (error) {
    throw new Error('第 ' + (error.lines ?? '?') + ' 列無法讀取，請確認引號與分隔符號。')
  }
}

export const fields = {
  date: '日期', time: '時間', type: '類型', urine: '實測排尿量', water: '喝水量',
  urge: '尿意程度', note: '備註', estimate: '體感量', approx: '估算排尿量', volume: '容量'
}
const aliases = new Map(Object.entries(fields).map(([key, name]) => [name, key]))
for (const [name, key] of Object.entries({
  排尿: 'urine', 排尿量: 'urine', 尿量: 'urine', 喝水: 'water', 飲水: 'water', 飲水量: 'water',
  項目: 'type', 種類: 'type', 尿意: 'urge', 說明: 'note', 數量: 'volume'
})) aliases.set(name, key)
export const identify = cell => aliases.get(fieldName(cell)) ?? ''

function dateValue(cell, year) {
  if (cell instanceof Date) return cell.toISOString().slice(0, 10)
  const parts = normalized(cell).match(datePattern)
  if (!parts) throw new Error('日期請填年/月/日或月/日')
  const date = [parts[1] ?? year, pad(parts[2]), pad(parts[3])].join('-')
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || addDays(date, 0) !== date) throw new Error('日期或年份無效')
  return date
}

function timeValue(cell) {
  if (cell instanceof Date) return cell.toISOString().slice(11, 16)
  if (/^\d{1,2}$/.test(normalized(cell))) return timeValue(normalized(cell) + ':00')
  if (typeof cell === 'number' && cell >= 0 && cell < 1) {
    return new Date(Math.round(cell * 86400) * 1000).toISOString().slice(11,16)
  }
  const match = normalized(cell).match(/^(上午|下午|am|pm)?\s*(\d{1,2}):(\d{2})(?::[0-5]\d)?\s*(am|pm)?$/i)
  if (!match) throw new Error('時間請填時:分，例如 08:30')
  const period = (match[1] || match[4])?.toLowerCase()
  let hour = Number(match[2])
  if (hour > 23 || +match[3] > 59 || (period && (hour < 1 || hour > 12))) throw new Error('時間超出範圍')
  if (period) hour = hour % 12 + (['下午', 'pm'].includes(period) ? 12 : 0)
  return pad(hour) + ':' + match[3]
}

function volumeValue(cell) {
  if (!text(cell)) return null
  const value = normalized(cell).replace(/\s*(?:ml|cc|毫升)$/i, '')
  if (!/^\d+$/.test(value)) throw new Error('容量請填整數 mL')
  return Number(value)
}

function flatEntry(row, mapping, year) {
  const get = key => row[mapping.indexOf(key)]
  const date = dateValue(get('date'), year)
  const time = timeValue(get('time'))
  const urine = volumeValue(get('urine'))
  const water = volumeValue(get('water'))
  const approx = volumeValue(get('approx'))
  const amount = volumeValue(get('volume'))
  const estimate = text(get('estimate'))
  const name = text(get('type'))
  const type = name ? Object.keys(labels).find(key => labels[key] === name || key === name)
    : water !== null ? 'water' : 'urine'
  if (!type) throw new Error('類型須為排尿、喝水、起床或睡覺')
  if (mapping.includes('type') && !name && water === null && urine === null && approx === null && !estimate) {
    throw new Error('缺少紀錄類型')
  }
  if ([water, urine, approx, amount].filter(n => n !== null).length > 1) throw new Error('同一列有多個容量，請分列')
  if ((water !== null && type !== 'water') || (urine !== null && type !== 'urine')) throw new Error('容量與類型不符')
  if (approx !== null && !estimate) throw new Error('估算量需搭配少、中或多')
  if (estimate && urine !== null) throw new Error('實測量不可搭配體感量')
  const note = text(get('note')).replace(/^'(?=\s*[=+@-])/, '')
  return { date, time, type, volume: water ?? urine ?? approx ?? amount, urge: text(get('urge')), note,
    ...(estimate ? { estimate } : {}) }
}

const nonempty = row => row.some(value => text(value))
const missingYear = value => {
  const parts = normalized(value).match(datePattern)
  return parts && !parts[1]
}

// Match each date to the next three-column group. Merged date headers can
// start over the time column or over the first water column.
export function layout(rows) {
  const first = rows.findIndex(nonempty)
  if (first < 0) throw new Error('沒有可讀取的資料。')
  const headers = rows[first]
  const next = rows[first + 1]?.map(identify) ?? []
  if (next[1] === 'water' && next[2] === 'urine') {
    const dates = headers.filter(cell => cell instanceof Date || datePattern.test(normalized(cell)))
    const groups = []
    for (let col = 1; col < next.length; col += 3) {
      if (!nonempty(rows[first + 1].slice(col, col + 3))) break
      if (next[col] !== 'water' || next[col + 1] !== 'urine' || next[col + 2] !== 'note') {
        throw new Error('請確認第二列由左至右重複「喝水、排尿、備註」。')
      }
      groups.push({ col, header: dates[groups.length] })
    }
    if (dates.length !== groups.length) throw new Error('日期數和「喝水、排尿、備註」組數不同，請檢查第一列。')
    const start = first + 2
    const firstTime = rows.slice(start).find(row => text(row[0]))?.[0]
    let startsAtSix = false
    try {
      startsAtSix = timeValue(firstTime) === '06:00'
    } catch {
      // Invalid times are reported per populated group during preview.
    }
    return { grid: true, groups, start, startsAtSix, yearNeeded: dates.some(missingYear) }
  }
  const dateColumn = headers.findIndex(header => identify(header) === 'date')
  const yearNeeded = dateColumn < 0 || rows.slice(first + 1).some(row => missingYear(row[dateColumn]))
  return { grid: false, start: first + 1, headers, yearNeeded }
}

function gridVolumes(cell, type, date, time, note) {
  return normalized(cell).split('+').map(part => {
    const value = part.trim()
    if (!value) throw new Error('「+」兩側都要填容量')
    const estimate = type === 'urine' ? amounts.find(level => value.startsWith(level)) : undefined
    const volume = volumeValue(estimate ? value.slice(estimate.length).trim() : value)
    if (estimate && !(volume > 0)) throw new Error('體感量後請填正整數 mL，例如「中180」')
    return { date, time, type, volume, urge: '', note, ...(estimate ? { estimate } : {}) }
  })
}

function signature(entry) {
  return JSON.stringify([entry.date, entry.time, entry.type ?? 'urine', entry.volume,
    entry.estimate ?? '', entry.urge, entry.note.replace(/\r\n?/g, '\n')])
}

export function previewImport(rows, format, mapping, year, existing, now = new Date()) {
  const seen = new Map()
  for (const entry of existing) {
    const key = signature(entry)
    seen.set(key, (seen.get(key) ?? 0) + 1)
  }
  let additions = []
  const routineSources = new Map()
  const duplicates = []
  const errors = []
  const limit = localDate(now) + localTime(now)
  const columns = mapping.filter(Boolean)
  if (!format.grid) {
    if (new Set(columns).size !== columns.length) throw new Error('同一個欄位只能對應一次。')
    if (!columns.includes('date') || !columns.includes('time')) throw new Error('請先對應日期和時間。')
    if (!columns.some(key => ['type', 'urine', 'water', 'volume', 'approx'].includes(key))) {
      throw new Error('請對應類型或容量欄位。')
    }
  }
  let previousDate = ''
  const groups = format.groups?.map(({col, header}) => {
    let groupYear = year
    if (missingYear(header) && previousDate) {
      const month = Number(normalized(header).match(datePattern)[2])
      const rollover = previousDate.slice(5,7) === '12' && month === 1
      groupYear = Number(previousDate.slice(0,4)) + Number(rollover)
    }
    const date = dateValue(header, groupYear)
    previousDate = date
    return {col, date}
  })
  function checkTimestamp(date, time) {
    if (date + time > limit) throw new Error('日期或時間晚於現在')
  }
  function process(source, convert) {
    try {
      const events = convert()
      for (const entry of events) {
        if (entry.type === 'water' && !(entry.volume > 0)) throw new Error('喝水量須大於 0 mL')
        if (entry.type === 'urine' && !(entry.volume > 0)) throw new Error('請填寫排尿量（至少 1 mL）')
        if (!validEntry({ ...entry, id: 'preview' })) throw new Error('請檢查容量、體感量、尿意程度或類型')
      }
      // Validate an entire cell before counting repeated amounts within it.
      const occurrences = new Map()
      for (const entry of events) {
        const key = signature(entry)
        const count = (occurrences.get(key) ?? 0) + 1
        occurrences.set(key, count)
        if (count <= (seen.get(key) ?? 0)) duplicates.push({source, entry})
        else {
          seen.set(key, count)
          additions.push(entry)
          if (isRoutine(entry)) routineSources.set(entry, source)
        }
      }
    } catch (error) {
      errors.push(source + '・' + error.message)
    }
  }
  function processGridGroup(source, row, col, date) {
    let time
    try {
      time = timeValue(row[0])
      if (format.startsAtSix && time < '06:00') date = addDays(date, 1)
      checkTimestamp(date, time)
    } catch (error) {
      errors.push(source + '・' + error.message)
      return
    }
    const note = text(row[col + 2])
    const routine = note.match(/^(起床|睡覺|就寢|入睡)(?:$|[\s，,、。:：;；])/)
    const water = text(row[col])
    const urine = text(row[col + 1])
    if (water) process(source + ' 喝水欄', () => gridVolumes(water, 'water', date, time, routine ? '' : note))
    if (urine) process(source + ' 排尿欄', () => gridVolumes(urine, 'urine', date, time, routine ? '' : note))
    if (routine) {
      const type = routine[1] === '起床' ? 'wake' : 'sleep'
      process(source, () => [{ date, time, type, volume: null, urge: '', note: note.slice(routine[0].length).trim() }])
    } else if (!water && !urine) {
      errors.push(source + '・備註沒有對應的喝水或排尿量，作息請填起床或睡覺')
    }
  }
  for (let i = format.start; i < rows.length; i++) {
    const row = rows[i]
    if (!nonempty(row)) continue
    const source = '第 ' + (i + 1) + ' 列'
    if (groups) {
      for (const {col, date} of groups) {
        if (nonempty(row.slice(col, col + 3))) {
          processGridGroup(source + ' ' + date.slice(5), row, col, date)
        }
      }
      if (nonempty(row.slice(1 + groups.length * 3))) errors.push(source + '・右側有未對應的資料')
    } else if (nonempty(row.slice(mapping.length))) {
      errors.push(source + '・資料超出欄名範圍')
    } else {
      process(source, () => {
        const entry = flatEntry(row, mapping, year)
        checkTimestamp(entry.date, entry.time)
        return [entry]
      })
    }
  }
  // Resolve wake conflicts first so midnight bedtimes use the accepted boundaries.
  if (routineSources.size) {
    for (const type of ['wake', 'sleep']) {
      const rejected = new Set()
      const conflicts = routineConflicts(existing, [...existing, ...additions])
      for (const conflict of conflicts) {
        if (conflict.type !== type) continue
        const incoming = conflict.items.filter(item => routineSources.has(item))
        // A new wake may bring two previously saved bedtimes into one diary day.
        if (!incoming.length) throw new Error(conflictMessage(conflict))
        for (const item of incoming) {
          rejected.add(item)
          errors.push(`${routineSources.get(item)}・${conflict.date} 的${labels[type]}紀錄衝突，請核對後只保留一筆。`)
        }
      }
      additions = additions.filter(entry => !rejected.has(entry))
    }
  }
  additions.sort((a,b) => (b.date + b.time).localeCompare(a.date + a.time))
  return { additions, duplicates, errors }
}
