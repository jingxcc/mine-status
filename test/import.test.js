import test from 'node:test'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { parseText, layout, identify, previewImport } from '../src/import.js'
import { toCSV, buildSchedule } from '../src/schedule.js'

const sample = '12/19\t\t\t12/20\t\t\t12/21\t\t\n\t喝水\t排尿\t備註\t喝水\t排尿\t備註\t喝水\t排尿\t備註\n11\t50\t140\t\t100\t\t\t\t\t起床\n12\t\t\t\t\t\t\t\t100'
function preview(input, existing = [], year = 2024) {
  const rows = typeof input === 'string' ? parseText(input) : input
  const format = layout(rows)
  return previewImport(rows, format, format.headers?.map(identify) ?? [], year, existing, new Date(2026,0,1))
}

test('downloadable CSV template imports only filled cells', () => {
  const rows = parseText(readFileSync(new URL('../public/diary-template.csv', import.meta.url), 'utf8'))
  assert.equal(preview(rows).additions.length, 0)
  assert.deepEqual(rows.slice(2).map(row => Number(row[0])), Array.from({length:24}, (_, i) => (i+6)%24))
  rows[0][1] = '12/18'
  rows[20][2] = '少80'
  rows[25][1] = '100+100'
  rows[2][1] = '150'
  const { additions, errors } = preview(rows)
  assert.deepEqual(errors, [])
  assert.deepEqual(additions.map(e => [e.date, e.time, e.type, e.volume]), [
    ['2024-12-19', '05:00', 'water', 100],
    ['2024-12-19', '05:00', 'water', 100],
    ['2024-12-19', '00:00', 'urine', 80],
    ['2024-12-18', '06:00', 'water', 150]
  ])
})

test('horizontal urine estimates retain level and volume separately from water and measurements', () => {
  const input = ',12/19,,\n時間,喝水,排尿,備註\n7,200,少80,起床\n8,,中 180,外出\n9,,多３５０ mL,\n10,,180,'
  const { additions, errors } = preview(input)
  assert.deepEqual(errors, [])
  assert.deepEqual(additions.map(e => [e.type, e.estimate, e.volume, e.note]), [
    ['urine', undefined, 180, ''],
    ['urine', '多', 350, ''],
    ['urine', '中', 180, '外出'],
    ['water', undefined, 200, ''],
    ['urine', '少', 80, ''],
    ['wake', undefined, null, '']
  ])
  assert.equal(preview(input, additions).duplicates.length, 6)
})

test('invalid estimates leave water and routines intact without assuming a volume', () => {
  const { additions, errors } = preview(',12/19,,\n時間,喝水,排尿,備註\n7,200,少,起床\n8,,中0,\n9,,多1.5,\n10,少80,,')
  assert.deepEqual(additions.map(e => [e.type, e.volume]), [['water', 200], ['wake', null]])
  assert.equal(errors.length, 4)
  assert.match(errors[0], /排尿欄.*中180/)
})

test('bad grid volumes leave notes on valid cells and can be fixed without duplicating records', () => {
  const input = ',12/19,,\n時間,喝水,排尿,備註\n10,200,abc,運動後\n11,0,55+少80,午餐後'
  const { additions, errors } = preview(input)
  assert.deepEqual(additions.map(e => [e.type, e.volume, e.note]), [
    ['urine', 55, '午餐後'], ['urine', 80, '午餐後'], ['water', 200, '運動後']
  ])
  assert.equal(errors.length, 2)
  assert.match(errors[0], /第 3 列.*排尿欄/)
  assert.match(errors[1], /第 4 列.*喝水欄/)
  const fixed = preview(input.replace('abc', '100').replace('11,0,', '11,150,'), additions)
  assert.deepEqual(fixed.errors, [])
  assert.equal(fixed.duplicates.length, 3)
  assert.deepEqual(fixed.additions.map(e => e.volume), [150, 100])
})

test('two bad cells report separate errors, while invalid shared times skip the whole group', () => {
  const input = ',12/19,,\n時間,喝水,排尿,備註\n10,bad,0,外出\n25,200,100,起床\n23,bad,0,睡覺'
  const { additions, errors } = preview(input)
  assert.deepEqual(additions.map(e => e.type), ['sleep'])
  assert.equal(errors.length, 5)
  assert.match(errors[2], /時間超出範圍/)
  const future = preview(',12/19,,\n時間,喝水,排尿,備註\n10,200,100,起床', [], 2099)
  assert.deepEqual(future.additions, [])
  assert.equal(future.errors.length, 1)
})

test('horizontal Sheets cells keep blank columns and independent simultaneous events', () => {
  const {additions, errors} = preview(sample)
  assert.equal(errors.length,0)
  assert.deepEqual(additions.map(e=>[e.date,e.time,e.type,e.volume]), [
    ['2024-12-21','12:00','urine',100],
    ['2024-12-21','11:00','wake',null],
    ['2024-12-20','11:00','water',100],
    ['2024-12-19','11:00','water',50],
    ['2024-12-19','11:00','urine',140]
  ])
  const again = preview(sample, additions)
  assert.equal(again.duplicates.length,5)
  assert.equal(again.additions.length,0)
})

test('Excel dates and times are interpreted as clock values without timezone shift', () => {
  const rows = [[null,new Date('2024-12-19T00:00Z'),null,null], ['時間','喝水','排尿','備註'],
    [new Date('1899-12-31T02:30Z'),100,200,'夜間'], [0.5, null, null, '起床']]
  const {additions, errors} = preview(rows)
  assert.equal(errors.length,0)
  assert.equal(additions[0].time,'12:00')
  assert.equal(additions[1].time,'02:30')
  assert.equal(additions[1].date,'2024-12-19')
  assert.equal(additions[2].note,'夜間')
})

test('sleep and wake retained across year rollover and assigned by actual time', () => {
  const { additions } = preview('時間,12/31,,,1/1,,\n時間,喝水,排尿,備註,喝水,排尿,備註\n23:30,,,睡覺,,,\n2:30,,,,,130,\n7,,,,,,起床')
  const data = additions.map((e,i)=>({...e,id:String(i)}))
  const schedule = buildSchedule(data)
  assert.equal(data[0].date,'2025-01-01')
  assert.equal(schedule.days.get('2024-12-31').minutes,450)
  assert.deepEqual(schedule.allocation.get('1'),{date:'2024-12-31',night:true})
})

test('import rejects conflicting routines but keeps independent measurements', () => {
  const existing = preview('日期,時間,類型\n12/19,07:00,起床\n12/19,23:00,睡覺').additions
  const result = preview(',12/19,,\n時間,喝水,排尿,備註\n06:00,100,,起床\n01:00,,120,睡覺',existing)
  assert.deepEqual(result.additions.map(e=>e.type), ['urine','water'])
  assert.equal(result.errors.length,2)
  assert.match(result.errors[0],/起床紀錄衝突/)
  assert.match(result.errors[1],/睡覺紀錄衝突/)
})

test('import resolves routine conflicts by diary date across the full file', () => {
  const input = '日期,時間,類型\n12/20,01:00,睡覺\n12/20,23:00,睡覺\n12/20,07:00,起床'
  assert.equal(preview(input).additions.length,3)
  const result = preview(input + '\n12/19,23:00,睡覺')
  assert.equal(result.errors.length,2)
  assert.deepEqual(result.additions.map(e=>e.time),['23:00','07:00'])
  const duplicateWakes = preview('日期,時間,類型\n12/20,07:00,起床\n12/20,08:00,起床')
  assert.equal(duplicateWakes.additions.length,0)
  assert.equal(duplicateWakes.errors.length,2)
})

test('bad times, future dates, unmatched groups and non-numbers do not silently add data', () => {
  const raw='12/19,,\n,喝水,排尿,備註\n11,100,,\n11,100,,\n25,25,,\n12,bad,,\n13,,,測試'
  const { additions, duplicates, errors } = preview(raw)
  assert.equal(additions.length,1)
  assert.equal(duplicates.length,1)
  assert.equal(errors.length,3)
  assert.equal(preview(raw, [], 2099).additions.length,0)
  assert.throws(()=>preview(sample.replace('12/20','')),/日期數/)
  assert.throws(()=>preview(sample.replace('12/20','2/30')),/日期/)
})

test('CSV round-trip with quoted notes, estimate, and older urine-only exports', () => {
  const data = [{id:'1', type:'urine',date:'2024-02-29',time:'10:35',volume:187,estimate:'中',note:'a,"b"\nc',urge:'輕微'},
    {id:'2',type:'water',date:'2024-02-29',time:'10:35',volume:150,note:'=1+3',urge:''}]
  const csv = toCSV(data)
  assert.deepEqual(preview(csv).additions,data.map(({id,...entry})=>entry))
  assert.equal(preview(csv,data).duplicates.length,2)
  const old = preview('日期,時間,排尿量 (mL),尿意程度,備註\n2024/2/29,9:01,0,,\n2024/2/28,12:01,,,\n2024/2/28,13:01,1,,')
  assert.deepEqual(old.additions.map(e=>e.volume), [1])
  assert.equal(old.errors.length, 2)
  for (const error of old.errors) assert.match(error, /請填寫排尿量/)
})

test('horizontal urine cells reject zero without treating empty cells as entries', () => {
  const result = preview(',12/19,,\n時間,喝水,排尿,備註\n7,,0,\n8,,,\n9,,1,')
  assert.deepEqual(result.additions.map(e => e.volume), [1])
  assert.equal(result.errors.length, 1)
  assert.match(result.errors[0], /第 3 列.*至少 1 mL/)
})

test('explicit urine rows require volume while routine entries allow blanks', () => {
  const result = preview('日期,時間,類型,實測排尿量\n12/19,7,起床,\n12/19,8,排尿,\n12/19,9,排尿,100')
  assert.deepEqual(result.additions.map(e => [e.type,e.volume]), [['urine',100],['wake',null]])
  assert.equal(result.errors.length, 1)
  assert.match(result.errors[0], /第 3 列.*請填寫排尿量/)
})

test('plus-separated volumes keep the row time and support mixed urine estimates', () => {
  const { additions, errors } = preview(',12/21,,\n,喝水,排尿,備註\n13,120+50,,\n14,50+150,55,\n15,,55 ＋ 少80 + 中 180,外出')
  assert.deepEqual(errors, [])
  assert.deepEqual(additions.map(e => [e.time, e.type, e.volume, e.estimate, e.note]), [
    ['15:00', 'urine', 55, undefined, '外出'],
    ['15:00', 'urine', 80, '少', '外出'],
    ['15:00', 'urine', 180, '中', '外出'],
    ['14:00', 'water', 50, undefined, ''],
    ['14:00', 'water', 150, undefined, ''],
    ['14:00', 'urine', 55, undefined, ''],
    ['13:00', 'water', 120, undefined, ''],
    ['13:00', 'water', 50, undefined, '']
  ])
})

test('grid notes apply to all volumes in their group while routine notes stay separate', () => {
  const input = ',12/19,,,12/20,,\n時間,喝水,排尿,備註,喝水,排尿,備註\n7,50+50,100+少80,運動後,200,150,起床：睡得好'
  const { additions, errors } = preview(input)
  assert.deepEqual(errors, [])
  assert.deepEqual(additions.map(e => [e.type, e.volume, e.note]), [
    ['water', 200, ''],
    ['urine', 150, ''],
    ['wake', null, '睡得好'],
    ['water', 50, '運動後'],
    ['water', 50, '運動後'],
    ['urine', 100, '運動後'],
    ['urine', 80, '運動後']
  ])
  assert.deepEqual(preview(input, additions).additions, [])
})

test('identical amounts in one cell count separately, repeated rows and imports do not', () => {
  const input = ',12/21,,\n,喝水,排尿,備註\n13,50+50,少80+少80,起床'
  const { additions } = preview(input)
  assert.deepEqual(additions.map(e => e.type), ['water','water','urine','urine','wake'])
  assert.equal(preview(input, additions).duplicates.length, 5)
  assert.deepEqual(preview(input, additions.slice(1)).additions, [additions[0]])
  assert.deepEqual(preview(input + '\n13,50+50,少80+少80,起床').additions, additions)
})

test('malformed lists skip only the affected cell and leave other dates intact', () => {
  for (const cell of ['+50', '50+', '50++60', '50+中', '50+bad', '50+0', '50+9007199254740992']) {
    const { additions, errors } = preview(`,12/21,,,12/22,,\n,喝水,排尿,備註,喝水,排尿,備註\n13,120,${cell},起床,70,,`)
    assert.equal(errors.length, 1)
    assert.deepEqual(additions.map(e => [e.type, e.volume]), [['water', 70], ['water', 120], ['wake', null]])
  }
})

test('six o’clock grid rolls early hours into the next year and supports a calendar-day override', () => {
  const rows = parseText(',12/31,,,1/1,,\n時間,喝水,排尿,備註,喝水,排尿,備註\n06:00,100,,,,,\n23:59,,,睡覺,,,\n05:59,,120,,,80,')
  const { additions, errors } = preview(rows)
  assert.deepEqual(errors, [])
  assert.deepEqual(additions.map(e => [e.date, e.time]), [
    ['2025-01-02','05:59'], ['2025-01-01','05:59'], ['2024-12-31','23:59'], ['2024-12-31','06:00']
  ])
  const format = { ...layout(rows), startsAtSix: false }
  const calendar = previewImport(rows, format, [], 2024, [])
  assert.equal(calendar.additions.find(e => e.volume === 120).date, '2024-12-31')
})

test('midnight-first grid keeps early hours on the header date', () => {
  const { additions } = preview(',12/19,,\n時間,喝水,排尿,備註\n0,,,\n5,,120,\n6,100,,')
  assert.deepEqual(additions.map(e => e.date), ['2024-12-19', '2024-12-19'])
})
