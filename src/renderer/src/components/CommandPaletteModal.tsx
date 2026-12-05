import React, { useEffect, useMemo, useState } from 'react'
import {
  Box,
  ClipboardList,
  Compass,
  Download,
  Droplet,
  FileUp,
  Hand,
  HardHat,
  Laptop,
  Layers,
  Moon,
  Mouse,
  Plus,
  Ruler,
  Search,
  ShieldAlert,
  Sparkles,
  Sun,
  Type,
  Wand2
} from 'lucide-react'
import { GbSymbolPreview } from '@renderer/components/ui/GbSymbolPreview'
import { KbdHint, StatusBadge, useModalEscape } from '@renderer/components/ui/UiPrimitives'
import { useWorkbenchStore } from '@renderer/store/useWorkbenchStore'

interface CommandEntry {
  id: string
  group: '常用工程动作' | '快速布置设备（选后点击图纸放置）'
  title: string
  subtitle: string
  keywords: string
  symbolCode?: string
  icon?: React.ReactNode
  shortcut?: string
  run: () => void
}

/**
 * 全局命令面板（Ctrl+K / Cmd+K）
 * 参考 Linear / Raycast / Figma Quick Actions，支持键盘上下选 + 回车一步执行操作或放设备
 */
export const CommandPaletteModal: React.FC = () => {
  const {
    commandPaletteOpen,
    setCommandPaletteOpen,
    activeProject,
    workMode,
    inputMode,
    theme,
    catalogItems,
    setWorkMode,
    toggleInputMode,
    toggleTheme,
    setActiveCadTool,
    setPlacingSkuId,
    setImportModalOpen,
    setBomModalOpen,
    setAuditModalOpen,
    setExportModalOpen,
    openProjectModal,
    autoGenerateFloorWiring,
    recognizeWallsOnFloor,
    cycleAnnotationDisplayMode,
    createSampleProject
  } = useWorkbenchStore()

  useModalEscape(commandPaletteOpen, () => setCommandPaletteOpen(false))

  const [query, setQuery] = useState('')
  const [cursor, setCursor] = useState(0)

  useEffect(() => {
    if (commandPaletteOpen) {
      setQuery('')
      setCursor(0)
    }
  }, [commandPaletteOpen])

  const allEntries = useMemo<CommandEntry[]>(() => {
    const actions: CommandEntry[] = [
      ...(activeProject
        ? [
            {
              id: 'act-auto-wire',
              group: '常用工程动作' as const,
              title: '一键全屋强弱电与水路自动走线',
              subtitle: '自动按配电箱/开关/弱电箱/总水阀生成横平竖直施工线',
              keywords: '一键 走线 自动 布线 水电 power weak pipe',
              icon: <Wand2 className="h-4 w-4 text-sky-400" />,
              run: () => void autoGenerateFloorWiring('all')
            },
            {
              id: 'act-recognize-walls',
              group: '常用工程动作' as const,
              title: '智能识别当前图纸墙体转 3D 白模墙',
              subtitle: '自动识别双线墙体并转入 A-WALL 图层，立即支持 3D 立体预览',
              keywords: '识墙 墙体 3d 识别 cad wall',
              icon: <Layers className="h-4 w-4 text-emerald-400" />,
              run: () => void recognizeWallsOnFloor()
            },
            {
              id: 'act-audit',
              group: '常用工程动作' as const,
              title: '施工前一键工程体检（强弱电/湿区/回路自检）',
              subtitle: '自动扫描超载回路、PoE超预算、缺配电箱、孤儿灯具与待核实预留',
              keywords: '体检 自检 审核 安全 报错 audit drc',
              icon: <ShieldAlert className="h-4 w-4 text-amber-400" />,
              run: () => setAuditModalOpen(true)
            },
            {
              id: 'act-measure',
              group: '常用工程动作' as const,
              title: '实时激光测距尺 (M)',
              subtitle: '两点即时量取斜距、ΔX 与 ΔY 毫米净距（不生成图纸标注）',
              keywords: '测距 测量 距离 尺子 measure dist',
              icon: <Ruler className="h-4 w-4 text-sky-400" />,
              shortcut: 'M',
              run: () => setActiveCadTool('measure')
            },
            {
              id: 'act-bom',
              group: '常用工程动作' as const,
              title: '打开「材料、开槽与一管几线」施工清单',
              subtitle: '查看 PVC/PPR 管材根数、电线卷数、86底盒与按房间分组清单',
              keywords: '材料 清单 开槽 一管几线 bom',
              icon: <ClipboardList className="h-4 w-4 text-emerald-400" />,
              run: () => setBomModalOpen(true)
            },
            {
              id: 'act-pipe-cold',
              group: '常用工程动作' as const,
              title: '绘制冷水管 (PPR DN20)',
              subtitle: '手动在图面折线绘制蓝色冷水给水管',
              keywords: '水管 冷水 ppr 给水 pipe',
              icon: <Droplet className="h-4 w-4 text-sky-400" />,
              run: () => setActiveCadTool('pipe_cold')
            },
            {
              id: 'act-pipe-hot',
              group: '常用工程动作' as const,
              title: '绘制热水保温管 (PPR DN20)',
              subtitle: '手动在图面折线绘制橙色热水管',
              keywords: '水管 热水 热水器 ppr pipe',
              icon: <Droplet className="h-4 w-4 text-orange-400" />,
              run: () => setActiveCadTool('pipe_hot')
            },
            {
              id: 'act-text',
              group: '常用工程动作' as const,
              title: '添加图纸文字说明标注',
              subtitle: '在图纸任意位置点击弹窗输字，支持选字号与颜色',
              keywords: '文字 标注 说明 备注 text',
              icon: <Type className="h-4 w-4 text-sky-400" />,
              shortcut: 'T',
              run: () => setActiveCadTool('text')
            },
            {
              id: 'act-anno',
              group: '常用工程动作' as const,
              title: '切换标注显示模式（全显 / 精简 / 暂时隐藏）',
              subtitle: '点位密集时可隐藏非选中设备标注，图面立刻清爽',
              keywords: '标注 隐藏 显示 精简 hide',
              icon: <HardHat className="h-4 w-4 text-amber-400" />,
              run: () => cycleAnnotationDisplayMode()
            },
            {
              id: 'act-import',
              group: '常用工程动作' as const,
              title: '导入户型底图 / CAD DXF / 多页 PDF',
              subtitle: '支持图片、PDF 选页与 DXF（锁定参考/可编辑两种模式）',
              keywords: '导入 底图 cad dxf pdf png',
              icon: <FileUp className="h-4 w-4 text-sky-400" />,
              run: () => setImportModalOpen(true)
            },
            {
              id: 'act-export',
              group: '常用工程动作' as const,
              title: '导出施工图与交付归档（DXF / PDF / 8表Excel）',
              subtitle: '自动输出设计总说明、集中说明、集中标注与原位标注',
              keywords: '导出 pdf dxf excel svg 总说明',
              icon: <Download className="h-4 w-4 text-sky-400" />,
              run: () => setExportModalOpen(true)
            }
          ]
        : [
            {
              id: 'act-sample',
              group: '常用工程动作' as const,
              title: '一键生成四层住宅验收样本工程',
              subtitle: '体验完整 2D 水电施工图、智能联动与 3D 灯光漫游效果',
              keywords: '样板 样本 示例 新建',
              icon: <Sparkles className="h-4 w-4 text-sky-400" />,
              run: () => void createSampleProject()
            }
          ]),
      {
        id: 'act-new-proj',
        group: '常用工程动作',
        title: '新建空白工程项目',
        subtitle: '自定义房屋名称与默认比例尺',
        keywords: '新建 项目 create',
        icon: <Plus className="h-4 w-4 text-cad-accent" />,
        run: () => openProjectModal('create')
      },
      {
        id: 'act-mode-cad',
        group: '常用工程动作',
        title: '切换至 CAD 专业制图模式',
        subtitle: `当前模式: ${workMode}`,
        keywords: '模式 cad 制图',
        icon: <Compass className="h-4 w-4 text-sky-400" />,
        run: () => setWorkMode('cad')
      },
      {
        id: 'act-mode-3d',
        group: '常用工程动作',
        title: '切换至 3D 室内白模与灯光预览模式',
        subtitle: '查看 3D 墙体、水电点位真实标高与立体管线',
        keywords: '模式 3d 光照 漫游 预览',
        icon: <Box className="h-4 w-4 text-emerald-400" />,
        run: () => setWorkMode('3d')
      },
      {
        id: 'act-pan-tool',
        group: '常用工程动作',
        title: '切换抓手平移工具 (H)',
        subtitle: '按住左键自由拖拽平移动画布，按 V 返回框选',
        keywords: '抓手 平移 拖图 移动 pan hand',
        icon: <Hand className="h-4 w-4 text-sky-400" />,
        shortcut: 'H',
        run: () => setActiveCadTool('pan')
      },
      {
        id: 'act-input-mode',
        group: '常用工程动作',
        title:
          inputMode === 'mouse'
            ? '切换为【触控板操作模式】'
            : '切换为【鼠标操作模式】',
        subtitle:
          inputMode === 'mouse'
            ? '双指滑动平移 · 双指捏合缩放 · 单指拖框选'
            : '左拖框选 · 滚轮缩放 · 右键/中键拖动平移',
        keywords: '鼠标 触控板 手势 框选 平移 mouse trackpad',
        icon:
          inputMode === 'mouse' ? (
            <Laptop className="h-4 w-4 text-emerald-400" />
          ) : (
            <Mouse className="h-4 w-4 text-sky-400" />
          ),
        run: () => toggleInputMode()
      },
      {
        id: 'act-theme',
        group: '常用工程动作',
        title: theme === 'dark' ? '切换为浅色打印预览主题' : '切换为专业暗色 CAD 主题',
        subtitle: '随时对照纸质打印出图视觉效果',
        keywords: '主题 浅色 暗色 打印 theme',
        icon:
          theme === 'dark' ? (
            <Sun className="h-4 w-4 text-amber-400" />
          ) : (
            <Moon className="h-4 w-4 text-sky-400" />
          ),
        run: () => toggleTheme()
      }
    ]

    const devices: CommandEntry[] = activeProject
      ? catalogItems.map((item) => ({
          id: `sku-${item.skuId}`,
          group: '快速布置设备（选后点击图纸放置）',
          title: item.modelName,
          subtitle: `${item.brandName} · ${item.symbolCode} · 默认 H=${item.defaultInstallHeightMm}mm`,
          keywords: `${item.modelName} ${item.brandName} ${item.symbolCode} ${item.skuCode} ${item.category}`,
          symbolCode: item.symbolCode,
          run: () => setPlacingSkuId(item.skuId)
        }))
      : []

    return [...actions, ...devices]
  }, [
    activeProject,
    autoGenerateFloorWiring,
    catalogItems,
    createSampleProject,
    cycleAnnotationDisplayMode,
    openProjectModal,
    recognizeWallsOnFloor,
    setActiveCadTool,
    setAuditModalOpen,
    setBomModalOpen,
    setExportModalOpen,
    setImportModalOpen,
    setPlacingSkuId,
    setWorkMode,
    inputMode,
    theme,
    toggleInputMode,
    toggleTheme,
    workMode
  ])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return allEntries.slice(0, 18)
    return allEntries
      .filter(
        (item) =>
          item.title.toLowerCase().includes(q) ||
          item.subtitle.toLowerCase().includes(q) ||
          item.keywords.toLowerCase().includes(q)
      )
      .slice(0, 24)
  }, [allEntries, query])

  useEffect(() => {
    setCursor(0)
  }, [query])

  const executeEntry = (entry: CommandEntry | undefined) => {
    if (!entry) return
    setCommandPaletteOpen(false)
    entry.run()
  }

  if (!commandPaletteOpen) return null

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/60 pt-[12vh] backdrop-blur-sm"
      onClick={() => setCommandPaletteOpen(false)}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.preventDefault()
            e.stopPropagation()
            setCommandPaletteOpen(false)
          } else if (e.key === 'ArrowDown') {
            e.preventDefault()
            setCursor((c) => Math.min(filtered.length - 1, c + 1))
          } else if (e.key === 'ArrowUp') {
            e.preventDefault()
            setCursor((c) => Math.max(0, c - 1))
          } else if (e.key === 'Enter') {
            e.preventDefault()
            executeEntry(filtered[cursor])
          }
        }}
        className="glass-modal animate-modal-in flex w-full max-w-xl flex-col overflow-hidden rounded-xl"
      >
        {/* 顶部搜索框 */}
        <div className="flex items-center gap-2.5 border-b border-cad-border/80 px-4 py-3">
          <Search className="h-4 w-4 shrink-0 text-cad-accent" />
          <input
            type="text"
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜索功能指令或设备点位（如：热水器 / 双控开关 / 识墙 / 水管 / 导出）..."
            className="flex-1 bg-transparent text-[13px] text-cad-text placeholder:text-cad-muted focus:outline-none"
          />
          <KbdHint>ESC</KbdHint>
        </div>

        {/* 匹配列表 */}
        <div className="max-h-[54vh] overflow-y-auto p-2">
          {filtered.length === 0 ? (
            <div className="py-10 text-center text-xs text-cad-muted">
              没有找到匹配 “{query}” 的命令或设备点位
            </div>
          ) : (
            filtered.map((entry, idx) => {
              const active = idx === cursor
              const showGroupHeader =
                idx === 0 || filtered[idx - 1].group !== entry.group
              return (
                <React.Fragment key={entry.id}>
                  {showGroupHeader && (
                    <div className="px-2.5 pb-1 pt-2 text-[10px] font-semibold uppercase tracking-wider text-cad-muted">
                      {entry.group}
                    </div>
                  )}
                  <button
                    type="button"
                    onMouseEnter={() => setCursor(idx)}
                    onClick={() => executeEntry(entry)}
                    className={`flex w-full items-center justify-between gap-3 rounded-lg px-2.5 py-2 text-left transition ${
                      active
                        ? 'bg-cad-accent/15 text-cad-text ring-1 ring-cad-accent/40'
                        : 'text-cad-text hover:bg-cad-panelAlt/70'
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      {entry.symbolCode ? (
                        <GbSymbolPreview symbolCode={entry.symbolCode} size={28} />
                      ) : (
                        <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-cad-border/70 bg-cad-bg">
                          {entry.icon}
                        </div>
                      )}
                      <div className="min-w-0">
                        <div className="truncate text-xs font-medium">{entry.title}</div>
                        <div className="truncate text-[10px] text-cad-muted">
                          {entry.subtitle}
                        </div>
                      </div>
                    </div>
                    <div className="shrink-0">
                      {entry.shortcut ? (
                        <KbdHint>{entry.shortcut}</KbdHint>
                      ) : entry.symbolCode ? (
                        <StatusBadge tone="cyan">点选放置</StatusBadge>
                      ) : (
                        <StatusBadge tone="slate">回车执行</StatusBadge>
                      )}
                    </div>
                  </button>
                </React.Fragment>
              )
            })
          )}
        </div>

        <div className="flex items-center justify-between border-t border-cad-border/80 bg-cad-panel/60 px-3 py-1.5 text-[10px] text-cad-muted">
          <span>↑↓ 选择 · Enter 立即执行</span>
          <span>随时按 Ctrl+K / ⌘K 呼出</span>
        </div>
      </div>
    </div>
  )
}
