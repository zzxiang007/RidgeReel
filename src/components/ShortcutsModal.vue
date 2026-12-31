<script setup lang="ts">
import { Keyboard, X } from 'lucide-vue-next'
import { useProjectStore } from '@/stores/project'

const store = useProjectStore()

const groups = [
  {
    title: '播放与定位',
    items: [
      ['空格', '播放 / 暂停'],
      ['J / K / L', '倒放 / 暂停 / 正放'],
      ['← / →', '上一帧 / 下一帧'],
      ['Shift + ← / →', '后退 / 前进 1 秒'],
      ['↑ / ↓', '上一个 / 下一个剪辑点'],
      ['Home / End', '跳到开头 / 结尾'],
      ['F', '全屏预览']
    ]
  },
  {
    title: '片段编辑',
    items: [
      ['Ctrl + Z', '撤销'],
      ['Ctrl + Shift + Z', '重做'],
      ['S 或 Ctrl + B', '在播放头处分割'],
      ['Delete', '删除选中片段'],
      ['Shift + Delete', '波纹删除'],
      ['Ctrl + C / X / V', '复制 / 剪切 / 粘贴到播放头'],
      ['Ctrl + D', '创建副本'],
      ['Ctrl + A', '全选片段'],
      ['Alt + ← / →', '逐帧微移片段'],
      ['[ / ]', '把入点 / 出点修剪到播放头']
    ]
  },
  {
    title: '工具与时间线',
    items: [
      ['T', '添加文字'],
      ['Alt + R', '开始 / 停止旁白录音'],
      ['N', '开关吸附'],
      ['+ / -', '放大 / 缩小时间线'],
      ['\\', '适配全部时间线'],
      ['拖片段中间', '实时移动，越过相邻片段自动重排'],
      ['拖片段到任意轨', '跨轨移动，不挑轨道类型'],
      ['拖片段边缘', '修剪入点 / 出点'],
      ['Ctrl / Shift + 点选', '加选 / 连选片段'],
      ['在空白处拖动', '框选多个片段'],
      ['Esc', '取消当前拖动'],
      ['拖预览选框', '移动 / 缩放 / 旋转画面'],
      ['双击文字片段', '直接编辑文字'],
      ['拖分隔条', '调整面板与时间线，双击复位'],
      ['Ctrl + 滚轮', '以鼠标位置为中心缩放'],
      ['Shift + 滚轮', '上下滚动轨道'],
      ['Ctrl + E', '打开导出'],
      ['Ctrl + N', '新建工程'],
      ['? 或 F1', '打开快捷键面板']
    ]
  }
]
</script>

<template>
  <Teleport to="body">
    <div v-if="store.shortcutsOpen" class="modal-mask" @pointerdown.self="store.closeShortcuts()">
      <div class="modal shortcuts-modal" role="dialog" aria-modal="true" aria-label="快捷键">
        <header class="modal-head">
          <span class="modal-icon"><Keyboard :size="16" :stroke-width="1.8" /></span>
          <h3>快捷键</h3>
          <button class="icon-btn modal-close" title="关闭 (Esc)" @click="store.closeShortcuts()">
            <X :size="16" :stroke-width="1.9" />
          </button>
        </header>
        <div class="sc-body">
          <section v-for="g in groups" :key="g.title" class="sc-group">
            <h4>{{ g.title }}</h4>
            <ul>
              <li v-for="it in g.items" :key="it[0]">
                <kbd>{{ it[0] }}</kbd>
                <span>{{ it[1] }}</span>
              </li>
            </ul>
          </section>
        </div>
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
.shortcuts-modal {
  width: 900px;
  max-width: calc(100vw - 80px);
  padding: 16px 18px 18px;
  border-radius: 12px;
  background: var(--bg-elevated);
  border: 1px solid var(--line);
  box-shadow: var(--shadow-dialog);
  animation: dialogIn 0.16s var(--ease);
}
.modal-head {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 12px;
}
.modal-icon {
  width: 28px;
  height: 28px;
  border-radius: 8px;
  background: var(--accent-16);
  color: var(--accent);
  display: inline-flex;
  align-items: center;
  justify-content: center;
}
.modal-head h3 {
  flex: 1;
  font-size: 14px;
  font-weight: 600;
  color: var(--text-1);
}
.modal-close {
  margin-right: -4px;
}
.sc-body {
  display: grid;
  grid-template-columns: 1fr 1.28fr 1.4fr;
  gap: 18px;
}
.sc-group h4 {
  margin: 0 0 8px;
  font-size: 11px;
  font-weight: 600;
  color: var(--text-3);
  letter-spacing: 0.03em;
}
.sc-group ul {
  display: flex;
  flex-direction: column;
  gap: 7px;
}
.sc-group li {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 12px;
  color: var(--text-2);
}
.sc-group kbd {
  flex: none;
  min-width: 74px;
  padding: 3px 7px;
  border-radius: 6px;
  background: var(--bg-well);
  box-shadow: inset 0 0 0 1px var(--border-soft), 0 1px 0 rgba(0, 0, 0, 0.08);
  color: var(--text-1);
  font-family: var(--font-mono);
  font-size: 10.5px;
  text-align: center;
  white-space: nowrap;
}
</style>
