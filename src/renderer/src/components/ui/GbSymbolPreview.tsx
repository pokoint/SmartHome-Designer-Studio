import React from 'react'
import { getGbSymbol } from '@shared/symbols/gbCatalog'

const CATEGORY_COLOR_MAP: Record<string, string> = {
  light: '#FBBF24',
  switch: '#38BDF8',
  socket: '#FB7185',
  curtain: '#FB923C',
  sensor: '#A78BFA',
  network: '#34D399',
  gateway: '#818CF8',
  water_hvac: '#22D3EE'
}

/**
 * 实时矢量国标符号微缩预览图标（直接由 GB_SYMBOL_CATALOG 原语渲染为高精度 SVG）
 * 应用于设备列表卡片、Ctrl+K 全局搜索项、属性面板与工作台欢迎页
 */
export const GbSymbolPreview: React.FC<{
  symbolCode: string
  size?: number
  className?: string
}> = ({ symbolCode, size = 28, className = '' }) => {
  const spec = getGbSymbol(symbolCode)
  const color = CATEGORY_COLOR_MAP[spec.category] ?? '#38BDF8'

  return (
    <div
      className={`flex shrink-0 items-center justify-center rounded-lg border border-cad-border/70 bg-cad-bg/90 shadow-inner ${className}`}
      style={{ width: size, height: size }}
      title={`${spec.code} · ${spec.name}`}
    >
      <svg
        width={Math.max(16, size - 6)}
        height={Math.max(16, size - 6)}
        viewBox="-16 -16 32 32"
        className="overflow-visible"
      >
        {spec.primitives.map((prim, idx) => {
          if (prim.kind === 'circle') {
            return (
              <circle
                key={idx}
                cx={prim.cx}
                cy={prim.cy}
                r={prim.r}
                stroke={color}
                strokeWidth={1.7}
                fill={prim.filled ? color : 'none'}
              />
            )
          }
          if (prim.kind === 'line') {
            const pts: string[] = []
            for (let i = 0; i < prim.points.length; i += 2) {
              pts.push(`${prim.points[i]},${prim.points[i + 1]}`)
            }
            return (
              <polyline
                key={idx}
                points={pts.join(' ')}
                fill="none"
                stroke={color}
                strokeWidth={1.7}
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeDasharray={prim.dashed ? '3 2' : undefined}
              />
            )
          }
          if (prim.kind === 'rect') {
            return (
              <rect
                key={idx}
                x={prim.x}
                y={prim.y}
                width={prim.width}
                height={prim.height}
                rx={prim.cornerRadius ?? 0}
                fill="none"
                stroke={color}
                strokeWidth={1.6}
              />
            )
          }
          if (prim.kind === 'arc') {
            const r = Math.max(1, prim.r)
            const a1 = (prim.startAngle * Math.PI) / 180
            const a2 = (prim.endAngle * Math.PI) / 180
            const x1 = prim.cx + r * Math.cos(a1)
            const y1 = prim.cy + r * Math.sin(a1)
            const x2 = prim.cx + r * Math.cos(a2)
            const y2 = prim.cy + r * Math.sin(a2)
            const largeArc = Math.abs(prim.endAngle - prim.startAngle) > 180 ? 1 : 0
            return (
              <path
                key={idx}
                d={`M ${x1} ${y1} A ${r} ${r} 0 ${largeArc} 1 ${x2} ${y2}`}
                fill="none"
                stroke={color}
                strokeWidth={1.6}
                strokeDasharray={prim.dashed ? '3 2' : undefined}
              />
            )
          }
          if (prim.kind === 'text') {
            return (
              <text
                key={idx}
                x={prim.x}
                y={prim.y + prim.fontSize * 0.8}
                fill={color}
                fontSize={Math.max(5, prim.fontSize)}
                fontWeight="bold"
                fontFamily="monospace"
              >
                {prim.text}
              </text>
            )
          }
          return null
        })}
      </svg>
    </div>
  )
}
