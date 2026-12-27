<script setup>
import { Droplet, GlassWater, MoonStar, Sunrise } from 'lucide-vue-next'

defineProps({ type: String })
const icons = { urine: Droplet, water: GlassWater, wake: Sunrise, sleep: MoonStar }
</script>

<template>
  <component :is="icons[type]" :class="['entry-icon', type]" aria-hidden="true" />
</template>
