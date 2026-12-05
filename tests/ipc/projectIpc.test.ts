import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { createDatabase, type DatabaseHandle } from '../../src/main/db/client'
import { createProjectIpcHandlers } from '../../src/main/ipc/projectIpc'
import { ProjectService } from '../../src/main/services/projectService'
import { IPC_CHANNELS } from '../../src/shared/ipc/channels'

/**
 * Zod 白名单 IPC 契约全链路测试（tests/ipc/projectIpc.test.ts）
 * 覆盖：
 * 1. project:create / list / open 正常闭环与 9 个默认国标图层初始化
 * 2. 非法入参拦截并返回 VALIDATION_ERROR（不含堆栈信息）
 * 3. 打开不存在的项目返回 NOT_FOUND
 */

const tempDirs: string[] = []
const handles: DatabaseHandle[] = []

function setupIpcTestContext() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'shds-ipc-test-'))
  tempDirs.push(dir)
  const handle = createDatabase(path.join(dir, 'ipc-test.db'))
  handles.push(handle)

  const service = new ProjectService(handle.db)
  const handlers = createProjectIpcHandlers(service, () => ({
    appName: 'Smart Home Designer Studio',
    version: '0.1.0',
    platform: 'win32',
    userDataPath: 'C:\\Users\\Test\\AppData\\Roaming\\SmartHomeDesigner'
  }))

  return { handlers }
}

afterEach(() => {
  while (handles.length > 0) {
    handles.pop()?.close()
  }
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()
    if (dir && fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  }
})

describe('项目 IPC 契约与 Zod 校验门禁', () => {
  it('合法请求：创建项目 -> 列表查询 -> 打开项目全链路成功', async () => {
    const { handlers } = setupIpcTestContext()

    const createRes = await handlers[IPC_CHANNELS.PROJECT_CREATE]({
      name: '  汤臣一品 2801 智能照明  ',
      clientName: '张先生',
      address: '浦东新区花园石桥路',
      defaultScaleDenominator: 100
    })

    expect(createRes.ok).toBe(true)
    if (!createRes.ok) return

    expect(createRes.data.project.name).toBe('汤臣一品 2801 智能照明')
    expect(createRes.data.floors).toHaveLength(1)
    expect(createRes.data.floors[0].elevationMm).toBe(2800)
    expect(createRes.data.layers).toHaveLength(14)
    expect(createRes.data.layers.map((l) => l.code)).toContain('E-CTRL')
    expect(createRes.data.layers.map((l) => l.code)).toContain('W-COLD')

    const listRes = await handlers[IPC_CHANNELS.PROJECT_LIST]()
    expect(listRes.ok).toBe(true)
    if (!listRes.ok) return
    expect(listRes.data).toHaveLength(1)
    expect(listRes.data[0].floorCount).toBe(1)

    const openRes = await handlers[IPC_CHANNELS.PROJECT_OPEN]({
      projectId: createRes.data.project.id
    })
    expect(openRes.ok).toBe(true)
    if (!openRes.ok) return
    expect(openRes.data.project.id).toBe(createRes.data.project.id)
    expect(openRes.data.layers).toHaveLength(14)

    const infoRes = await handlers[IPC_CHANNELS.APP_GET_INFO]()
    expect(infoRes.ok).toBe(true)
    if (!infoRes.ok) return
    expect(infoRes.data.platform).toBe('win32')
  })

  it('非法入参拦截：空项目名、超长项目名与空 projectId 必须返回 VALIDATION_ERROR', async () => {
    const { handlers } = setupIpcTestContext()

    const emptyNameRes = await handlers[IPC_CHANNELS.PROJECT_CREATE]({
      name: '   '
    })
    expect(emptyNameRes.ok).toBe(false)
    if (!emptyNameRes.ok) {
      expect(emptyNameRes.error.code).toBe('VALIDATION_ERROR')
      expect('stack' in emptyNameRes.error).toBe(false)
    }

    const tooLongRes = await handlers[IPC_CHANNELS.PROJECT_CREATE]({
      name: '测'.repeat(101)
    })
    expect(tooLongRes.ok).toBe(false)
    if (!tooLongRes.ok) {
      expect(tooLongRes.error.code).toBe('VALIDATION_ERROR')
    }

    const emptyIdRes = await handlers[IPC_CHANNELS.PROJECT_OPEN]({
      projectId: ''
    })
    expect(emptyIdRes.ok).toBe(false)
    if (!emptyIdRes.ok) {
      expect(emptyIdRes.error.code).toBe('VALIDATION_ERROR')
    }
  })

  it('打开不存在的项目 ID 时必须返回 NOT_FOUND', async () => {
    const { handlers } = setupIpcTestContext()

    const res = await handlers[IPC_CHANNELS.PROJECT_OPEN]({
      projectId: 'missing-project-id'
    })

    expect(res.ok).toBe(false)
    if (!res.ok) {
      expect(res.error.code).toBe('NOT_FOUND')
    }
  })

  it('project:delete 删除项目与级联数据，并同步移除列表记录', async () => {
    const { handlers } = setupIpcTestContext()

    const createRes = await handlers[IPC_CHANNELS.PROJECT_CREATE]({
      name: '待删除测试项目'
    })
    expect(createRes.ok).toBe(true)
    if (!createRes.ok) return

    const projectId = createRes.data.project.id
    const delRes = await handlers[IPC_CHANNELS.PROJECT_DELETE]({ projectId })
    expect(delRes.ok).toBe(true)
    if (!delRes.ok) return
    expect(delRes.data.deleted).toBe(true)

    const listRes = await handlers[IPC_CHANNELS.PROJECT_LIST]()
    expect(listRes.ok).toBe(true)
    if (listRes.ok) {
      expect(listRes.data.some((p) => p.id === projectId)).toBe(false)
    }

    const openDeleted = await handlers[IPC_CHANNELS.PROJECT_OPEN]({ projectId })
    expect(openDeleted.ok).toBe(false)
    if (!openDeleted.ok) {
      expect(openDeleted.error.code).toBe('NOT_FOUND')
    }
  })
})
