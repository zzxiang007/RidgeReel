<script setup lang="ts">
import { computed } from 'vue'

const props = withDefaults(
  defineProps<{
    modelValue: number
    min?: number
    max?: number
    step?: number
    disabled?: boolean
  }>(),
  { min: 0, max: 100, step: 1, disabled: false }
)

const emit = defineEmits<{ (e: 'update:modelValue', v: number): void }>()

const fill = computed(() => {
  const span = props.max - props.min || 1
  return `${Math.min(100, Math.max(0, ((props.modelValue - props.min) / span) * 100))}%`
})

function onInput(e: Event) {
  emit('update:modelValue', Number((e.target as HTMLInputElement).value))
}
</script>

<template>
  <input
    class="slider"
    type="range"
    :min="min"
    :max="max"
    :step="step"
    :value="modelValue"
    :disabled="disabled"
    :style="{ '--fill': fill }"
    @input="onInput"
  />
</template>
