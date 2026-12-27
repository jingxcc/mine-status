<script setup>
import { computed, ref } from 'vue'
import { ChartNoAxesColumn } from 'lucide-vue-next'
import { dayAt } from './diary'

const props = defineProps({ week: Array, today: String, schedule: Object })
defineEmits(['open-diary'])

const MAX_BAR_HEIGHT = 130
const MIN_BAR_HEIGHT = 2

const selectedMetric = ref('count')
const descriptions = {
  count: '每日排尿次數',
  total: '每日總排尿量（mL），晨尿歸前一晚，「約」表示含體感估算',
  water: '每日喝水量（mL）'
}

const trendDays = computed(() => {
  return props.week.map(dateKey => {
    const date = dayAt(dateKey)
    const isFuture = dateKey > props.today
    const dailyStats = isFuture ? null : props.schedule.statsFor(dateKey)
    const metricValue = selectedMetric.value === 'count'
      ? dailyStats?.count || null
      : dailyStats?.[selectedMetric.value] ?? null
    const approximate = selectedMetric.value === 'total' && dailyStats?.estimated > 0

    return {
      dateKey,
      isFuture,
      label: `${date.getMonth() + 1}/${date.getDate()}`,
      approximate,
      metricValue
    }
  })
})

const maxMetricValue = computed(() => {
  const values = trendDays.value.map(day => day.metricValue ?? 0)
  return Math.max(1, ...values)
})

function getBarHeight(metricValue) {
  const ratio = (metricValue ?? 0) / maxMetricValue.value
  return Math.max(MIN_BAR_HEIGHT, ratio * MAX_BAR_HEIGHT)
}
</script>

<template>
  <div class="trend">
    <div class="row">
      <h3><ChartNoAxesColumn /> 週統計</h3>
      <div class="options">
        <button :aria-pressed="selectedMetric === 'count'" @click="selectedMetric = 'count'">次數</button>
        <button :aria-pressed="selectedMetric === 'total'" @click="selectedMetric = 'total'">尿量</button>
        <button :aria-pressed="selectedMetric === 'water'" @click="selectedMetric = 'water'">喝水量</button>
      </div>
    </div>
    <div class="chart" :class="{ water: selectedMetric === 'water' }">
      <button v-for="day in trendDays" :key="day.dateKey" :disabled="day.isFuture" @click="$emit('open-diary', day.dateKey)">
        <b><span v-if="day.approximate" class="approx">約</span>{{ day.metricValue ?? '–' }}</b>
        <span class="bar" :style="{ height: getBarHeight(day.metricValue) + 'px' }"></span>
        {{ day.label }}
      </button>
    </div>
    <p>{{ descriptions[selectedMetric] }}。點選日期可查看日誌。</p>
  </div>
</template>
