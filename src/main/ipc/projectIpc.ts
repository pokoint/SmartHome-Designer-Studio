import { IPC_CHANNELS } from '../../shared/ipc/channels'
import {
  createProjectInputSchema,
  emptyInputSchema,
  openProjectInputSchema
} from '../../shared/ipc/schemas'
import type { AppInfo, ProjectDetail, ProjectSummary } from '../../shared/types/domain'
import type { IpcResult } from '../../shared/types/ipc'
import type { ProjectService } from '../services/projectService'
import { executeValidatedHandler, registerIpcHandler } from './registerIpcHandler'

/**
 * 项目与基础应用 IPC 处理器集合接口（同时用于 Electron 注册与 Vitest 单元测试）
 */
export interface ProjectIpcHandlers {
  [IPC_CHANNELS.PROJECT_CREATE]: (rawInput: unknown) => Promise<IpcResult<ProjectDetail>>
  [IPC_CHANNELS.PROJECT_LIST]: (rawInput?: unknown) => Promise<IpcResult<ProjectSummary[]>>
  [IPC_CHANNELS.PROJECT_OPEN]: (rawInput: unknown) => Promise<IpcResult<ProjectDetail>>
  [IPC_CHANNELS.PROJECT_DELETE]: (rawInput: unknown) => Promise<IpcResult<{ deleted: true }>>
  [IPC_CHANNELS.APP_GET_INFO]: (rawInput?: unknown) => Promise<IpcResult<AppInfo>>
}

/**
 * 构建纯函数的 IPC 通道映射（无 Electron 运行时依赖，方便自动化测试直调）
 */
export function createProjectIpcHandlers(
  projectService: ProjectService,
  getAppInfo: () => AppInfo
): ProjectIpcHandlers {
  return {
    [IPC_CHANNELS.PROJECT_CREATE]: (rawInput: unknown) =>
      executeValidatedHandler(createProjectInputSchema, rawInput, (input) =>
        projectService.createProject(input)
      ),
    [IPC_CHANNELS.PROJECT_LIST]: (rawInput?: unknown) =>
      executeValidatedHandler(emptyInputSchema, rawInput, () =>
        projectService.listProjects()
      ),
    [IPC_CHANNELS.PROJECT_OPEN]: (rawInput: unknown) =>
      executeValidatedHandler(openProjectInputSchema, rawInput, (input) =>
        projectService.openProject(input.projectId)
      ),
    [IPC_CHANNELS.PROJECT_DELETE]: (rawInput: unknown) =>
      executeValidatedHandler(openProjectInputSchema, rawInput, (input) =>
        projectService.deleteProject(input.projectId)
      ),
    [IPC_CHANNELS.APP_GET_INFO]: (rawInput?: unknown) =>
      executeValidatedHandler(emptyInputSchema, rawInput, () => getAppInfo())
  }
}

/**
 * 在 Electron 主进程中注册所有项目相关白名单 IPC 通道
 */
export function registerProjectIpc(
  projectService: ProjectService,
  getAppInfo: () => AppInfo
): void {
  registerIpcHandler(
    IPC_CHANNELS.PROJECT_CREATE,
    createProjectInputSchema,
    (input) => projectService.createProject(input)
  )
  registerIpcHandler(
    IPC_CHANNELS.PROJECT_LIST,
    emptyInputSchema,
    () => projectService.listProjects()
  )
  registerIpcHandler(
    IPC_CHANNELS.PROJECT_OPEN,
    openProjectInputSchema,
    (input) => projectService.openProject(input.projectId)
  )
  registerIpcHandler(
    IPC_CHANNELS.PROJECT_DELETE,
    openProjectInputSchema,
    (input) => projectService.deleteProject(input.projectId)
  )
  registerIpcHandler(
    IPC_CHANNELS.APP_GET_INFO,
    emptyInputSchema,
    () => getAppInfo()
  )
}
