/** @type {import('tailwindcss').Config} */
// Tailwind CSS 配置：仅扫描渲染进程 HTML 与 TSX/TS 文件
module.exports = {
  content: [
    './src/renderer/index.html',
    './src/renderer/src/**/*.{ts,tsx}'
  ],
  theme: {
    extend: {
      colors: {
        // 规则 05：专业暗色 CAD 主题色板
        cad: {
          bg: 'rgb(var(--cad-bg-rgb) / <alpha-value>)',
          panel: 'rgb(var(--cad-panel-rgb) / <alpha-value>)',
          panelAlt: 'rgb(var(--cad-panel-alt-rgb) / <alpha-value>)',
          border: 'rgb(var(--cad-border-rgb) / <alpha-value>)',
          text: 'rgb(var(--cad-text-rgb) / <alpha-value>)',
          muted: 'rgb(var(--cad-muted-rgb) / <alpha-value>)',
          accent: '#38BDF8',
          warning: '#F59E0B',
          danger: '#EF4444',
          success: '#22C55E'
        }
      },
      fontFamily: {
        mono: ['"JetBrains Mono"', '"Cascadia Code"', 'Consolas', 'monospace']
      }
    }
  },
  plugins: []
}
