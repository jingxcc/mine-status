<script setup>
import { computed, defineAsyncComponent, onMounted, onUnmounted, ref, watch } from 'vue'
import {
  ArrowDownWideNarrow, ArrowUpNarrowWide, NotebookPen, CalendarDays, ChartPie, ChartColumnIncreasing,
  Check, ChevronDown, ChevronLeft, ChevronRight, Clock3, Download, Droplet, Upload,
  Beaker, GlassWater, Heart, Info, LockKeyhole, Moon, PawPrint, Pencil, Sun, Plus, Settings
} from 'lucide-vue-next'
import EntryIcon from './EntryIcon.vue'
import EntryForm from './EntryForm.vue'
import Trend from './Trend.vue'
import Modal from './Modal.vue'
import { createEntryId, dayAt, labels, localDate, localTime, addDays, readDiary, sameEntry, weekday, weekOf } from './diary'
import { buildSchedule, conflictMessage, duration, isRoutine, routineConflicts, toCSV } from './schedule'

const ImportDiary = defineAsyncComponent(() => import('./ImportDiary.vue'))
const key = 'mine-status.diary.v1'
const weekKey = 'mine-status.firstDay'
const today = ref(localDate())
const nowTime = ref(localTime())
const selectedDate = ref(today.value)
const firstDay = ref(1)
const entries = ref([])
const readError = ref('')
const problem = ref('')
const showTrend = ref(false)
const newest = ref(true)
const modal = ref('')
const initialDate = ref(today.value)
const initialType = ref('urine')
const initialNote = ref()
const editing = ref(null)
const notice = ref('')
let timer, ticker

const calendar = computed(() => weekOf(selectedDate.value, firstDay.value))
const day = computed(() => dayAt(selectedDate.value))
const isToday = computed(() => today.value === selectedDate.value)
const nextWeek = computed(() => addDays(calendar.value[0], 7) <= today.value)
const schedule = computed(() => buildSchedule(entries.value))
const activeDate = computed(() => schedule.value.dateFor(today.value, nowTime.value))
const current = computed(() => schedule.value.days.get(selectedDate.value))
const records = computed(() => {
  const items = current.value?.records ?? []
  return newest.value ? [...items].reverse() : items
})
const stats = computed(() => schedule.value.statsFor(selectedDate.value))
const periods = computed(() => [false, true].map(night => ({
  night, stats: schedule.value.statsFor(selectedDate.value, night)
})))
const tomorrow = computed(() => addDays(selectedDate.value, 1))
const wake = computed(() => schedule.value.wakeFor(selectedDate.value))
const nextWake = computed(() => tomorrow.value <= today.value ? current.value?.nextWake : null)
function displayTime(entry) {
  return (entry.date === selectedDate.value ? '' : '隔日 ') + (entry.carried ? '沿用 ' : '') + entry.time
}
const title = computed(() => showTrend.value ? '紀錄趨勢' : '排尿日誌')
watch(title, value => { document.title = value + ' · mine status' })

function read() {
  try {
    const follow = !modal.value && selectedDate.value === activeDate.value
    entries.value = readDiary(localStorage.getItem(key))
    if (follow) selectedDate.value = activeDate.value
    firstDay.value = localStorage.getItem(weekKey) === '0' ? 0 : 1
    readError.value = ''
  } catch {
    readError.value = '無法讀取日誌，請確認瀏覽器儲存權限或資料格式。原有資料未變更。'
  }
}
function checkDay() {
  const now = new Date()
  const previous = activeDate.value
  const follow = !modal.value && (selectedDate.value === previous || (isToday.value && localDate(now) !== today.value))
  today.value = localDate(now)
  nowTime.value = localTime(now)
  if (follow && previous !== activeDate.value) selectedDate.value = activeDate.value
}
onMounted(() => {
  read()
  ticker = setInterval(checkDay, 15000)
  window.addEventListener('storage', read)
  window.addEventListener('focus', checkDay)
})
onUnmounted(() => {
  clearTimeout(timer)
  clearInterval(ticker)
  window.removeEventListener('storage', read)
  window.removeEventListener('focus', checkDay)
})

function openTime(type) {
  open('entry', current.value?.[type], type, type === 'wake' ? selectedDate.value : null)
}
function open(name, entry = null, type = 'urine', date = null) {
  checkDay()
  initialDate.value = date ?? (selectedDate.value === activeDate.value ? today.value : selectedDate.value)
  initialType.value = type
  initialNote.value = undefined
  problem.value = ''
  editing.value = entry
  modal.value = name
}
function editRoutine(entry, note) {
  open('entry', entry)
  initialNote.value = note
}
function openDiaryForDate(date) {
  selectedDate.value = date
  showTrend.value = false
}

function changeWeek(delta) {
  const target = addDays(selectedDate.value, delta * 7)
  selectedDate.value = target > today.value ? today.value : target
}
function notify(text) {
  clearTimeout(timer)
  notice.value = text
  timer = setTimeout(() => { notice.value = '' }, 2300)
}
function save(item) {
  try {
    const data = readDiary(localStorage.getItem(key))
    const id = editing.value?.id
    if (id && !sameEntry(data.find(e => e.id === id), editing.value)) {
      read()
      problem.value = '這筆紀錄已在其他分頁變更，請關閉後重新開啟。'
      return
    }
    const updated = data.filter(e => e.id !== id)
    if (item) updated.unshift(item)
    if (isRoutine(item) || isRoutine(editing.value)) {
      const [conflict] = routineConflicts(data, updated)
      if (conflict) {
        problem.value = conflictMessage(conflict)
        return
      }
    }
    localStorage.setItem(key, JSON.stringify(updated))
    entries.value = updated
    if (item) selectedDate.value = schedule.value.allocation.get(item.id).date
    else if (editing.value?.type === 'wake') {
      selectedDate.value = schedule.value.dateFor(editing.value.date, editing.value.time)
    }
    modal.value = ''
    showTrend.value = false
    const message = item ? id ? '已更新紀錄' : '已新增紀錄' : '已刪除紀錄'
    notify(item && item.date !== selectedDate.value ? message + '，歸入 ' + selectedDate.value.slice(5).replace('-', '/') : message)
  } catch {
    problem.value = '無法儲存變更，請檢查瀏覽器儲存權限及可用空間。'
  }
}
function setWeekStart(n) {
  try {
    localStorage.setItem(weekKey, String(n))
    firstDay.value = n
    problem.value = ''
  } catch {
    problem.value = '無法儲存設定，請檢查瀏覽器儲存權限。'
  }
}
function importDiary(additions) {
  if (!additions.length || modal.value !== 'import') return
  try {
    const data = readDiary(localStorage.getItem(key))
    if (data.length !== entries.value.length || data.some((row, i) => !sameEntry(row, entries.value[i]))) {
      entries.value = data
      problem.value = '其他分頁已更新日誌，請重新核對預覽再匯入。'
      return
    }
    const added = additions.map(row => ({ ...row, id: createEntryId() }))
    const merged = [...added, ...data]
    const [conflict] = routineConflicts(data, merged)
    if (conflict) {
      problem.value = conflictMessage(conflict)
      return
    }
    const latest = buildSchedule(merged).allocation.get(added[0].id).date
    localStorage.setItem(key, JSON.stringify(merged))
    entries.value = merged
    openDiaryForDate(latest)
    modal.value = ''
    notify('已匯入 ' + added.length + ' 筆紀錄')
  } catch {
    problem.value = '無法匯入，請檢查瀏覽器的儲存權限及可用空間。原有資料未變更。'
  }
}
function download() {
  const file = new Blob([toCSV(entries.value)], { type: 'text/csv;charset=utf-8' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(file)
  a.download = 'mine-status-' + today.value + '.csv'
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1500)
}
</script>

<template>
  <header>
    <div class="wrap row">
      <button class="brand" @click="openDiaryForDate(activeDate)">
        <img src="/fluent/dog-face.png" alt="">mine status
      </button>
      <nav aria-label="主要功能">
        <button :aria-current="!showTrend ? 'page' : undefined" @click="showTrend = false"><NotebookPen aria-hidden="true" />排尿日誌</button>
        <button :aria-current="showTrend ? 'page' : undefined" @click="showTrend = true"><ChartColumnIncreasing aria-hidden="true" />紀錄趨勢</button>
      </nav>
      <button class="settings icon-btn" aria-label="設定" title="設定" @click="open('settings')"><Settings /></button>
    </div>
  </header>
  <main class="wrap">
    <div class="hero">
      <div>
        <h1>{{ title }}<Heart aria-hidden="true" /></h1>
        <p v-if="showTrend">回顧這一週，<span>看看日常節奏。</span></p>
        <p v-else>記錄每一次，<span>溫柔照顧自己。</span></p>
        <button class="primary" @click="open('entry')" :disabled="!!readError"><Plus />新增紀錄</button>
      </div>
      <div class="meadow" aria-hidden="true">
        <img class="sun" src="/fluent/sun-behind-small-cloud.png" alt="">
        <img class="cloud" src="/fluent/cloud.png" alt="">
        <img class="blossom" src="/fluent/blossom.png" alt="">
        <img class="tulip" src="/fluent/tulip.png" alt="">
        <img class="rabbit" src="/fluent/rabbit.png" alt="">
        <Heart class="friendship" />
        <img class="dog" src="/fluent/dog.png" alt="">
      </div>
    </div>
    <p v-if="readError" class="error" role="alert">{{ readError }}</p>
    <div v-else class="dashboard">
      <article class="panel journal">
        <div class="row calendar-head">
          <button class="month" @click="open('date')" aria-label="選擇日期">
            <CalendarDays />{{ day.getFullYear() }} 年 {{ day.getMonth()+1 }} 月 <ChevronDown />
          </button>
          <div class="week-control">
            <button class="icon-btn" aria-label="上一週" @click="changeWeek(-1)"><ChevronLeft /></button>
            <button class="today" @click="selectedDate = today">今天</button>
            <button class="icon-btn" aria-label="下一週" @click="changeWeek(1)" :disabled="!nextWeek"><ChevronRight /></button>
          </div>
        </div>
        <div class="week">
          <button v-for="date in calendar" :key="date" :disabled="date > today"
            :aria-pressed="selectedDate === date" :aria-label="date + (date === today ? ' 今天' : '')"
            :class="{marked: schedule.days.has(date), current: date === today}" @click="selectedDate = date">
            {{ weekday[dayAt(date).getDay()] }}<strong>{{ dayAt(date).getDate() }}</strong>
          </button>
        </div>
        <div class="day-boundary">
          <button @click="open('boundary')" aria-haspopup="dialog"><Info aria-hidden="true" />依起床時間分日</button>
          <span v-if="wake || nextWake">{{ wake ? displayTime(wake) : '起床未記' }} ～ {{ nextWake ? displayTime(nextWake) : '下次起床' }}</span>
        </div>
        <div v-if="wake?.carried || nextWake?.carried" class="pending-wake">
          <span>{{ wake?.carried ? '這天' : '隔日' }}暫時沿用前一天的起床時間。</span>
          <button @click="open('entry', null, 'wake', wake?.carried ? selectedDate : tomorrow)">補登起床時間</button>
        </div>
        <Trend v-if="showTrend" :week="calendar" :today="today" :schedule="schedule" @open-diary="openDiaryForDate" />
        <section class="records" v-else>
          <div class="row">
            <h3>{{ isToday ? '今日紀錄' : (day.getMonth()+1) + ' 月 ' + day.getDate() + ' 日紀錄' }}
              <span class="count">{{ records.length }}</span>
            </h3>
            <button class="sort" @click="newest = !newest">
              <component :is="newest ? ArrowDownWideNarrow : ArrowUpNarrowWide" />
              {{ newest ? '最新在前' : '最早在前' }}
            </button>
          </div>
          <div class="empty" v-if="!records.length">
            <img src="/fluent/memo.png" alt="">
            <strong>{{ isToday ? '今天' : '這天' }}還沒有紀錄</strong>
            <p>點選「新增紀錄」，寫下第一筆日誌吧！</p>
          </div>
          <button class="record" v-for="item in records" :key="item.id" @click="open('entry', item)">
            <span class="time"><EntryIcon :type="item.type" /><span><small v-if="item.date !== selectedDate">隔日</small>{{ item.time }}</span></span>
            <span class="detail">
              <strong>{{ labels[item.type] }}</strong>
              <small v-if="item.type === 'urine' && schedule.allocation.get(item.id).night" class="night-label">夜間</small>
              <small v-if="item === current.morningUrine" class="night-label">晨尿・尿量歸前一晚</small>
              <span v-if="item.estimate" class="estimate-label">體感{{ item.estimate }}・約 {{ item.volume }} mL</span>
              <span v-else-if="item.volume !== null">{{ item.volume }} mL</span>
              <span v-else-if="item.type === 'urine'">未測量</span>
              <small v-if="item.urge">{{ item.urge }}</small>
              <span class="note" v-if="item.note">{{ item.note }}</span>
            </span>
            <Pencil aria-label="編輯" />
          </button>
        </section>
      </article>
      <aside>
        <section class="panel summary">
          <h2><ChartPie />{{ isToday ? '今日概覽' : '當日概覽' }}</h2>
          <div v-if="!isToday" class="summary-date">{{ day.getMonth() + 1 }} 月 {{ day.getDate() }} 日概覽</div>
          <div class="routine">
            <button v-for="type in ['wake', 'sleep']" :key="type" :class="type" @click="openTime(type)"
              :aria-label="(current?.[type] ? '編輯' : '新增') + labels[type] + '時間'">
              <EntryIcon :type="type" />{{ labels[type] }}
              <strong v-if="current?.[type]">{{ displayTime(current[type]) }}</strong>
              <strong v-else-if="type === 'wake' && wake?.carried">{{ displayTime(wake) }}</strong>
              <Plus v-else />
            </button>
          </div>
          <div v-if="current?.sleep" class="sleep-time">
            <span>睡眠時長</span>
            <strong>{{ duration(current.minutes) }}</strong>
          </div>
          <small v-else-if="stats.count" class="period-hint">記下夜間就寢時間後，可查看白天與夜間排尿統計。</small>
          <div class="periods" v-if="current?.sleep">
            <div v-for="part in periods" :key="part.night">
              <span><component :is="part.night ? Moon : Sun" />{{ part.night ? '夜間' : '白天' }}排尿</span>
              <strong>{{ part.stats.count }} 次</strong>
              <span v-if="part.stats.total === null && part.stats.volumeCount">未測量</span>
              <span v-else>{{ part.stats.estimated ? '約 ' : '' }}{{ part.stats.total ?? 0 }} mL</span>
            </div>
            <small v-if="current.nextMorningUrine">晨尿的尿量計入前一晚，次數計入當天白天。</small>
          </div>
          <dl>
            <div><dt><i><Droplet /></i>排尿次數</dt><dd>{{ stats.count }} <span>次</span></dd></div>
            <div><dt><i><Beaker /></i>總排尿量</dt>
              <dd><span v-if="stats.estimated">約 </span>{{ stats.total ?? (stats.volumeCount ? '–' : 0) }} <span>mL</span></dd>
            </div>
            <div><dt><i><GlassWater /></i>喝水量</dt><dd>{{ stats.water ?? 0 }} <span>mL</span></dd></div>
            <div><dt><i><Clock3 /></i>{{ isToday ? '上次排尿' : '最後排尿' }}</dt><dd><span v-if="current?.latestUrine && current.latestUrine.date !== selectedDate">隔日 </span>{{ stats.latest || '--:--' }}</dd></div>
          </dl>
          <small v-if="stats.estimated" class="volume-breakdown">
            <template v-if="stats.measured">實測 {{ stats.measured }} 筆 · </template>估算 {{ stats.estimated }} 筆
          </small>
        </section>
        <section class="tip">
          <h3><PawPrint aria-hidden="true" />暖心小提醒</h3>
          <p>忙碌之餘，也別忘了停下來，<br>喝口水，讓自己休息一下。</p>
        </section>
      </aside>
    </div>
    <footer><LockKeyhole />你的資料只儲存在此瀏覽器中</footer>
  </main>

  <EntryForm v-if="modal === 'entry'" :key="editing?.id" :entry="editing" :initial-type="initialType" :date="initialDate" :today="today"
    :initial-note="initialNote" :schedule="schedule" :problem="problem" @edit="editRoutine" @close="modal = ''" @save="save" @remove="save(null)" />
  <Modal v-if="modal === 'boundary'" title="依起床時間分日" @close="modal = ''">
    <p>每個日誌日只能記錄一次起床和一次睡覺。已有紀錄時，點選原紀錄即可編輯。睡覺專指夜間就寢，不含午睡。</p>
    <p>每天以起床時間作為新一天的開始。起床前的喝水、排尿和睡覺都歸前一天。</p>
    <p>記下前晚睡覺和隔天起床時間後，起床後的第一泡尿（含起床當分鐘）算當天白天排尿一次，尿量歸前一晚，不增加夜尿次數。</p>
    <p>例如晚上 23:30 睡覺，隔天 02:30 排尿 150 mL，07:00 起床後第一次排尿 210 mL。前一晚的夜尿次數是 1 次，夜間尿量是 360 mL。</p>
    <table class="wake-rules">
      <caption>漏記與補登起床時間</caption>
      <thead>
        <tr><th scope="col">情況</th><th scope="col">分日方式</th></tr>
      </thead>
      <tbody>
        <tr><th scope="row">昨天有實際起床紀錄</th><td>沿用昨天的起床時間，限一天</td></tr>
        <tr><th scope="row">沒有可沿用的起床時間</th><td>按紀錄的實際日期分日</td></tr>
        <tr><th scope="row">補登起床時間後</th><td>依實際起床時間自動重算</td></tr>
      </tbody>
    </table>
  </Modal>
  <Modal v-if="modal === 'settings'" title="設定" @close="modal = ''">
    <h3>每週的第一天</h3>
    <div class="options">
      <button v-for="n in [1, 0]" :key="n" :aria-pressed="firstDay === n" @click="setWeekStart(n)">星期{{ weekday[n] }}</button>
    </div>
    <p class="error" v-if="problem">{{ problem }}</p>
    <h3 class="data-title">日誌資料</h3>
    <p>共 {{ entries.length }} 筆紀錄，僅儲存在這個瀏覽器。清除網站資料會刪除紀錄。匯出的 CSV 含有個人資料，請妥善保管。</p>
    <div class="data-buttons">
      <a class="secondary" href="/diary-template.csv" download><Download />下載空白 CSV 範本</a>
      <button class="secondary" :disabled="!!readError" @click="open('import')"><Upload />匯入過去紀錄</button>
      <button class="secondary" :disabled="!entries.length" @click="download"><Download />匯出全部紀錄（CSV）</button>
    </div>
  </Modal>
  <ImportDiary v-if="modal === 'import'" :entries="entries" :problem="problem"
    @confirm="importDiary" @clear="problem = ''" @close="modal = ''" />
  <Modal v-if="modal === 'date'" title="選擇日期" @close="modal = ''">
    <form @submit.prevent="selectedDate = $event.target.elements.date.value; modal = ''">
      <input type="date" name="date" aria-label="日期" required :value="selectedDate" :max="today">
      <div class="actions"><button class="primary">查看紀錄</button></div>
    </form>
  </Modal>
  <div class="toast" v-if="notice" role="status"><Check />{{ notice }}</div>
</template>
