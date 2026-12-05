import { IPC_CHANNELS } from '../../shared/ipc/channels'
import {
  createLightingSceneInputSchema,
  deleteLightingSceneInputSchema,
  seedLightingScenesInputSchema,
  updateLightingSceneInputSchema
} from '../../shared/ipc/schemas'
import type { LightingSceneService } from '../services/lightingSceneService'
import { registerIpcHandler } from './registerIpcHandler'

/** 注册 Slice 5 智能灯光情景模式 IPC 处理器 */
export function registerLightingSceneIpc(service: LightingSceneService): void {
  registerIpcHandler(
    IPC_CHANNELS.LIGHTING_SCENE_CREATE,
    createLightingSceneInputSchema,
    (input) => service.createScene(input)
  )

  registerIpcHandler(
    IPC_CHANNELS.LIGHTING_SCENE_UPDATE,
    updateLightingSceneInputSchema,
    (input) => service.updateScene(input)
  )

  registerIpcHandler(
    IPC_CHANNELS.LIGHTING_SCENE_DELETE,
    deleteLightingSceneInputSchema,
    (input) => service.deleteScene(input)
  )

  registerIpcHandler(
    IPC_CHANNELS.LIGHTING_SCENE_SEED_DEFAULTS,
    seedLightingScenesInputSchema,
    (input) => service.seedDefaultScenes(input)
  )
}
