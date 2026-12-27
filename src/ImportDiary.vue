<script setup>
import { computed, ref, shallowRef } from 'vue'
import { ClipboardPaste, Download, FileSpreadsheet, Upload } from 'lucide-vue-next'
import { fields, identify, layout, parseText, previewImport } from './import'
import { labels } from './diary'
import Modal from './Modal.vue'
import EntryIcon from './EntryIcon.vue'

const props = defineProps({ entries: Array, problem: String })
const emit = defineEmits(['close', 'confirm', 'clear'])
const sheets = shallowRef([])
const sheet = ref(0)
const filename = ref('')
const paste = ref('')
const year = ref(new Date().getFullYear())
const mapping = ref([])
const pending = ref(false)
const message = ref('')
const format = ref(null)
const input = ref()
const rows = computed(() => sheets.value[sheet.value]?.data ?? [])
const page = ref(0)
const size = 5
const preview = computed(() => {
  if (!format.value) return null
  try {
    return previewImport(rows.value, format.value, mapping.value, year.value, props.entries)
  } catch (error) {
    return { problem: error.message }
  }
})
const visible = computed(() => preview.value.additions.slice(page.value * size, (page.value + 1) * size))

function refresh() {
  page.value = 0
  emit('clear')
}
function chooseSheet() {
  refresh()
  format.value = null
  message.value = ''
  try {
    format.value = layout(rows.value)
    mapping.value = format.value.headers?.map(identify) ?? []
  } catch (error) {
    message.value = error.message
  }
}
function reset() {
  sheets.value = []
  sheet.value = 0
  format.value = null
  message.value = ''
  refresh()
}
async function load(file) {
  if (pending.value) return
  reset()
  pending.value = true
  filename.value = file?.name ?? '貼上的資料'
  const xlsx = file && /\.xlsx$/i.test(file.name)
  try {
    if (xlsx) {
      const {default: readExcelFile} = await import('read-excel-file/browser')
      sheets.value = await readExcelFile(file, { trim:false })
    } else {
      if (file && !/\.(csv|tsv|txt)$/i.test(file.name)) throw new Error('請選擇 .xlsx、.csv 或 .tsv 檔案。')
      const content = file ? new TextDecoder('utf-8', {fatal:true}).decode(await file.arrayBuffer()) : paste.value
      sheets.value = [{sheet: filename.value, data: parseText(content)}]
    }
    chooseSheet()
  } catch (error) {
    message.value = xlsx ? '無法讀取這個活頁簿，請確認是未加密的 .xlsx，或直接貼上儲存格。'
      : error instanceof TypeError ? '無法讀取文字，請用 UTF-8 儲存或直接貼上儲存格。' : error.message
  } finally {
    pending.value = false
  }
}
</script>

<template>
  <Modal title="匯入過去紀錄" @close="emit('close')">
    <div class="importer">
      <template v-if="!sheets.length">
        <a href="/diary-template.csv" download><Download />下載空白 CSV 範本</a>
        <p>範本從 <b>06:00 排到隔天 05:59</b>。第一列填開始日期，例如 12/19 欄的凌晨 2 點會記在 12/20。容量單位為 mL，沒有紀錄就留空。</p>
        <p>「排尿」欄實測只填數字，例如 <b>250</b>。估算請在同一格填入體感量和數字，例如 <b>少80、中180、多350</b>。</p>
        <p>同一時段喝水或排尿多次，用 <b>+</b> 分開，例如喝水 <b>120+50</b>、排尿 <b>55+少80</b>。每次各記一筆，時間相同。</p>
        <p>可選擇 Excel（.xlsx）或 CSV，也可以直接貼上 Google 試算表內容。資料只在此瀏覽器讀取。</p>
        <input ref="input" hidden type="file" accept=".xlsx,.csv,.tsv,.txt" aria-label="選擇檔案"
          @change="if ($event.target.files.length) load($event.target.files[0]); $event.target.value = ''">
        <button class="pick-file" :disabled="pending" @click="input.click()">
          <FileSpreadsheet />{{ pending ? '讀取中…' : '選擇 Excel 或 CSV 檔案' }}
        </button>
        <label>或貼上試算表內容
          <textarea v-model="paste" rows="4" placeholder="請連同日期、欄名和最左邊的時間欄一起複製貼上"></textarea>
        </label>
        <details class="guide">
          <summary>查看橫向表格範例</summary>
          <table>
            <thead><tr><th></th><th colspan="3">12/19</th><th colspan="3">12/20</th></tr>
            <tr><th>時間</th><th>喝水</th><th>排尿</th><th>備註</th><th>喝水</th><th>排尿</th><th>備註</th></tr></thead>
            <tbody>
              <tr><td>6</td><td>120</td><td>140</td><td>起床</td><td>100</td><td>中180</td><td>起床</td></tr>
              <tr><td>13</td><td>120+50</td><td>55+少80</td><td></td><td></td><td></td><td></td></tr>
              <tr><td>23</td><td></td><td></td><td>睡覺</td><td></td><td></td><td>睡覺</td></tr>
              <tr class="midnight"><td>0</td><td></td><td></td><td></td><td></td><td>90</td><td></td></tr>
              <tr><td>5</td><td></td><td>少80</td><td></td><td></td><td></td><td></td></tr>
            </tbody>
          </table>
          <p>時間可填 11 或 11:30，容量單位為 mL。一般備註會套用到該時段的每筆喝水和排尿紀錄。</p>
          <p>備註欄填「起床」或「睡覺」會新增獨立的作息紀錄，每個日誌日各限一次。睡覺只記夜間就寢，不含午睡。</p>
        </details>
        <p class="error" role="alert" v-if="message">{{ message }}</p>
        <div class="actions">
          <button class="primary" :disabled="!paste.trim() || pending" @click="load()"><ClipboardPaste />預覽貼上內容</button>
        </div>
      </template>
      <template v-else>
        <div class="row source"><strong>{{ filename }}</strong><button @click="reset">重新選擇</button></div>
        <label v-if="sheets.length > 1">工作表
          <select v-model="sheet" @change="chooseSheet">
            <option v-for="(s, i) in sheets" :value="i" :key="i">{{ s.sheet }}</option>
          </select>
        </label>
        <p v-if="message" class="error" role="alert">{{ message }}</p>
        <template v-if="format">
          <div class="row year" v-if="format.yearNeeded">
            <label for="year">未標年份的起始年</label>
            <input id="year" v-model.number="year" type="number" min="1000" max="9999" @input="refresh">
          </div>
          <label v-if="format.grid">表格起始時間（已辨識 {{ format.groups.length }} 組日期）
            <select v-model="format.startsAtSix" @change="refresh">
              <option :value="true">06:00 起，凌晨 0～5 點算隔天</option>
              <option :value="false">00:00 起，全部算表頭當天</option>
            </select>
          </label>
          <details v-else class="mapping" :open="!!preview.problem">
            <summary>核對欄位對應</summary>
            <label v-for="(column,i) in format.headers" :key="i">
              <span>{{ column || '第 ' + (i+1) + ' 欄' }}</span>
              <select v-model="mapping[i]" @change="refresh">
                <option value="">忽略</option>
                <option v-for="(name,key) in fields" :key="key" :value="key">{{ name }}</option>
              </select>
            </label>
          </details>
          <p class="error" role="alert" v-if="preview.problem">{{ preview.problem }}</p>
          <template v-else>
            <div class="import-totals" aria-live="polite">
              <div>可新增<strong>{{ preview.additions.length }}</strong></div>
              <div>重複<strong>{{ preview.duplicates.length }}</strong></div>
              <div>有問題<strong>{{ preview.errors.length }}</strong></div>
            </div>
            <details v-if="preview.errors.length" open class="issues">
              <summary>查看無法匯入的資料</summary>
              <p v-if="format.grid">容量有誤時，只略過填錯的那一格，包含格內用「+」分隔的所有容量。時間無效或晚於現在時，會略過該日期的整個時段。作息衝突時只略過有衝突的作息紀錄。</p>
              <ul><li v-for="(error,i) in preview.errors" :key="i">{{ error }}</li></ul>
            </details>
            <details v-if="preview.duplicates.length" class="issues">
              <summary>查看重複紀錄</summary>
              <ul><li v-for="({source,entry},i) in preview.duplicates" :key="i">
                {{ source }}・{{ entry.date }} {{ entry.time }} {{ labels[entry.type] }}
              </li></ul>
            </details>
            <template v-if="preview.additions.length">
              <div v-for="(entry,i) in visible" :key="i" class="preview-row">
                <EntryIcon :type="entry.type" />
                <div>{{ entry.date }}　{{ entry.time }}　{{ labels[entry.type] }}
                  <b v-if="entry.volume !== null">{{ entry.estimate ? entry.estimate + ' 約' : '' }} {{ entry.volume }} mL</b>
                  <small v-if="entry.urge || entry.note">{{ [entry.urge, entry.note].filter(Boolean).join(' · ') }}</small>
                </div>
              </div>
              <div class="row pages" v-if="preview.additions.length > size">
                <button :disabled="!page" @click="page--">上一頁</button>
                {{ page + 1 }} / {{ Math.ceil(preview.additions.length / size) }}
                <button :disabled="(page+1) * size >= preview.additions.length" @click="page++">下一頁</button>
              </div>
              <p>只新增有效紀錄，略過重複或有問題的資料。原有紀錄會保留，匯入後依起床時間重新分日。</p>
              <p class="error" v-if="problem" role="alert">{{ problem }}</p>
              <div class="actions">
                <button class="primary" @click="emit('confirm', preview.additions)"><Upload />確認匯入 {{ preview.additions.length }} 筆</button>
              </div>
            </template>
            <p v-else>沒有可新增的紀錄，原有資料未變更。</p>
          </template>
        </template>
      </template>
    </div>
  </Modal>
</template>

<style scoped>
.importer { font-size:14px }
.importer p { font-size:14px; margin:12px 0 }
input[hidden] { display:none }
.pick-file { background:#f3f7eb; border:1px dashed #a8bb8d; border-radius:14px; color:#526b42; width:100%; padding:20px 8px; margin:4px 0 20px; font-size:16px }
a, .source button, .pages button { color:var(--accent); display:inline-flex; align-items:center; gap:6px; text-decoration:none; min-height:34px }
details { margin-top:12px }
summary { cursor:pointer; font-weight:600; padding:6px 0 }
table { border-collapse:collapse; width:100%; font-size:12px; text-align:center; margin:8px 0 }
.midnight td { border-top:2px solid var(--orange) }
td, th { border:1px solid var(--line); padding:5px 1px }
.source { gap:12px; margin-bottom:8px }
.source strong { overflow-wrap:anywhere; min-width:0 }
.source button { flex-shrink:0 }
.year { margin-top:8px }
.year input { width:96px; margin:0; min-height:38px; padding:5px 8px }
select { margin:5px 0; width:100%; min-width:0; font:inherit; background:white; border:1px solid #eaded1; color:inherit; border-radius:9px; padding:8px }
.mapping label { display:grid; grid-template-columns:1fr 1fr; align-items:center; gap:8px; font-size:14px; font-weight:500; overflow-wrap:anywhere }
.import-totals { display:flex; padding:12px 0; margin:14px 0; border-radius:14px; text-align:center; background:#fff2e5; color:#89604a }
.import-totals div { flex:1 }
.import-totals div + div { border-left:1px solid #f3d7bd }
.import-totals strong { display:block; font-size:22px; color:#693c22 }
.preview-row { display:flex; align-items:center; gap:8px; padding:10px 0; font-size:14px; border-bottom:1px solid var(--line); font-variant-numeric:tabular-nums; overflow-wrap:anywhere }
.preview-row small { display:block; white-space:pre-wrap; color:var(--muted) }
.issues { margin:8px 0; color:#8d523b }
ul { margin:0; max-height:135px; overflow:auto; padding-left:20px; line-height:1.6 }
.pages { margin-top:6px }
.actions { margin-top:16px }
.primary:disabled { opacity:.55 }
</style>
