import React, { useState } from 'react'
import { Check, Pencil, Plus, Trash2, X } from 'lucide-react'
import { useModalEscape } from '@renderer/components/ui/UiPrimitives'
import { useWorkbenchStore } from '@renderer/store/useWorkbenchStore'

/**
 * 楼层管理弹窗（新增楼层、任意编辑名称/层高/吊顶高度、切换与确认删除楼层）
 */
export const FloorModal: React.FC = () => {
  const {
    floorModalOpen,
    setFloorModalOpen,
    activeProject,
    activeFloorId,
    createFloor,
    updateFloor,
    deleteFloor,
    switchFloor,
    errorMessage
  } = useWorkbenchStore()

  useModalEscape(floorModalOpen, () => setFloorModalOpen(false))

  const [newName, setNewName] = useState('')
  const [newElevationStr, setNewElevationStr] = useState('2800')
  const [newCeilingStr, setNewCeilingStr] = useState('2600')
  const [localError, setLocalError] = useState<string | null>(null)
  const [editingFloorId, setEditingFloorId] = useState<string | null>(null)
  const [editName, setEditName] = useState('')
  const [editElevationStr, setEditElevationStr] = useState('2800')
  const [editCeilingStr, setEditCeilingStr] = useState('2600')
  const [confirmDeleteFloorId, setConfirmDeleteFloorId] = useState<string | null>(null)

  if (!floorModalOpen || !activeProject) return null

  const validateHeights = (elevRaw: string, ceilRaw: string): { elev: number; ceil: number } | null => {
    const elev = Number.parseInt(elevRaw.trim(), 10)
    const ceil = Number.parseInt(ceilRaw.trim(), 10)
    if (!Number.isFinite(elev) || elev < 1800 || elev > 12000) {
      setLocalError('结构层高需在 1800 ~ 12000 mm 之间')
      return null
    }
    if (!Number.isFinite(ceil) || ceil < 1600 || ceil > elev) {
      setLocalError(`完成吊顶高度需在 1600 ~ ${elev} mm 之间（不能高于结构层高）`)
      return null
    }
    setLocalError(null)
    return { elev, ceil }
  }

  const handleAddFloor = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!newName.trim()) {
      setLocalError('请输入楼层名称')
      return
    }
    const parsed = validateHeights(newElevationStr, newCeilingStr)
    if (!parsed) return

    const ok = await createFloor({
      name: newName.trim(),
      elevationMm: parsed.elev,
      ceilingHeightMm: parsed.ceil
    })
    if (ok) {
      setNewName('')
      setNewElevationStr('2800')
      setNewCeilingStr('2600')
    }
  }

  const handleSaveEditFloor = async (floorId: string) => {
    if (!editName.trim()) {
      setLocalError('楼层名称不能为空')
      return
    }
    const parsed = validateHeights(editElevationStr, editCeilingStr)
    if (!parsed) return

    await updateFloor({
      floorId,
      name: editName.trim(),
      elevationMm: parsed.elev,
      ceilingHeightMm: parsed.ceil
    })
    setEditingFloorId(null)
  }

  const displayError = localError ?? errorMessage

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-md"
      onClick={(e) => {
        if (e.target === e.currentTarget) setFloorModalOpen(false)
      }}
    >
      <div className="glass-modal animate-modal-in w-full max-w-lg overflow-hidden rounded-xl border border-cad-border/80 shadow-2xl">
        <div className="flex items-center justify-between border-b border-cad-border/70 bg-cad-panelAlt/40 px-4 py-3">
          <h3 className="text-xs font-semibold text-cad-text">
            楼层管理 — {activeProject.project.name}
          </h3>
          <button
            type="button"
            onClick={() => setFloorModalOpen(false)}
            className="btn-ghost rounded-lg p-1.5 text-cad-muted hover:text-cad-text"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {displayError && (
          <div className="mx-4 mt-3 rounded border border-cad-danger/50 bg-cad-danger/10 px-3 py-2 text-xs text-cad-danger">
            {displayError}
          </div>
        )}

        <div className="space-y-4 p-4 text-xs">
          {/* 已有楼层列表 */}
          <div className="max-h-60 space-y-2 overflow-y-auto">
            {activeProject.floors.map((floor) => {
              const isActive = floor.id === activeFloorId
              const isEditing = editingFloorId === floor.id
              const isConfirmingDel = confirmDeleteFloorId === floor.id
              return (
                <div
                  key={floor.id}
                  className={`rounded border px-3 py-2 ${
                    isActive
                      ? 'border-cad-accent bg-cad-accent/10'
                      : 'border-cad-border bg-cad-bg'
                  }`}
                >
                  {isEditing ? (
                    <div className="space-y-2">
                      <div className="grid grid-cols-3 gap-1.5">
                        <input
                          type="text"
                          value={editName}
                          onChange={(e) => setEditName(e.target.value)}
                          placeholder="楼层名称"
                          className="rounded border border-cad-border bg-cad-panel px-2 py-1 text-xs text-cad-text"
                        />
                        <input
                          type="number"
                          value={editElevationStr}
                          onChange={(e) => setEditElevationStr(e.target.value)}
                          title="结构层高 (mm)"
                          className="rounded border border-cad-border bg-cad-panel px-2 py-1 font-mono text-xs text-cad-text"
                        />
                        <input
                          type="number"
                          value={editCeilingStr}
                          onChange={(e) => setEditCeilingStr(e.target.value)}
                          title="吊顶高度 (mm)"
                          className="rounded border border-cad-border bg-cad-panel px-2 py-1 font-mono text-xs text-cad-text"
                        />
                      </div>
                      <div className="flex justify-end gap-1.5 text-[11px]">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingFloorId(null)
                            setLocalError(null)
                          }}
                          className="rounded border border-cad-border px-2 py-0.5 text-cad-muted hover:text-cad-text"
                        >
                          取消
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleSaveEditFloor(floor.id)}
                          className="flex items-center gap-1 rounded bg-cad-accent px-2 py-0.5 font-semibold text-slate-950"
                        >
                          <Check className="h-3 w-3" />
                          <span>保存层高</span>
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => void switchFloor(floor.id)}
                        className="flex-1 text-left"
                      >
                        <div className="font-semibold text-cad-text">{floor.name}</div>
                        <div className="font-mono text-[11px] text-cad-muted">
                          层高 {floor.elevationMm} mm · 吊顶 {floor.ceilingHeightMm} mm
                        </div>
                      </button>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingFloorId(floor.id)
                            setEditName(floor.name)
                            setEditElevationStr(String(floor.elevationMm))
                            setEditCeilingStr(String(floor.ceilingHeightMm))
                            setConfirmDeleteFloorId(null)
                          }}
                          className="flex items-center gap-1 rounded border border-cad-border px-2 py-0.5 text-[10px] text-cad-muted hover:border-cad-accent hover:text-cad-text"
                          title="编辑楼层名称与结构层高/吊顶高度"
                        >
                          <Pencil className="h-3 w-3" />
                          <span>编辑</span>
                        </button>
                        {activeProject.floors.length > 1 &&
                          (isConfirmingDel ? (
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => {
                                  void deleteFloor(floor.id)
                                  setConfirmDeleteFloorId(null)
                                }}
                                className="rounded bg-cad-danger px-2 py-0.5 text-[10px] font-semibold text-white"
                              >
                                确认删除
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteFloorId(null)}
                                className="rounded border border-cad-border px-1.5 py-0.5 text-[10px] text-cad-muted"
                              >
                                取消
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteFloorId(floor.id)}
                              className="rounded p-1 text-cad-muted hover:text-cad-danger"
                              title="删除该楼层"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          ))}
                      </div>
                    </div>
                  )}
                </div>
              )
            })}
          </div>

          {/* 新增楼层表单 */}
          <form
            onSubmit={handleAddFloor}
            className="space-y-2.5 rounded border border-cad-border bg-cad-panelAlt p-3"
          >
            <div className="font-semibold text-cad-text">新增楼层</div>
            <div className="grid grid-cols-3 gap-2">
              <input
                type="text"
                required
                placeholder="如：2F 二层"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                className="rounded border border-cad-border bg-cad-bg px-2.5 py-1.5 text-xs text-cad-text focus:border-cad-accent focus:outline-none"
              />
              <input
                type="number"
                min={1800}
                max={12000}
                value={newElevationStr}
                onChange={(e) => setNewElevationStr(e.target.value)}
                title="结构层高 (mm)"
                placeholder="层高 mm"
                className="rounded border border-cad-border bg-cad-bg px-2.5 py-1.5 font-mono text-xs text-cad-text focus:border-cad-accent focus:outline-none"
              />
              <input
                type="number"
                min={1600}
                max={12000}
                value={newCeilingStr}
                onChange={(e) => setNewCeilingStr(e.target.value)}
                title="完成吊顶高度 (mm)"
                placeholder="吊顶 mm"
                className="rounded border border-cad-border bg-cad-bg px-2.5 py-1.5 font-mono text-xs text-cad-text focus:border-cad-accent focus:outline-none"
              />
            </div>
            <div className="flex justify-end">
              <button
                type="submit"
                className="flex items-center gap-1 rounded bg-cad-accent px-3 py-1.5 font-semibold text-slate-950 hover:brightness-110"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>添加楼层并切换</span>
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  )
}
