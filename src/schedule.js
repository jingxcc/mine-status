import { addDays, isUrine, labels, summary } from './diary.js'

const stamp = e => e.date + 'T' + e.time
const rank = e => e.type === 'wake' ? 0 : e.type === 'sleep' ? 1 : 2
const compare = (a, b) => stamp(a).localeCompare(stamp(b)) || rank(a) - rank(b)

// Each entry keeps its real timestamp. Only this derived index uses wake dates.
export function buildSchedule(entries) {
  const ordered = [...entries].sort(compare)
  const firstWake = new Map()
  const days = new Map()
  const allocation = new Map()
  for (const e of ordered) {
    if (e.type === 'wake' && !firstWake.has(e.date)) firstWake.set(e.date, e)
  }

  // Keep provisional boundaries out of the diary and never carry them forward again.
  const boundaries = new Map(firstWake)
  for (const [date, wake] of firstWake) {
    const tomorrow = addDays(date, 1)
    if (!firstWake.has(tomorrow)) boundaries.set(tomorrow, { date: tomorrow, time: wake.time, carried: true })
  }
  const wakeFor = date => boundaries.get(date)

  function dateFor(date, time) {
    const wake = wakeFor(date)
    return wake && time < wake.time ? addDays(date, -1) : date
  }

  for (const e of ordered) {
    const date = dateFor(e.date, e.time)
    if (!days.has(date)) {
      days.set(date, {
        records: [], wake: firstWake.get(date), nextWake: wakeFor(addDays(date, 1)),
        sleep: null, minutes: null, latestUrine: null
      })
    }
    const day = days.get(date)
    day.records.push(e)
    // Legacy diaries may contain naps. Only the final bedtime after the last wake counts.
    if (e.type === 'wake') day.sleep = null
    if (e.type === 'sleep') day.sleep = e
    if (isUrine(e)) day.latestUrine = e
  }

  for (const [date, day] of days) {
    for (const e of day.records) {
      allocation.set(e.id, { date, night: !!day.sleep && stamp(e) >= stamp(day.sleep) })
    }
    if (!day.sleep || !day.nextWake) continue
    if (!day.nextWake.carried) {
      day.minutes = (new Date(stamp(day.nextWake)) - new Date(stamp(day.sleep))) / 60000
    }
    // Only the volume crosses the wake boundary. Stop at the next sleep.
    const nextDay = days.get(day.nextWake.date)
    const first = nextDay?.records.find(e => e.type === 'sleep' || isUrine(e))
    if (first && isUrine(first) && first.date === day.nextWake.date) {
      day.nextMorningUrine = first
      nextDay.morningUrine = first
    }
  }

  function statsFor(date, night = null) {
    const day = days.get(date)
    const records = day?.records ?? []
    const entries = night === null ? records : records.filter(e => allocation.get(e.id).night === night)
    const volumes = entries.filter(e => isUrine(e) && e !== day.morningUrine)
    if (night !== false && day?.nextMorningUrine) volumes.push(day.nextMorningUrine)
    return { ...summary(entries, volumes), volumeCount: volumes.length }
  }
  return { days, wakeFor, dateFor, allocation, statsFor }
}

export const isRoutine = entry => entry?.type === 'wake' || entry?.type === 'sleep'

// A wake edit can move a bedtime across diary days. Check the resulting schedule,
// while allowing unrelated changes to diaries that already contain duplicates.
export function routineConflicts(previous, updated) {
  const { days } = buildSchedule(updated.filter(isRoutine))
  const conflicts = []
  let oldDays
  for (const [date, day] of days) {
    for (const type of ['wake', 'sleep']) {
      const items = day.records.filter(entry => entry.type === type)
      if (items.length < 2) continue
      oldDays ??= buildSchedule(previous.filter(isRoutine)).days
      const old = oldDays.get(date)?.records ?? []
      if (items.every(item => old.some(e => e === item || (item.id && e.type === type && e.id === item.id)))) continue
      conflicts.push({ date, type, items })
    }
  }
  return conflicts
}

export function conflictMessage({ date, type }) {
  return `${date} 的日誌只能記錄一次${labels[type]}，請編輯原有紀錄。`
}

export function duration(minutes) {
  if (minutes === null) return '待記錄隔日起床時間'
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  return [hours ? hours + ' 小時' : '', rest || !hours ? rest + ' 分' : ''].filter(Boolean).join(' ')
}

export function toCSV(entries) {
  const { days, allocation } = buildSchedule(entries)
  function escape(value) {
    let text = String(value ?? '')
    if (/^\s*[=+@-]/.test(text)) text = "'" + text
    return '"' + text.replaceAll('"', '""') + '"'
  }
  const headers = '日期,時間,類型,實測排尿量 (mL),喝水量 (mL),尿意程度,備註,體感量,估算排尿量 (mL),日誌歸屬日,排尿時段'
  return '\uFEFF' + headers + '\r\n' + entries.map(e => {
    const { date, night } = allocation.get(e.id)
    const type = e.type ?? 'urine'
    const day = days.get(date)
    const period = e === day.morningUrine ? '晨尿（次數歸白天，尿量歸前一晚）'
      : day.sleep ? (night ? '夜間' : '白天') : '未分時段'
    return [e.date, e.time, labels[type], type === 'urine' && !e.estimate ? e.volume : null,
      type === 'water' ? e.volume : null, e.urge, e.note, e.estimate, e.estimate ? e.volume : null,
      date, type === 'urine' ? period : null].map(escape).join(',')
  }).join('\r\n')
}
