import { create } from 'zustand'

interface CursorStoreState {
  cursorMm: { x: number; y: number }
  setCursorMm: (x: number, y: number) => void
}

/**
 * 高频鼠标毫米坐标专用轻量 Store（避免 mousemove 触发整个工作台 React 树重渲染）
 */
export const useCursorStore = create<CursorStoreState>((set) => ({
  cursorMm: { x: 0, y: 0 },
  setCursorMm: (x, y) => set({ cursorMm: { x, y } })
}))
