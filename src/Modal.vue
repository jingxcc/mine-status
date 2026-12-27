<script setup>
import { ref, onMounted, onBeforeUnmount } from 'vue'
import { X } from 'lucide-vue-next'

defineProps({ title: String })
defineEmits(['close'])
const box = ref()
onMounted(() => box.value.showModal())
onBeforeUnmount(() => box.value.close())
</script>

<template>
  <dialog ref="box" aria-labelledby="modal-title" @cancel.prevent="$emit('close')"
    @click.self="$emit('close')">
    <section class="dialog-body">
      <div class="row dialog-head">
        <h2 id="modal-title">{{ title }}</h2>
        <button class="icon-btn" type="button" aria-label="關閉" @click="$emit('close')"><X /></button>
      </div>
      <slot />
    </section>
  </dialog>
</template>
