import test from 'node:test'
import assert from 'node:assert/strict'
import { createEntryId, readDiary, summary, weekOf, addDays, validEntry, sameEntry } from '../src/diary.js'

import { toCSV } from '../src/schedule.js'

const sample = { id: '1', date: '2024-02-29', time: '06:15', volume: null, urge: '', note: '' }

test('entry IDs use native randomUUID when available', () => {
  assert.equal(createEntryId({ randomUUID: () => 'native-id' }), 'native-id')
})

test('entry IDs remain distinct UUIDs on HTTP without randomUUID', () => {
  let value = 0
  const source = { getRandomValues: bytes => bytes.fill(value++ ? 255 : 0) }
  assert.equal(createEntryId(source), '00000000-0000-4000-8000-000000000000')
  assert.equal(createEntryId(source), 'ffffffff-ffff-4fff-bfff-ffffffffffff')
})

test('weeks cross years, accept Sunday start, and handle leap days', () => {
  assert.equal(weekOf('2027-01-01')[0], '2026-12-28')
  assert.equal(weekOf('2027-01-01', 0)[6], '2027-01-02')
  assert.equal(addDays('2024-02-29', 1), '2024-03-01')
})

test('missing measurements count as visits but stay distinct from zero', () => {
  assert.equal(summary([sample]).total, null)
  assert.equal(summary([{...sample, volume:0}]).total, 0)
  assert.deepEqual(summary([{...sample, time:'12:31',volume:200}, sample, {...sample, volume:120}]),
    { count:3, measured:2, estimated:0, total:320, latest:'12:31', water:null, wake:'', sleep:'' })
})

test('urine volume is required on save, but older diaries can still be read', () => {
  const entry = { ...sample, type: 'urine' }
  for (const volume of [null, undefined, '', 0, -1, 1.5]) assert.equal(validEntry({ ...entry, volume }), false)
  for (const volume of [1, 180]) assert.equal(validEntry({ ...entry, volume }), true)
  const zero = { ...entry, volume: 0 }
  assert.deepEqual(readDiary(JSON.stringify([zero])), [zero])
  assert.throws(() => readDiary(JSON.stringify([{ ...zero, estimate: '少' }])))
  assert.deepEqual(readDiary(JSON.stringify([sample])), [entry])
  assert.deepEqual(readDiary(JSON.stringify([entry])), [entry])
})

test('invalid entries cannot overwrite saved data', () => {
  for (const change of [{date:'2025-02-29'}, {time:'24:11'}, {volume:-1}, {volume:0.1}]) {
    assert.throws(() => readDiary(JSON.stringify([{...sample, ...change}])))
  }
  assert.throws(() => readDiary('invalid'))
  assert.deepEqual(readDiary(null), [])
})

test('CSV quotes notes and blocks spreadsheet formulas', () => {
  assert.ok(toCSV([{...sample, note:'=SUM(1,2)'}]).includes("'=SUM(1,2)"))
  assert.ok(toCSV([{...sample, note:'a"b'}]).includes('a""b'))
})

test('old entries remain urination records and the other types are counted separately', () => {
  const data = readDiary(JSON.stringify([
    { ...sample, volume: 170 },
    { ...sample, id: '2', type: 'water', time: '11:45', volume: 150 },
    { ...sample, id: '3', type: 'water', time: '12:10', volume: 230 },
    { ...sample, id: '4', type: 'wake', time: '08:05' },
    { ...sample, id: '5', type: 'sleep', time: '23:15' },
    { ...sample, id: '6', type: 'sleep', time: '00:05' }
  ]))
  assert.equal(data[0].type, 'urine')
  assert.deepEqual(summary(data), {
    count: 1, measured: 1, estimated: 0, total: 170, latest: '06:15', water: 380, wake: '08:05', sleep: '23:15'
  })
  assert.deepEqual(readDiary(JSON.stringify(data)), data)
  assert.ok(toCSV(data).includes('"喝水","","150"'))
  assert.ok(toCSV(data).includes('"排尿","170",""'))
  assert.ok(toCSV(data).includes('"23:15","睡覺","",""'))
})

test('water needs a positive whole number and sleep records have no volume or urgency', () => {
  for (const volume of [0, -1, null, 1.5, '250']) {
    assert.equal(validEntry({ ...sample, type: 'water', volume }), false)
  }
  for (const type of ['wake', 'sleep']) {
    assert.equal(validEntry({ ...sample, type, volume: 200 }), false)
    assert.equal(validEntry({ ...sample, type, urge: '輕微' }), false)
    assert.equal(validEntry({ ...sample, type }), true)
  }
  assert.equal(validEntry({ ...sample, type: 'unknown' }), false)
  assert.equal(summary([{ ...sample, type: 'water', volume: 300 }]).count, 0)
})

test('estimates use the entered amount, independently of the chosen level', () => {
  const estimated = { ...sample, type: 'urine', estimate: '中', volume: 187 }
  for (const estimate of ['少', '中', '多']) {
    assert.equal(validEntry({ ...estimated, estimate }), true)
  }
  const data = [estimated, { ...sample, id:'2', volume: 120 }, {...sample, id:'3'}]
  const stats = summary(readDiary(JSON.stringify(data)))
  assert.equal(stats.count, 3)
  assert.equal(stats.measured, 1)
  assert.equal(stats.estimated, 1)
  assert.equal(stats.total, 307)
  const csv = toCSV(data).split('\r\n')
  assert.ok(csv[1].includes('"排尿","",""'))
  assert.ok(csv[1].includes('"中","187","2024-02-29","未分時段"'))
  assert.ok(csv[2].includes('"排尿","120"'))
  assert.ok(csv[2].endsWith('"","","2024-02-29","未分時段"'))
})

test('estimates require both a level and positive mL and only belong to urine', () => {
  const entry = { ...sample, type:'urine', estimate:'少', volume:80 }
  for (const fields of [{estimate:'其它'}, {estimate:''}, {volume:null}, {volume:0}, {volume:1.5},
    {type:'water'}, {type:'wake', volume:null}, {type:'sleep', volume:null}]) {
    assert.equal(validEntry({ ...entry, ...fields }), false)
  }
})

test('editing a just-saved event ignores key order but detects changes from another tab', () => {
  const entry = { ...sample, type: 'wake' }
  const [stored] = readDiary(JSON.stringify([entry]))
  assert.equal(sameEntry(stored, entry), true)
  assert.equal(sameEntry({...stored, time:'07:25'},entry), false)
  assert.equal(sameEntry(undefined,entry), false)
})
