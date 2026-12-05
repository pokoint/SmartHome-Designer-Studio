import type { DesktopApi } from './index'

/**
 * 为前端渲染层（Renderer）扩展全局 Window.api 类型声明
 */
declare global {
  interface Window {
    api: DesktopApi
  }
}

export {}
