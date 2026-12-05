import { describe, expect, it } from 'vitest'
import {
  AddEntitiesCommand,
  CommandHistory,
  MoveEntitiesCommand,
  RemoveEntitiesCommand,
  UpdateEntityCommand
} from '../../src/shared/cad/commandStack'
import type { CadEntityRecord } from '../../src/shared/types/domain'

function makeSampleLine(id: string, x1: number): CadEntityRecord {
  const now = '2026-12-03T00:00:00.000Z'
  return {
    id,
    floorId: 'f1',
    layerId: 'l1',
    entityType: 'line',
    geometry: {
      type: 'line',
      start: { xMm: x1, yMm: 0 },
      end: { xMm: x1 + 1000, yMm: 0 }
    },
    style: {},
    source: 'manual',
    createdAt: now,
    updatedAt: now
  }
}

/**
 * Command Pattern Undo/Redo 栈单元测试（上限 100 步）
 */
describe('Command Pattern 撤销重做栈', () => {
  it('支持 Add / Move / Update / Remove 完整撤销与重做，新命令自动清空重做栈', () => {
    const history = new CommandHistory<CadEntityRecord[]>(100)
    let state: CadEntityRecord[] = []

    const line1 = makeSampleLine('e1', 0)
    state = history.execute(new AddEntitiesCommand([line1]), state)
    expect(state).toHaveLength(1)

    state = history.execute(new MoveEntitiesCommand(['e1'], 500, 200), state)
    expect(state[0].geometry.type).toBe('line')
    if (state[0].geometry.type === 'line') {
      expect(state[0].geometry.start).toEqual({ xMm: 500, yMm: 200 })
    }

    const updated: CadEntityRecord = {
      ...state[0],
      style: { colorHex: '#38BDF8' }
    }
    state = history.execute(new UpdateEntityCommand(state[0], updated), state)
    expect(state[0].style.colorHex).toBe('#38BDF8')

    state = history.execute(new RemoveEntitiesCommand(state), state)
    expect(state).toHaveLength(0)

    // 连续撤销 2 步：恢复删除与样式修改
    state = history.undo(state).state
    expect(state).toHaveLength(1)
    expect(state[0].style.colorHex).toBe('#38BDF8')

    state = history.undo(state).state
    expect(state[0].style.colorHex).toBeUndefined()
    expect(history.canRedo()).toBe(true)

    // 执行新命令必须清空 redo 栈
    const line2 = makeSampleLine('e2', 2000)
    state = history.execute(new AddEntitiesCommand([line2]), state)
    expect(state).toHaveLength(2)
    expect(history.canRedo()).toBe(false)

    // 再次撤销后重做
    state = history.undo(state).state
    expect(state).toHaveLength(1)
    state = history.redo(state).state
    expect(state).toHaveLength(2)
  })

  it('超过 100 步上限时自动裁剪最旧命令', () => {
    const history = new CommandHistory<CadEntityRecord[]>(100)
    let state: CadEntityRecord[] = []

    for (let i = 0; i < 105; i += 1) {
      state = history.execute(new AddEntitiesCommand([makeSampleLine(`e-${i}`, i * 10)]), state)
    }

    expect(state).toHaveLength(105)
    expect(history.undoCount()).toBe(100)
  })
})
