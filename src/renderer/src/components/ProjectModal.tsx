import React, { useEffect, useState } from 'react'
import { FolderOpen, Plus, Trash2, X } from 'lucide-react'
import { useModalEscape } from '@renderer/components/ui/UiPrimitives'
import { useWorkbenchStore } from '@renderer/store/useWorkbenchStore'

/**
 * 新建与打开本地项目弹窗（支持一键删除项目防误删确认）
 */
export const ProjectModal: React.FC = () => {
  const {
    projectModalOpen,
    projectModalMode,
    projects,
    isLoading,
    errorMessage,
    openProjectModal,
    closeProjectModal,
    loadProjects,
    createProject,
    createSampleProject,
    importShdsArchive,
    openProject,
    deleteProject
  } = useWorkbenchStore()

  useModalEscape(projectModalOpen, closeProjectModal)

  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)

  const [name, setName] = useState('')
  const [clientName, setClientName] = useState('')
  const [address, setAddress] = useState('')
  const [description, setDescription] = useState('')
  const [scaleDenominator, setScaleDenominator] = useState(100)

  // 每次切换到“打开项目”页签时刷新本地项目列表
  useEffect(() => {
    if (projectModalOpen && projectModalMode === 'open') {
      void loadProjects()
    }
  }, [projectModalOpen, projectModalMode, loadProjects])

  if (!projectModalOpen) {
    return null
  }

  const handleCreateSubmit = async (event: React.FormEvent) => {
    event.preventDefault()
    const ok = await createProject({
      name,
      clientName: clientName || undefined,
      address: address || undefined,
      description: description || undefined,
      defaultScaleDenominator: scaleDenominator
    })
    if (ok) {
      setName('')
      setClientName('')
      setAddress('')
      setDescription('')
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-md"
      onClick={(e) => {
        if (e.target === e.currentTarget) closeProjectModal()
      }}
    >
      <div className="glass-modal animate-modal-in w-full max-w-lg overflow-hidden rounded-xl border border-cad-border/80 shadow-2xl">
        {/* 弹窗头部 */}
        <div className="flex items-center justify-between border-b border-cad-border/70 bg-cad-panelAlt/40 px-4 py-3">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => openProjectModal('create')}
              className={`flex items-center gap-1 rounded px-2.5 py-1 text-xs font-medium transition ${
                projectModalMode === 'create'
                  ? 'bg-cad-accent text-slate-950'
                  : 'text-cad-muted hover:text-cad-text'
              }`}
            >
              <Plus className="h-3.5 w-3.5" />
              <span>新建项目</span>
            </button>
            <button
              type="button"
              onClick={() => openProjectModal('open')}
              className={`flex items-center gap-1 rounded px-2.5 py-1 text-xs font-medium transition ${
                projectModalMode === 'open'
                  ? 'bg-cad-accent text-slate-950'
                  : 'text-cad-muted hover:text-cad-text'
              }`}
            >
              <FolderOpen className="h-3.5 w-3.5" />
              <span>打开已有项目 ({projects.length})</span>
            </button>
          </div>
          <button
            type="button"
            onClick={closeProjectModal}
            className="rounded p-1 text-cad-muted hover:bg-cad-panelAlt hover:text-cad-text"
            aria-label="关闭弹窗"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* 错误提示条 */}
        {errorMessage && (
          <div className="mx-4 mt-3 rounded border border-cad-danger/50 bg-cad-danger/10 px-3 py-2 text-xs text-cad-danger">
            {errorMessage}
          </div>
        )}

        {/* 页签内容 */}
        {projectModalMode === 'create' ? (
          <form onSubmit={handleCreateSubmit} className="space-y-3 p-4">
            <div>
              <label className="mb-1 block text-xs text-cad-text">
                项目名称 <span className="text-cad-danger">*</span>
              </label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="例如：滨江壹号院 180㎡ 无主灯智能设计"
                className="w-full rounded border border-cad-border bg-cad-bg px-3 py-1.5 text-xs text-cad-text placeholder:text-cad-muted/60 focus:border-cad-accent focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs text-cad-muted">业主/客户姓名</label>
                <input
                  type="text"
                  value={clientName}
                  onChange={(e) => setClientName(e.target.value)}
                  placeholder="可选"
                  className="w-full rounded border border-cad-border bg-cad-bg px-3 py-1.5 text-xs text-cad-text focus:border-cad-accent focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-cad-muted">默认比例尺</label>
                <select
                  value={scaleDenominator}
                  onChange={(e) => setScaleDenominator(Number(e.target.value))}
                  className="w-full rounded border border-cad-border bg-cad-bg px-3 py-1.5 text-xs text-cad-text focus:border-cad-accent focus:outline-none"
                >
                  <option value={50}>1:50（精细节点）</option>
                  <option value={100}>1:100（常规家装平面）</option>
                  <option value={150}>1:150（大平层/别墅）</option>
                </select>
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs text-cad-muted">项目地址</label>
              <input
                type="text"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="可选，用于施工交底封面与标题栏"
                className="w-full rounded border border-cad-border bg-cad-bg px-3 py-1.5 text-xs text-cad-text focus:border-cad-accent focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs text-cad-muted">备注说明</label>
              <textarea
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="可选，例如：全屋 Zigbee + 极窄磁吸轨道照明方案"
                className="w-full rounded border border-cad-border bg-cad-bg px-3 py-1.5 text-xs text-cad-text focus:border-cad-accent focus:outline-none"
              />
            </div>

            <div className="flex items-center justify-between gap-2 pt-2">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={isLoading}
                  onClick={() => void createSampleProject()}
                  className="rounded border border-cad-accent/40 bg-cad-accent/10 px-2.5 py-1.5 text-[11px] font-medium text-cad-accent hover:bg-cad-accent/20"
                >
                  生成四层样本项目
                </button>
                <button
                  type="button"
                  disabled={isLoading}
                  onClick={() => void importShdsArchive()}
                  className="rounded border border-cad-border px-2.5 py-1.5 text-[11px] text-cad-muted hover:text-cad-text"
                >
                  导入 .shds 归档
                </button>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={closeProjectModal}
                  className="rounded border border-cad-border px-3 py-1.5 text-xs text-cad-muted hover:text-cad-text"
                >
                  取消
                </button>
                <button
                  type="submit"
                  disabled={isLoading}
                  className="rounded bg-cad-accent px-4 py-1.5 text-xs font-semibold text-slate-950 transition hover:brightness-110 disabled:opacity-50"
                >
                  {isLoading ? '创建中...' : '创建并进入工作台'}
                </button>
              </div>
            </div>
          </form>
        ) : (
          <div className="max-h-[360px] space-y-2 overflow-y-auto p-4">
            {projects.length === 0 ? (
              <div className="rounded border border-dashed border-cad-border py-8 text-center text-xs text-cad-muted">
                本地尚无工程项目，请先点击左上角“新建项目”。
              </div>
            ) : (
              projects.map((proj) => {
                const isConfirming = confirmDeleteId === proj.id
                return (
                  <div
                    key={proj.id}
                    className="flex w-full items-center justify-between gap-2 rounded border border-cad-border bg-cad-bg px-3 py-2.5 transition hover:border-cad-accent"
                  >
                    <button
                      type="button"
                      disabled={isLoading}
                      onClick={() => void openProject(proj.id)}
                      className="min-w-0 flex-1 text-left"
                    >
                      <div className="truncate text-xs font-semibold text-cad-text">
                        {proj.name}
                      </div>
                      <div className="mt-0.5 truncate text-[11px] text-cad-muted">
                        {proj.clientName ? `业主: ${proj.clientName} · ` : ''}
                        {proj.floorCount} 个楼层 · 比例 1:{proj.defaultScaleDenominator}
                      </div>
                    </button>
                    <div className="flex shrink-0 items-center gap-2">
                      <span className="font-mono text-[10px] text-cad-muted">
                        {proj.updatedAt.slice(0, 10)}
                      </span>
                      {isConfirming ? (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              void deleteProject(proj.id)
                              setConfirmDeleteId(null)
                            }}
                            className="rounded bg-cad-danger px-2 py-1 text-[10px] font-semibold text-white"
                          >
                            确认删除
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="rounded border border-cad-border px-1.5 py-1 text-[10px] text-cad-muted"
                          >
                            取消
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(proj.id)}
                          className="rounded p-1 text-cad-muted hover:bg-cad-danger/15 hover:text-cad-danger"
                          title="删除此项目（含全部楼层与底图）"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                )
              })
            )}
          </div>
        )}
      </div>
    </div>
  )
}
