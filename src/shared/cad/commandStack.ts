import type { CadEntityGeometry, CadEntityRecord, PointMm } from '../types/domain'

/**
 * Command Pattern 撤销重做栈（规则 02：上限 100 步，支持 Ctrl+Z / Ctrl+Shift+Z）
 * 采用纯函数不可变状态设计，便于单元测试与前端 Store 直接复用
 */

export interface EditorCommand<TState> {
  /** 命令中文描述（用于界面反馈） */
  readonly label: string
  /** 正向执行，返回新状态 */
  execute: (state: TState) => TState
  /** 逆向撤销，返回旧状态 */
  undo: (state: TState) => TState
}

/** 通用命令历史管理器 */
export class CommandHistory<TState> {
  private undoStack: EditorCommand<TState>[] = []
  private redoStack: EditorCommand<TState>[] = []

  constructor(private readonly maxSteps: number = 100) {}

  /** 执行新命令并入栈（同时清空重做栈） */
  execute(command: EditorCommand<TState>, currentState: TState): TState {
    const nextState = command.execute(currentState)
    this.undoStack.push(command)
    // 超出上限时丢弃最早的历史记录
    if (this.undoStack.length > this.maxSteps) {
      this.undoStack.shift()
    }
    this.redoStack = []
    return nextState
  }

  /** 撤销最近一步操作 */
  undo(currentState: TState): { state: TState; command: EditorCommand<TState> | null } {
    const command = this.undoStack.pop()
    if (!command) {
      return { state: currentState, command: null }
    }
    const prevState = command.undo(currentState)
    this.redoStack.push(command)
    return { state: prevState, command }
  }

  /** 重做最近被撤销的操作 */
  redo(currentState: TState): { state: TState; command: EditorCommand<TState> | null } {
    const command = this.redoStack.pop()
    if (!command) {
      return { state: currentState, command: null }
    }
    const nextState = command.execute(currentState)
    this.undoStack.push(command)
    return { state: nextState, command }
  }

  canUndo(): boolean {
    return this.undoStack.length > 0
  }

  canRedo(): boolean {
    return this.redoStack.length > 0
  }

  undoCount(): number {
    return this.undoStack.length
  }

  redoCount(): number {
    return this.redoStack.length
  }

  clear(): void {
    this.undoStack = []
    this.redoStack = []
  }
}

// ---------------------------------------------------------------------------
// CAD 矢量图元具体命令实现
// ---------------------------------------------------------------------------

/** 批量新增图元命令 */
export class AddEntitiesCommand implements EditorCommand<CadEntityRecord[]> {
  public readonly label: string
  private readonly addedIds: Set<string>

  constructor(
    private readonly entitiesToAdd: readonly CadEntityRecord[],
    label: string = '新增图形'
  ) {
    this.label = label
    this.addedIds = new Set(entitiesToAdd.map((e) => e.id))
  }

  execute(state: CadEntityRecord[]): CadEntityRecord[] {
    const existingIds = new Set(state.map((e) => e.id))
    const appended = this.entitiesToAdd.filter((e) => !existingIds.has(e.id))
    return [...state, ...appended]
  }

  undo(state: CadEntityRecord[]): CadEntityRecord[] {
    return state.filter((e) => !this.addedIds.has(e.id))
  }
}

/** 批量删除图元命令（保留原有顺序与位置用于完美恢复） */
export class RemoveEntitiesCommand implements EditorCommand<CadEntityRecord[]> {
  public readonly label: string
  private readonly removedIds: Set<string>

  constructor(
    private readonly removedEntities: readonly CadEntityRecord[],
    label: string = '删除图形'
  ) {
    this.label = label
    this.removedIds = new Set(removedEntities.map((e) => e.id))
  }

  execute(state: CadEntityRecord[]): CadEntityRecord[] {
    return state.filter((e) => !this.removedIds.has(e.id))
  }

  undo(state: CadEntityRecord[]): CadEntityRecord[] {
    const existingIds = new Set(state.map((e) => e.id))
    const restored = this.removedEntities.filter((e) => !existingIds.has(e.id))
    return [...state, ...restored]
  }
}

/** 对单个几何体执行毫米级平移 */
export function translateGeometry(
  geometry: CadEntityGeometry,
  dxMm: number,
  dyMm: number
): CadEntityGeometry {
  const shift = (pt: PointMm): PointMm => ({
    xMm: pt.xMm + dxMm,
    yMm: pt.yMm + dyMm
  })

  switch (geometry.type) {
    case 'line':
    case 'wall':
    case 'dim':
      return {
        ...geometry,
        start: shift(geometry.start),
        end: shift(geometry.end)
      }
    case 'polyline':
      return {
        ...geometry,
        points: geometry.points.map(shift)
      }
    case 'rect':
      return {
        ...geometry,
        xMm: geometry.xMm + dxMm,
        yMm: geometry.yMm + dyMm
      }
    case 'arc':
      return {
        ...geometry,
        center: shift(geometry.center)
      }
    case 'text':
      return {
        ...geometry,
        position: shift(geometry.position)
      }
  }
}

/** 批量平移图元命令 */
export class MoveEntitiesCommand implements EditorCommand<CadEntityRecord[]> {
  public readonly label: string
  private readonly targetIds: Set<string>

  constructor(
    entityIds: readonly string[],
    private readonly dxMm: number,
    private readonly dyMm: number,
    label: string = '移动图形'
  ) {
    this.label = label
    this.targetIds = new Set(entityIds)
  }

  execute(state: CadEntityRecord[]): CadEntityRecord[] {
    const now = new Date().toISOString()
    return state.map((entity) =>
      this.targetIds.has(entity.id)
        ? {
            ...entity,
            geometry: translateGeometry(entity.geometry, this.dxMm, this.dyMm),
            updatedAt: now
          }
        : entity
    )
  }

  undo(state: CadEntityRecord[]): CadEntityRecord[] {
    const now = new Date().toISOString()
    return state.map((entity) =>
      this.targetIds.has(entity.id)
        ? {
            ...entity,
            geometry: translateGeometry(entity.geometry, -this.dxMm, -this.dyMm),
            updatedAt: now
          }
        : entity
    )
  }
}

/** 更新单个图元属性或几何命令 */
export class UpdateEntityCommand implements EditorCommand<CadEntityRecord[]> {
  public readonly label: string

  constructor(
    private readonly before: CadEntityRecord,
    private readonly after: CadEntityRecord,
    label: string = '修改图形属性'
  ) {
    this.label = label
  }

  execute(state: CadEntityRecord[]): CadEntityRecord[] {
    return state.map((entity) => (entity.id === this.after.id ? this.after : entity))
  }

  undo(state: CadEntityRecord[]): CadEntityRecord[] {
    return state.map((entity) => (entity.id === this.before.id ? this.before : entity))
  }
}
