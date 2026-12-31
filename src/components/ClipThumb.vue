<script setup lang="ts">
import { computed } from 'vue'
import { SCENE_IMAGES } from '@/ui/media'

const props = withDefaults(defineProps<{ src?: string; scene?: number; portrait?: boolean; contain?: boolean }>(), {
  src: '',
  scene: 0,
  portrait: false,
  contain: false
})

const url = computed(() => props.src || SCENE_IMAGES[Math.abs(props.scene) % SCENE_IMAGES.length])
</script>

<template>
  <img class="clip-thumb" :class="{ portrait, contain }" :src="url" alt="" draggable="false" />
</template>

<style scoped>
.clip-thumb {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
  object-position: center;
  user-select: none;
}
.clip-thumb.portrait {
  object-position: center 42%;
}
.clip-thumb.contain {
  object-fit: contain;
}
</style>
