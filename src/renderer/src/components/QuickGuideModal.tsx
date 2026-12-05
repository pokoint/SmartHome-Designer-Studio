import React from 'react'
import { HelpCircle, Keyboard, Mouse, Wand2 } from 'lucide-react'
import { KbdHint, ModalShell } from '@renderer/components/ui/UiPrimitives'
import { useWorkbenchStore } from '@renderer/store/useWorkbenchStore'

/**
 * 新手速查与快捷键指南弹窗（点击顶部 ? 按钮弹出）
 */
export const QuickGuideModal: React.FC = () => {
  const { quickGuideOpen, setQuickGuideOpen } = useWorkbenchStore()

  return (
    <ModalShell
      open={quickGuideOpen}
      onClose={() => setQuickGuideOpen(false)}
      title="新手上手与快捷操作指南"
      subtitle="零基础水电与智能家居出图全流程速查"
      icon={<HelpCircle className="h-4 w-4" />}
      maxWidthClass="max-w-3xl"
      footer={
        <button
          type="button"
          onClick={() => setQuickGuideOpen(false)}
          className="rounded-lg bg-cad-accent px-4 py-1.5 text-xs font-semibold text-slate-950"
        >
          知道了，开始画图
        </button>
      }
    >
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <div className="panel-section space-y-2.5 p-3">
          <div className="flex items-center gap-1.5 font-semibold text-cad-accent">
            <Wand2 className="h-4 w-4" />
            <span>小白 3 步出图法</span>
          </div>
          <ol className="space-y-2 text-[11px] leading-relaxed text-cad-muted">
            <li>
              <strong className="text-cad-text">1. 准备户型：</strong>点「导入底图」上传 DXF/PDF/图片；若选锁定底图，可在左侧目录点「解锁编辑」二次改图，点「识墙」自动转 3D 墙体。
            </li>
            <li>
              <strong className="text-cad-text">2. 摆设备连线：</strong>按 <KbdHint>⌘K</KbdHint> 搜设备直接放置；用「控灯连线」「智能联动」「一键全屋走线」自动画出电线与冷热水管。
            </li>
            <li>
              <strong className="text-cad-text">3. 体检、3D 与出图：</strong>点顶部「工程体检」排查强弱电与湿区隐患；点「材料与开槽」核对 4m 管、100m 线卷与造价预算；切至「3D 光照」预览白模效果并导出全套图纸。
            </li>
          </ol>
        </div>

        <div className="panel-section space-y-2.5 p-3">
          <div className="flex items-center gap-1.5 font-semibold text-emerald-300">
            <Mouse className="h-4 w-4" />
            <span>双套手势与 CAD 框选（底栏一键切换）</span>
          </div>
          <ul className="space-y-1.5 text-[11px] leading-relaxed text-cad-muted">
            <li>
              <strong className="text-sky-300">CAD 双色框选：</strong>选择模式(V)下在空白处直接左拖——
              <strong className="text-cad-text">向右拖蓝框(窗选)</strong>仅选全包含图元，
              <strong className="text-emerald-300">向左拖绿框(交叉选)</strong>接触即选中，按住 <KbdHint>Shift</KbdHint> 追加。
            </li>
            <li>
              <strong className="text-cad-text">鼠标模式：</strong>滚轮以光标为中心缩放；<strong className="text-cad-text">右键按住拖动</strong>或<strong className="text-cad-text">中键拖动</strong>平移图纸，右键原地短按弹菜单。
            </li>
            <li>
              <strong className="text-cad-text">触控板模式：</strong>双指滑动直接平移图纸；双指捏合（或 Ctrl+滚轮）缩放；单指拖框选。
            </li>
            <li>
              <strong className="text-cad-text">抓手拖图(H)：</strong>切至抓手工具后左键也可随时自由拖动整张图纸。
            </li>
          </ul>
        </div>

        <div className="panel-section space-y-2.5 p-3">
          <div className="flex items-center gap-1.5 font-semibold text-amber-300">
            <Keyboard className="h-4 w-4" />
            <span>常用快捷键</span>
          </div>
          <div className="space-y-2 text-[11px]">
            <ShortcutRow keys="V / H / M" label="切换框选 / 抓手拖图 / 实时激光测距尺" />
            <ShortcutRow keys="Ctrl / ⌘ + K" label="打开全局搜索与快速放设备" />
            <ShortcutRow keys="Ctrl / ⌘ + S" label="立即保存本地数据库" />
            <ShortcutRow keys="Ctrl / ⌘ + Z" label="撤销上一步绘墙/画线" />
            <ShortcutRow keys="F3 / F7 / F8" label="捕捉 / 背景网格 / 正交锁定" />
            <ShortcutRow keys="Esc" label="退出当前工具/取消放点" />
            <ShortcutRow keys="Delete" label="删除选中图元或设备" />
          </div>
        </div>
      </div>
    </ModalShell>
  )
}

const ShortcutRow: React.FC<{ keys: string; label: string }> = ({ keys, label }) => (
  <div className="flex items-center justify-between gap-2">
    <span className="text-cad-muted">{label}</span>
    <KbdHint>{keys}</KbdHint>
  </div>
)
