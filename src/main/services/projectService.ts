import fs from 'node:fs'
import path from 'node:path'
import type { CreateProjectInput } from '../../shared/ipc/schemas'
import type { ProjectDetail, ProjectSummary } from '../../shared/types/domain'
import type { IpcErrorCode } from '../../shared/types/ipc'
import type { AppDatabase } from '../db/client'
import {
  createProjectRecord,
  deleteProjectRecord,
  listProjectRecords,
  openProjectRecord
} from '../db/repositories/projectRepo'

/**
 * 业务服务层标准异常类（供 IPC 层统一映射为脱敏后的 IpcError）
 */
export class AppServiceError extends Error {
  public readonly code: IpcErrorCode

  constructor(code: IpcErrorCode, message: string) {
    super(message)
    this.name = 'AppServiceError'
    this.code = code
  }
}

/**
 * 项目核心业务服务（封装数据库仓库调用与业务规则校验）
 */
export class ProjectService {
  constructor(
    private readonly db: AppDatabase,
    private readonly assetsRootDir?: string
  ) {}

  /** 新建项目（自动生成默认 1F 楼层与 9 个国标 CAD 图层） */
  createProject(input: CreateProjectInput): ProjectDetail {
    return createProjectRecord(this.db, input)
  }

  /** 获取本地所有项目摘要列表 */
  listProjects(): ProjectSummary[] {
    return listProjectRecords(this.db)
  }

  /** 打开指定项目；不存在时抛出 NOT_FOUND 业务错误 */
  openProject(projectId: string): ProjectDetail {
    const detail = openProjectRecord(this.db, projectId)
    if (!detail) {
      throw new AppServiceError('NOT_FOUND', '未找到指定的项目，可能已被删除')
    }
    return detail
  }

  /** 删除指定项目并清理关联归档底图文件目录 */
  deleteProject(projectId: string): { deleted: true } {
    const ok = deleteProjectRecord(this.db, projectId)
    if (!ok) {
      throw new AppServiceError('NOT_FOUND', '要删除的项目不存在或已被移除')
    }
    if (this.assetsRootDir) {
      const projectAssetDir = path.join(this.assetsRootDir, projectId)
      if (fs.existsSync(projectAssetDir)) {
        try {
          fs.rmSync(projectAssetDir, { recursive: true, force: true })
        } catch {
          // 忽略文件占用清理失败，保证数据库删除成功
        }
      }
    }
    return { deleted: true }
  }
}
