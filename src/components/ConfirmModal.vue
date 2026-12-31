<script setup lang="ts">
import { useProjectStore } from '@/stores/project'

const store = useProjectStore()
</script>

<template>
  <Teleport to="body">
    <div v-if="store.newOpen" class="modal-mask" @pointerdown.self="store.cancelNew()">
      <div class="modal confirm-modal" role="alertdialog" aria-modal="true" aria-label="新建工程">
        <h3>新建工程</h3>
        <p>新建工程会清空当前工程，素材文件不受影响。</p>
        <footer class="modal-foot">
          <button class="btn-secondary" @click="store.cancelNew()">取消</button>
          <button class="btn-primary danger" @click="store.confirmNew()">新建工程</button>
        </footer>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.modal-mask {
  position: fixed;
  inset: 0;
  z-index: 100;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(0, 0, 0, 0.28);
}
.confirm-modal {
  width: 360px;
  padding: 18px 18px 16px;
  border-radius: 12px;
  background: var(--bg-elevated);
  border: 1px solid var(--line);
  box-shadow: var(--shadow-dialog);
  animation: dialogIn 0.16s var(--ease);
}
.confirm-modal h3 {
  font-size: 14px;
  font-weight: 600;
  color: var(--text-1);
}
.confirm-modal p {
  margin-top: 8px;
  font-size: 12.5px;
  line-height: 1.6;
  color: var(--text-2);
}
.modal-foot {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 18px;
}
.modal-foot .btn-primary,
.modal-foot .btn-secondary {
  min-width: 72px;
}
.btn-primary.danger {
  background: var(--danger);
}
.btn-primary.danger:hover {
  background: #e31b2b;
}
.btn-primary.danger:active {
  background: #b80012;
}
</style>
