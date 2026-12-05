import type {
  CreateLightingSceneInput,
  DeleteLightingSceneInput,
  SeedLightingScenesInput,
  UpdateLightingSceneInput
} from '../../shared/ipc/schemas'
import type { LightingSceneRecord } from '../../shared/types/domain'
import type { AppDatabase } from '../db/client'
import {
  createLightingSceneRecord,
  deleteLightingSceneRecord,
  seedDefaultLightingScenesRecord,
  updateLightingSceneRecord
} from '../db/repositories/lightingSceneRepo'

/**
 * 3D 智能灯光情景业务服务（主进程）
 */
export class LightingSceneService {
  constructor(private readonly db: AppDatabase) {}

  /** 新建自定义灯光场景 */
  createScene(input: CreateLightingSceneInput): LightingSceneRecord {
    return createLightingSceneRecord(this.db, input)
  }

  /** 更新灯光场景的参数（名称、环境时段、各灯具调光/色温） */
  updateScene(input: UpdateLightingSceneInput): LightingSceneRecord {
    return updateLightingSceneRecord(this.db, input)
  }

  /** 删除指定灯光场景 */
  deleteScene(input: DeleteLightingSceneInput): { deleted: true } {
    deleteLightingSceneRecord(this.db, input.sceneId)
    return { deleted: true }
  }

  /** 一键补齐 4 套标准灯光预设（全亮/会客/观影/起夜） */
  seedDefaultScenes(input: SeedLightingScenesInput): LightingSceneRecord[] {
    return seedDefaultLightingScenesRecord(this.db, input.floorId)
  }
}
