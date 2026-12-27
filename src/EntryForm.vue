<script setup>
import { computed, ref } from 'vue'
import { Check, Trash2 } from 'lucide-vue-next'
import Modal from './Modal.vue'
import EntryIcon from './EntryIcon.vue'
import { amounts, createEntryId, labels, levels, localDate, localTime, validEntry } from './diary'
import { isRoutine } from './schedule'

const props = defineProps({
  entry: Object, date: String, today: String, problem: String, initialType: String, initialNote: String, schedule: Object
})
const emit = defineEmits(['save', 'close', 'remove', 'edit'])
const form = ref(props.entry ? { ...props.entry, note: props.initialNote ?? props.entry.note } : {
  id: createEntryId(), type: props.initialType, date: props.date, time: localTime(), urge: '', note: ''
})
// Keep separate drafts so changing modes never turns an estimate into a measurement.
const estimating = ref(!!props.entry?.estimate)
const estimate = ref(props.entry?.estimate ?? '')
const estimatedVolume = ref(estimating.value ? props.entry.volume : null)
const volumes = ref({ urine: null, water: null })
if (!estimating.value) volumes.value[form.value.type] = form.value.volume ?? null
const isWater = computed(() => form.value.type === 'water')
const isUrine = computed(() => form.value.type === 'urine')
const error = ref('')
const deleting = ref(false)
const routineDate = computed(() => {
  const { date, time, type } = form.value
  if (props.entry || !isRoutine(form.value) || !date || !time) return null
  return type === 'wake' ? date : props.schedule.dateFor(date, time)
})
const existingRoutine = computed(() => {
  if (!routineDate.value) return null
  const day = props.schedule.days.get(routineDate.value)
  const type = form.value.type
  // A legacy nap still occupies a saved record even if excluded from night stats.
  return day?.[type] ?? day?.records.find(item => item.type === type)
})

// Keep notes separate when switching between a new entry and saved routines.
const routineNotes = ref(new Map())
const note = computed({
  get() {
    const entry = existingRoutine.value
    return entry ? routineNotes.value.get(entry) ?? entry.note : form.value.note
  },
  set(value) {
    if (existingRoutine.value) routineNotes.value.set(existingRoutine.value, value)
    else form.value.note = value
  }
})

function submit() {
  if (existingRoutine.value) return
  const isEstimate = isUrine.value && estimating.value
  if (isEstimate && !estimate.value) {
    error.value = '請選擇體感量「少、中、多」。'
    return
  }
  const volume = isEstimate ? estimatedVolume.value : volumes.value[form.value.type]
  const item = {
    ...form.value,
    note: form.value.note.trim(),
    volume: volume === '' || volume === undefined ? null : volume,
    urge: isUrine.value ? form.value.urge : ''
  }
  if (isEstimate) item.estimate = estimate.value
  else delete item.estimate
  const now = new Date()
  if (!validEntry(item)) error.value = isWater.value ? '請填寫大於 0 的整數喝水量（mL）。' : '請檢查日期、時間與排尿量。'
  else if (item.date + item.time > localDate(now) + localTime(now)) error.value = '紀錄時間不能晚於現在。'
  else emit('save', item)
}
</script>

<template>
  <Modal :title="deleting ? '刪除這筆紀錄？' : entry ? '編輯紀錄' : '新增紀錄'" @close="$emit('close')">
    <template v-if="deleting">
      <p>將刪除 {{ entry.date }} {{ entry.time }} 的{{ labels[entry.type] }}紀錄，刪除後無法復原。</p>
      <div class="actions">
        <button class="secondary" @click="deleting = false">取消</button>
        <button class="primary danger" @click="$emit('remove', entry.id)">確定刪除</button>
      </div>
    </template>
    <form v-else @submit.prevent="submit" @input="error = ''">
      <div class="options types" role="group" aria-label="紀錄類型">
        <button v-for="(label, type) in labels" :key="type" type="button" :aria-pressed="form.type === type"
          @click="form.type = type; error = ''"><EntryIcon :type="type" />{{ label }}</button>
      </div>
      <div class="fields">
        <label>日期<input type="date" required v-model="form.date" :max="today"></label>
        <label>{{ form.type === 'sleep' ? '夜間就寢' : labels[form.type] }}時間<input type="time" required v-model="form.time"></label>
      </div>
      <p v-if="form.type === 'sleep'">睡覺只記錄夜間就寢，不含午睡。跨午夜請填實際日期。</p>
      <p v-if="existingRoutine" role="status">
        <strong>{{ routineDate === today ? '今天' : '這天' }}已有{{ labels[form.type] }}紀錄（{{ existingRoutine.date }} {{ existingRoutine.time }}），請編輯原紀錄。</strong>
      </p>
      <div v-if="isUrine" class="row volume-header">
        <h3>排尿量</h3>
        <div class="options mode" role="group" aria-label="排尿量紀錄方式">
          <button type="button" :aria-pressed="!estimating" @click="estimating = false; error = ''">實測</button>
          <button type="button" :aria-pressed="estimating" @click="estimating = true; error = ''">體感估算</button>
        </div>
      </div>
      <template v-if="isUrine && estimating">
        <div class="options amounts" role="group" aria-label="體感量">
          <button v-for="amount in amounts" :key="amount" type="button" :aria-pressed="estimate === amount"
            @click="estimate = amount; error = ''">{{ amount }}</button>
        </div>
        <label class="volume estimated-volume">
          <span>約</span>
          <input v-model.number="estimatedVolume" type="number" required min="1" step="1"
            inputmode="numeric" aria-label="估算排尿量（mL）" placeholder="自行輸入估算量">
          <span>mL</span>
        </label>
      </template>
      <template v-else-if="isWater || isUrine">
        <label><template v-if="isWater">喝水量</template>
          <span class="volume"><input :key="form.type" v-model.number="volumes[form.type]" type="number"
            :aria-label="isWater ? '喝水量（mL）' : '實測排尿量（mL）'" required
            min="1" step="1" inputmode="numeric"
            :placeholder="isWater ? '輸入喝水量' : '輸入實測量'"><span>mL</span></span>
        </label>
        <div class="options">
          <button v-for="n in (isWater ? [150, 250, 350, 500] : [100, 200, 300, 400])" :key="n"
            type="button" :aria-pressed="volumes[form.type] === n"
            @click="volumes[form.type] = volumes[form.type] === n ? null : n">{{ n }}</button>
        </div>
      </template>
      <fieldset v-if="isUrine">
        <legend>尿意程度 <small>選填</small></legend>
        <div class="options">
          <button v-for="level in levels" :key="level" type="button" :aria-pressed="form.urge === level"
            @click="form.urge = form.urge === level ? '' : level">{{ level }}</button>
        </div>
      </fieldset>
      <label>備註 <small>選填</small>
        <textarea v-model="note" rows="2" maxlength="500" placeholder="有什麼想記下來的嗎？"></textarea>
      </label>
      <p v-if="error" class="error" role="alert">{{ error }}</p>
      <div class="actions">
        <button v-if="entry" class="delete" type="button" @click="deleting = true"><Trash2 /> 刪除</button>
        <button v-if="existingRoutine" class="primary" type="button" @click="emit('edit', existingRoutine, note)">編輯原紀錄</button>
        <button v-else class="primary" type="submit"><Check /> 儲存紀錄</button>
      </div>
    </form>
    <p v-if="problem" class="error" role="alert">{{ problem }}</p>
  </Modal>
</template>
