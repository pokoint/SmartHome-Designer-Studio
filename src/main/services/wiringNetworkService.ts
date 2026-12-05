import type {
  AutoGenerateWiringInput,
  CreateCableRunInput,
  CreateCircuitInput,
  CreateNetworkLinkInput,
  CreateSmartLinkageInput,
  CreateSwitchBindingInput,
  UpdateCableMeasuredInput,
  UpdateCableRunInput
} from '../../shared/ipc/schemas'
import type {
  CableRunRecord,
  CircuitRecord,
  NetworkLinkRecord,
  SmartLinkageRecord,
  SwitchBindingRecord
} from '../../shared/types/domain'
import type { AppDatabase } from '../db/client'
import {
  autoGenerateFloorWiringRecord,
  createCableRunRecord,
  createCircuitRecord,
  createNetworkLinkRecord,
  createSmartLinkageRecord,
  createSwitchBindingRecord,
  deleteCableRunRecord,
  deleteCircuitRecord,
  deleteNetworkLinkRecord,
  deleteSmartLinkageRecord,
  deleteSwitchBindingRecord,
  updateCableRunMeasuredRecord,
  updateCableRunRecord
} from '../db/repositories/wiringNetworkRepo'
import { AppServiceError } from './projectService'

/**
 * 强弱电回路、开关控制弧线、四维线缆与网络 PoE 业务服务
 */
export class WiringNetworkService {
  constructor(private readonly db: AppDatabase) {}

  createCircuit(input: CreateCircuitInput): CircuitRecord {
    try {
      return createCircuitRecord(this.db, input)
    } catch (err) {
      const msg = err instanceof Error ? err.message : '创建回路失败'
      throw new AppServiceError(
        'VALIDATION_ERROR',
        msg.includes('UNIQUE') ? `回路编号 ${input.circuitCode} 已存在` : msg
      )
    }
  }

  deleteCircuit(circuitId: string): { deleted: true } {
    const ok = deleteCircuitRecord(this.db, circuitId)
    if (!ok) throw new AppServiceError('NOT_FOUND', '要删除的回路不存在')
    return { deleted: true }
  }

  createSwitchBinding(input: CreateSwitchBindingInput): SwitchBindingRecord {
    if (!input.targetCircuitId && !input.targetDeviceId) {
      throw new AppServiceError('VALIDATION_ERROR', '请至少指定一个受控回路或受控灯具')
    }
    return createSwitchBindingRecord(this.db, input)
  }

  deleteSwitchBinding(bindingId: string): { deleted: true } {
    const ok = deleteSwitchBindingRecord(this.db, bindingId)
    if (!ok) throw new AppServiceError('NOT_FOUND', '控制绑定记录不存在')
    return { deleted: true }
  }

  createCableRun(input: CreateCableRunInput): CableRunRecord {
    return createCableRunRecord(this.db, input)
  }

  updateCableMeasured(input: UpdateCableMeasuredInput): CableRunRecord {
    const updated = updateCableRunMeasuredRecord(this.db, input)
    if (!updated) throw new AppServiceError('NOT_FOUND', '线缆记录不存在')
    return updated
  }

  updateCableRun(input: UpdateCableRunInput): CableRunRecord {
    const updated = updateCableRunRecord(this.db, input)
    if (!updated) throw new AppServiceError('NOT_FOUND', '走线或管路记录不存在')
    return updated
  }

  deleteCableRun(cableRunId: string): { deleted: true } {
    const ok = deleteCableRunRecord(this.db, cableRunId)
    if (!ok) throw new AppServiceError('NOT_FOUND', '要删除的线缆记录不存在')
    return { deleted: true }
  }

  createNetworkLink(input: CreateNetworkLinkInput): NetworkLinkRecord {
    if (input.uplinkDeviceId === input.downlinkDeviceId) {
      throw new AppServiceError('VALIDATION_ERROR', '上联设备与终端设备不能为同一台设备')
    }
    return createNetworkLinkRecord(this.db, input)
  }

  deleteNetworkLink(linkId: string): { deleted: true } {
    const ok = deleteNetworkLinkRecord(this.db, linkId)
    if (!ok) throw new AppServiceError('NOT_FOUND', '网络链路不存在')
    return { deleted: true }
  }

  createSmartLinkage(input: CreateSmartLinkageInput): SmartLinkageRecord {
    if (input.sourceDeviceId === input.targetDeviceId) {
      throw new AppServiceError('VALIDATION_ERROR', '触发源设备与目标设备不能为同一台设备')
    }
    return createSmartLinkageRecord(this.db, input)
  }

  deleteSmartLinkage(linkageId: string): { deleted: true } {
    const ok = deleteSmartLinkageRecord(this.db, linkageId)
    if (!ok) throw new AppServiceError('NOT_FOUND', '智能联动规则不存在')
    return { deleted: true }
  }

  autoGenerateWiring(input: AutoGenerateWiringInput): CableRunRecord[] {
    return autoGenerateFloorWiringRecord(this.db, input)
  }
}
