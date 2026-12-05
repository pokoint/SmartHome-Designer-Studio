import { describe, expect, it } from 'vitest'
import { DEFAULT_STANDARD_LAYERS } from '../../src/shared/cad/defaultLayers'
import { IPC_CHANNELS } from '../../src/shared/ipc/channels'
import { createProjectInputSchema } from '../../src/shared/ipc/schemas'

/**
 * 共享纯 TypeScript 契约单元测试（tests/unit/sharedContracts.test.ts）
 */
describe('共享层常量与契约校验', () => {
  it('标准 CAD 图层必须包含完整 14 个国标电气与水暖智能图层', () => {
    const codes = DEFAULT_STANDARD_LAYERS.map((l) => l.code)
    expect(codes).toEqual([
      'A-WALL',
      'A-ROOM',
      'E-LIGHT',
      'E-SWITCH',
      'E-CTRL',
      'E-POWER',
      'E-WEAK',
      'E-DIM',
      'E-TITLE',
      'W-COLD',
      'W-HOT',
      'W-DRAIN',
      'M-HVAC',
      'E-SMART'
    ])
  })

  it('IPC 白名单通道名与 Zod Schema 默认校验一致', () => {
    const channels = Object.values(IPC_CHANNELS)
    expect(channels).toEqual(
      expect.arrayContaining([
        'project:create',
        'project:list',
        'project:open',
        'project:delete',
        'app:getInfo',
        'floor:create',
        'floor:getWorkspace',
        'room:create',
        'layer:update',
        'cad:saveFloorSnapshot',
        'underlay:importFile',
        'underlay:unlockToEditable',
        'cableRun:update',
        'catalog:list',
        'catalog:importFile',
        'device:place',
        'device:upsertInstallOverride',
        'circuit:create',
        'switchBinding:create',
        'cableRun:create',
        'networkLink:create',
        'device:checkDeleteImpact',
        'project:createSample',
        'handover:autoGenerate',
        'export:dxf',
        'export:pdf',
        'export:excel',
        'export:shds',
        'import:shds',
        'lightingScene:create',
        'lightingScene:seedDefaults',
        'smartLinkage:create',
        'smartLinkage:delete',
        'cableRun:autoGenerate'
      ])
    )
    expect(channels.length).toBe(64)

    const parsed = createProjectInputSchema.safeParse({ name: '样板间项目' })
    expect(parsed.success).toBe(true)
  })
})
