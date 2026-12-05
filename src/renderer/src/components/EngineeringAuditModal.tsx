import React, { useMemo, useState } from 'react'
import {
  AlertTriangle,
  CheckCircle2,
  Crosshair,
  Info,
  ShieldAlert,
  Stethoscope
} from 'lucide-react'
import {
  runFloorEngineeringAudit,
  type AuditSeverity,
  type EngineeringAuditIssue
} from '@shared/engineering/engineeringAudit'
import { ModalShell, StatusBadge } from '@renderer/components/ui/UiPrimitives'
import { useWorkbenchStore } from '@renderer/store/useWorkbenchStore'

/**
 * 施工前「一键工程体检 / 避坑自检中心」弹窗
 * 扫描当前楼层强弱电防干扰、专线回路匹配、PoE供电、智能网关/开关/窗帘电源与湿区规范
 */
export const EngineeringAuditModal: React.FC = () => {
  const {
    auditModalOpen,
    setAuditModalOpen,
    activeProject,
    activeFloorId,
    rooms,
    drawings,
    cadEntities,
    devices,
    circuits,
    switchBindings,
    cableRuns,
    networkLinks,
    smartLinkages,
    lightingScenes,
    focusDeviceOnCanvas,
    setSelectedCableRunId,
    setWorkMode
  } = useWorkbenchStore()

  const [filterSeverity, setFilterSeverity] = useState<'all' | AuditSeverity>('all')

  const activeFloor = activeProject?.floors.find((f) => f.id === activeFloorId)

  const report = useMemo(() => {
    if (!activeFloor) return null
    const floorLayers =
      activeProject?.layers.filter((l) => l.floorId === activeFloor.id) ?? []
    return runFloorEngineeringAudit({
      floor: activeFloor,
      layers: floorLayers,
      rooms,
      drawings,
      cadEntities,
      devices,
      circuits,
      switchBindings,
      cableRuns,
      networkLinks,
      smartLinkages,
      lightingScenes
    })
  }, [
    activeFloor,
    activeProject?.layers,
    rooms,
    drawings,
    cadEntities,
    devices,
    circuits,
    switchBindings,
    cableRuns,
    networkLinks,
    smartLinkages,
    lightingScenes
  ])

  const filteredIssues = useMemo(() => {
    if (!report) return []
    if (filterSeverity === 'all') return report.issues
    return report.issues.filter((i) => i.severity === filterSeverity)
  }, [report, filterSeverity])

  if (!auditModalOpen || !report) return null

  const handleLocateIssue = (issue: EngineeringAuditIssue) => {
    if (issue.deviceId) {
      focusDeviceOnCanvas(issue.deviceId)
      setAuditModalOpen(false)
      return
    }
    if (issue.cableRunId) {
      setWorkMode('cad')
      setSelectedCableRunId(issue.cableRunId)
      setAuditModalOpen(false)
    }
  }

  return (
    <ModalShell
      open={auditModalOpen}
      onClose={() => setAuditModalOpen(false)}
      title={`${activeProject?.project.name ?? ''} (${report.floorName}) — 施工前一键体检`}
      subtitle="自动检测强弱电防干扰、专线回路匹配、孤儿灯具、智能网关与湿区用电安全"
      icon={<Stethoscope className="h-4 w-4" />}
      maxWidthClass="max-w-3xl"
      footer={
        <button
          type="button"
          onClick={() => setAuditModalOpen(false)}
          className="rounded-lg bg-cad-accent px-4 py-1.5 text-xs font-semibold text-slate-950"
        >
          关闭体检报告
        </button>
      }
    >
      {/* 顶部体检得分与严重级统计 */}
      <div className="mb-4 grid grid-cols-4 gap-2.5">
        <div className="panel-section flex flex-col justify-between p-3">
          <div className="text-[11px] text-cad-muted">施工健康评分</div>
          <div
            className={`mt-1 font-mono text-2xl font-bold ${
              report.score >= 85
                ? 'text-emerald-300'
                : report.score >= 60
                  ? 'text-amber-300'
                  : 'text-rose-300'
            }`}
          >
            {report.score} <span className="text-xs font-normal text-cad-muted">/ 100</span>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setFilterSeverity(filterSeverity === 'error' ? 'all' : 'error')}
          className={`panel-section p-3 text-left transition ${
            filterSeverity === 'error' ? 'border-rose-500/60 ring-1 ring-rose-500/30' : ''
          }`}
        >
          <div className="flex items-center gap-1 text-[11px] text-cad-muted">
            <ShieldAlert className="h-3.5 w-3.5 text-rose-400" />
            <span>致命安全/过载</span>
          </div>
          <div className="mt-1 font-mono text-xl font-bold text-rose-300">{report.errorCount}</div>
        </button>
        <button
          type="button"
          onClick={() => setFilterSeverity(filterSeverity === 'warning' ? 'all' : 'warning')}
          className={`panel-section p-3 text-left transition ${
            filterSeverity === 'warning' ? 'border-amber-500/60 ring-1 ring-amber-500/30' : ''
          }`}
        >
          <div className="flex items-center gap-1 text-[11px] text-cad-muted">
            <AlertTriangle className="h-3.5 w-3.5 text-amber-400" />
            <span>规范警告提醒</span>
          </div>
          <div className="mt-1 font-mono text-xl font-bold text-amber-300">
            {report.warningCount}
          </div>
        </button>
        <button
          type="button"
          onClick={() => setFilterSeverity(filterSeverity === 'info' ? 'all' : 'info')}
          className={`panel-section p-3 text-left transition ${
            filterSeverity === 'info' ? 'border-sky-500/60 ring-1 ring-sky-500/30' : ''
          }`}
        >
          <div className="flex items-center gap-1 text-[11px] text-cad-muted">
            <Info className="h-3.5 w-3.5 text-sky-400" />
            <span>现场交底建议</span>
          </div>
          <div className="mt-1 font-mono text-xl font-bold text-sky-300">{report.infoCount}</div>
        </button>
      </div>

      {/* 过滤条 */}
      <div className="mb-3 flex items-center justify-between text-[11px]">
        <div className="flex items-center gap-1.5">
          {(
            [
              { id: 'all', label: `全部问题 (${report.issues.length})` },
              { id: 'error', label: `错误 (${report.errorCount})` },
              { id: 'warning', label: `警告 (${report.warningCount})` },
              { id: 'info', label: `建议 (${report.infoCount})` }
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setFilterSeverity(item.id)}
              className={`rounded-md px-2.5 py-1 transition ${
                filterSeverity === item.id
                  ? 'bg-cad-accent font-semibold text-slate-950'
                  : 'bg-cad-panelAlt text-cad-muted hover:text-cad-text'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
        <span className="text-cad-muted">点击问题右侧「定位」可直接跳到图纸点位</span>
      </div>

      {/* 问题列表 */}
      {filteredIssues.length === 0 ? (
        <div className="panel-section flex flex-col items-center justify-center gap-2 py-10 text-center">
          <CheckCircle2 className="h-8 w-8 text-emerald-400" />
          <div className="text-sm font-semibold text-cad-text">当前筛选条件下未发现施工隐患</div>
          <div className="text-[11px] text-cad-muted">
            强弱电间距、回路规格、开关控灯与智能网关配置状态良好。
          </div>
        </div>
      ) : (
        <div className="space-y-2.5">
          {filteredIssues.map((issue) => (
            <div
              key={issue.id}
              className={`panel-section flex items-start justify-between gap-3 p-3 ${
                issue.severity === 'error'
                  ? 'border-rose-500/40'
                  : issue.severity === 'warning'
                    ? 'border-amber-500/40'
                    : 'border-sky-500/30'
              }`}
            >
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <StatusBadge
                    tone={
                      issue.severity === 'error'
                        ? 'rose'
                        : issue.severity === 'warning'
                          ? 'amber'
                          : 'cyan'
                    }
                  >
                    {issue.severity === 'error'
                      ? '必须处理'
                      : issue.severity === 'warning'
                        ? '建议核查'
                        : '施工提醒'}
                  </StatusBadge>
                  <StatusBadge tone="slate">{issue.category}</StatusBadge>
                  <span className="font-semibold text-cad-text">{issue.title}</span>
                </div>
                <p className="text-[11px] text-cad-muted">{issue.detail}</p>
                <p className="text-[11px] text-emerald-300">处置建议：{issue.suggestion}</p>
              </div>
              {(issue.deviceId || issue.cableRunId) && (
                <button
                  type="button"
                  onClick={() => handleLocateIssue(issue)}
                  className="flex shrink-0 items-center gap-1 rounded-md border border-cad-border bg-cad-bg px-2.5 py-1 text-[11px] font-medium text-cad-accent transition hover:border-cad-accent hover:bg-cad-accent/10"
                >
                  <Crosshair className="h-3.5 w-3.5" />
                  <span>定位</span>
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </ModalShell>
  )
}
