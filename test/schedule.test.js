import test from 'node:test'
import assert from 'node:assert/strict'
import { summary } from '../src/diary.js'
import { buildSchedule, duration, routineConflicts, toCSV } from '../src/schedule.js'

const a = '2026-12-31'
const b = '2027-01-01'
const c = '2027-01-02'
function record(date, time, type, volume = null) {
  return { id: date + '-' + time + type, date, time, type, volume, note: '', urge: '' }
}

test('night belongs to the previous year, wake minute starts a new day, real dates preserved', () => {
  const data = [
    record(b, '07:00', 'urine', 210),
    record(b, '07:00', 'wake'),
    record(b, '02:30', 'urine', 150),
    record(a, '22:00', 'water', 200),
    record(a, '23:30', 'sleep'),
    record(b, '00:05', 'water', 100),
    record(a, '23:00', 'urine', 300)
  ]
  const original = structuredClone(data)
  const { days, allocation, statsFor } = buildSchedule(data)
  const yesterday = days.get(a)
  assert.equal(yesterday.minutes, 450)
  assert.equal(duration(yesterday.minutes), '7 小時 30 分')
  assert.equal(yesterday.nextWake.time, '07:00')
  assert.equal(summary(yesterday.records).water, 300)
  assert.equal(summary(yesterday.records).total, 450)
  assert.equal(summary(yesterday.records).latest, '02:30')
  assert.deepEqual(allocation.get(data[2].id), {date:a, night:true})
  assert.deepEqual(allocation.get(data[0].id), {date:b, night:false})
  assert.equal(summary(days.get(b).records).total, 210)
  assert.equal(statsFor(a, true).count, 1)
  assert.equal(statsFor(a, true).total, 360)
  assert.equal(statsFor(a, false).total, 300)
  assert.equal(statsFor(a).total, 660)
  assert.equal(statsFor(a).latest, '02:30')
  assert.equal(statsFor(b, false).count, 1)
  assert.equal(statsFor(b, false).total, null)
  assert.equal(statsFor(b).volumeCount, 0)
  assert.equal(statsFor(b).latest, '07:00')
  assert.equal(days.get(b).records[0].type, 'wake')
  assert.deepEqual(data, original)
  const csv = toCSV(data).split('\r\n')
  assert.ok(csv[1].endsWith('"2027-01-01","晨尿（次數歸白天，尿量歸前一晚）"'))
  assert.ok(csv[3].startsWith('"2027-01-01","02:30"'))
  assert.ok(csv[3].endsWith('"2026-12-31","夜間"'))
  assert.ok(csv[7].endsWith('"2026-12-31","白天"'))
})

test('only the first morning volume moves, even with no overnight visits', () => {
  const morning = { ...record(b, '07:15', 'urine', 180), estimate: '中' }
  const data = [
    record(b, '08:20', 'urine', 120), morning, record(b, '07:05', 'water', 100),
    record(b, '07:00', 'wake'), record(a, '23:00', 'sleep')
  ]
  const { statsFor } = buildSchedule(data)
  const night = statsFor(a, true)
  assert.equal(night.count, 0)
  assert.equal(night.total, 180)
  assert.equal(night.estimated, 1)
  assert.equal(statsFor(a).latest, '')
  assert.equal(statsFor(b).count, 2)
  assert.equal(statsFor(b).total, 120)
  assert.equal(statsFor(b).water, 100)
  assert.equal(statsFor(b, false).estimated, 0)
  assert.equal(statsFor(a).total + statsFor(b).total, 300)
})

test('unmeasured morning urine never substitutes a later measurement; edits recalculate', () => {
  const data = [record(a, '23:00', 'sleep'), record(b, '07:00', 'wake'), record(b, '09:00', 'urine', 150)]
  const first = record(b, '07:15', 'urine')
  const { statsFor } = buildSchedule([...data, first])
  assert.equal(statsFor(a, true).volumeCount, 1)
  assert.equal(statsFor(a, true).total, null)
  assert.equal(statsFor(a, true).count, 0)
  assert.equal(statsFor(b).total, 150)
  assert.equal(buildSchedule(data).statsFor(a, true).total, 150)
  assert.equal(buildSchedule([...data, { ...first, volume: 0 }]).statsFor(a, true).total, 0)
})

test('a missing overnight sleep or a later nap does not transfer urine volume', () => {
  const nap = [record(a,'06:00','wake'), record(a,'12:10','sleep'), record(a,'12:40','wake')]
  const morning = [record(b,'07:00','wake'), record(b,'07:05','urine',200)]
  const { statsFor } = buildSchedule([...nap, ...morning])
  assert.equal(statsFor(a, true).total, null)
  assert.equal(statsFor(b).total, 200)
  const afterNap = buildSchedule([record(a,'23:00','sleep'), morning[0],
    record(b,'12:00','sleep'), record(b,'13:00','wake'), record(b,'13:15','urine',120)])
  assert.equal(afterNap.statsFor(a, true).total, null)
  assert.equal(afterNap.statsFor(b, false).total, 120)
})

test('midnight is not a sleep marker, and a bedtime after midnight is included', () => {
  const data = [
    record(a, '09:00', 'wake'),
    record(b, '00:01', 'urine', 200),
    record(b, '01:30', 'sleep'),
    record(b, '02:00', 'urine'),
    record(b, '10:20', 'wake')
  ]
  const { days, allocation } = buildSchedule(data)
  assert.equal(days.get(a).minutes, 530)
  assert.equal(days.get(a).sleep.date, b)
  assert.deepEqual(allocation.get(data[1].id), {date:a, night:false})
  assert.deepEqual(allocation.get(data[3].id), {date:a, night:true})
  assert.equal(summary(days.get(a).records).measured, 1)
})

test('late wake entry, correction and deletion redistribute records without changing event dates', () => {
  const data = [record(a, '22:35', 'sleep'), record(b, '08:30', 'water', 300)]
  const initial = buildSchedule(data)
  assert.equal(initial.dateFor(b, '12:00'), b)
  assert.equal(initial.statsFor(b).water, 300)
  assert.equal(initial.days.get(a).minutes, null)
  assert.equal(duration(initial.days.get(a).minutes), '待記錄隔日起床時間')
  const wake = record(b, '07:00', 'wake')
  assert.equal(buildSchedule([...data,wake]).allocation.get(data[1].id).date, b)
  wake.time = '09:00'
  const edited = buildSchedule([...data, wake])
  assert.equal(edited.allocation.get(data[1].id).date, a)
  assert.equal(edited.days.get(a).minutes, 625)
  assert.deepEqual(buildSchedule(data).days, initial.days)
})

test('only the next day borrows the first actual wake, without adding a diary entry', () => {
  const data = [
    record(a, '07:30', 'wake'), record(a, '13:50', 'wake'), record(a, '23:00', 'sleep'),
    record(b, '07:29', 'urine', 150), record(b, '07:30', 'urine', 200),
    record(b, '08:00', 'water', 100), record(b, '12:00', 'urine', 120),
    record(b, '23:00', 'sleep'), record(c, '06:30', 'urine', 180)
  ]
  const { days, wakeFor, dateFor, statsFor } = buildSchedule(data)
  assert.deepEqual(wakeFor(b), { date: b, time: '07:30', carried: true })
  assert.equal(dateFor(b, '07:29'), a)
  assert.equal(dateFor(b, '07:30'), b)
  assert.equal(days.get(b).wake, undefined)
  assert.equal(days.get(b).records.length, 4)
  assert.equal(days.get(a).minutes, null)
  assert.equal(statsFor(a, true).count, 1)
  assert.equal(statsFor(a, true).total, 350)
  assert.equal(statsFor(b, false).count, 2)
  assert.equal(statsFor(b).water, 100)
  assert.equal(statsFor(b).total, 120)
  assert.equal(wakeFor(c), undefined)
  assert.equal(dateFor(c, '06:30'), c)
  assert.equal(toCSV(data).split('\r\n').length, data.length + 1)
})

test('a real wake replaces the borrowed boundary and recalculates sleep and morning volume', () => {
  const data = [record(a,'07:00','wake'), record(a,'23:30','sleep'), record(b,'07:10','urine',160)]
  const provisional = buildSchedule(data)
  assert.equal(provisional.statsFor(a,true).count, 0)
  assert.equal(provisional.statsFor(b).count, 1)
  const wake = record(b,'08:00','wake')
  const actual = buildSchedule([...data,wake])
  assert.equal(actual.wakeFor(b), wake)
  assert.equal(actual.statsFor(a,true).count, 1)
  assert.equal(actual.statsFor(b).count, 0)
  assert.equal(actual.days.get(a).minutes, 510)
  assert.equal(actual.wakeFor(c).time, '08:00')
  const empty = buildSchedule([data[0]])
  assert.equal(empty.days.has(b), false)
  assert.equal(empty.wakeFor(b).time, '07:00')
})

test('sleep alone keeps visits on their actual date until a wake is recorded', () => {
  const data = [record(a,'23:15','sleep'),record(b,'03:00','urine',150),
    record(b,'12:00','urine',200),record(c,'04:00','urine',120)]
  const { days, dateFor, statsFor } = buildSchedule(data)
  assert.equal(dateFor(b,'03:00'), b)
  assert.equal(dateFor(b,'12:00'), b)
  assert.equal(statsFor(a,true).count, 0)
  assert.equal(statsFor(b).total, 350)
  const updated = buildSchedule([...data,record(b,'07:00','wake')])
  assert.equal(updated.dateFor(b,'03:00'), a)
  assert.equal(updated.dateFor(b,'12:00'), b)
  assert.equal(updated.statsFor(a,true).count, 1)
  assert.equal(dateFor(c,'04:00'), c)
  assert.equal(days.get(a).minutes, null)
  assert.equal(buildSchedule(data.slice(1)).days.size, 2)
  assert.equal(buildSchedule([...data,record(c,'08:00','wake')]).days.get(a).minutes, null)
})

test('legacy naps do not count toward overnight sleep or night visits', () => {
  const data = [record(a,'06:00','wake'), record(a,'07:30','water',125),
    record(a,'13:20','sleep'), record(a,'13:30','urine',100), record(a,'13:45','wake'),
    record(a,'15:30','water',100), record(a,'23:00','sleep'), record(b,'02:00','urine',200),
    record(b,'06:10','wake')]
  const { days, statsFor } = buildSchedule(data)
  const day = days.get(a)
  assert.equal(day.wake.time,'06:00')
  assert.equal(day.sleep.time,'23:00')
  assert.equal(day.minutes, 430)
  assert.equal(statsFor(a,true).count,1)
  assert.equal(statsFor(a,true).total,200)
  assert.equal(statsFor(a,false).total,100)
  assert.equal(summary(day.records).water,225)
  assert.equal(day.records.length,8)
  assert.deepEqual(routineConflicts(data,[...data,record(c,'06:00','wake')]),[])
})

test('one wake and one bedtime per diary day, including carried wake boundaries', () => {
  const wake = record(a,'07:00','wake')
  const sleep = record(a,'23:00','sleep')
  const original = [wake, sleep]
  assert.equal(routineConflicts(original,[...original,record(a,'06:00','wake')])[0].type,'wake')
  const conflict = routineConflicts(original,[...original,record(b,'01:00','sleep')])[0]
  assert.equal(conflict.type,'sleep')
  assert.equal(conflict.date,a)
  assert.deepEqual(routineConflicts(original,[wake,{ ...sleep, date:b, time:'01:00' }]),[])
  assert.deepEqual(routineConflicts(original,[...original,record(b,'08:00','wake')]),[])
  const split = [wake,record(b,'01:00','sleep'),record(b,'23:00','sleep')]
  assert.deepEqual(routineConflicts([],split),[])
  assert.equal(routineConflicts(split,split.slice(1))[0].type,'sleep')
})

test('adding or editing a wake cannot merge two existing bedtimes', () => {
  const sleeps = [record(a,'23:00','sleep'),record(b,'01:00','sleep')]
  const wake = record(b,'00:30','wake')
  assert.deepEqual(routineConflicts(sleeps,[...sleeps,wake]),[])
  const shifted = [...sleeps,{ ...wake, time:'07:00' }]
  assert.equal(routineConflicts(sleeps,shifted)[0].date,a)
  assert.equal(routineConflicts([...sleeps,wake],shifted)[0].date,a)
})
