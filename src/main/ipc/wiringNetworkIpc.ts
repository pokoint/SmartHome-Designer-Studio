import { IPC_CHANNELS } from '../../shared/ipc/channels'
import {
  autoGenerateWiringInputSchema,
  createCableRunInputSchema,
  createCircuitInputSchema,
  createNetworkLinkInputSchema,
  createSmartLinkageInputSchema,
  createSwitchBindingInputSchema,
  deleteCableRunInputSchema,
  deleteCircuitInputSchema,
  deleteNetworkLinkInputSchema,
  deleteSmartLinkageInputSchema,
  deleteSwitchBindingInputSchema,
  updateCableMeasuredInputSchema,
  updateCableRunInputSchema
} from '../../shared/ipc/schemas'
import type { WiringNetworkService } from '../services/wiringNetworkService'
import { executeValidatedHandler, registerIpcHandler } from './registerIpcHandler'

/**
 * 构建 Slice 3 强弱电回路、控制弧线、线缆与网络 IPC 处理器映射（供 Vitest 直测）
 */
export function createWiringNetworkIpcHandlers(service: WiringNetworkService) {
  return {
    [IPC_CHANNELS.CIRCUIT_CREATE]: (rawInput: unknown) =>
      executeValidatedHandler(createCircuitInputSchema, rawInput, (input) =>
        service.createCircuit(input)
      ),
    [IPC_CHANNELS.CIRCUIT_DELETE]: (rawInput: unknown) =>
      executeValidatedHandler(deleteCircuitInputSchema, rawInput, (input) =>
        service.deleteCircuit(input.circuitId)
      ),
    [IPC_CHANNELS.SWITCH_BINDING_CREATE]: (rawInput: unknown) =>
      executeValidatedHandler(createSwitchBindingInputSchema, rawInput, (input) =>
        service.createSwitchBinding(input)
      ),
    [IPC_CHANNELS.SWITCH_BINDING_DELETE]: (rawInput: unknown) =>
      executeValidatedHandler(deleteSwitchBindingInputSchema, rawInput, (input) =>
        service.deleteSwitchBinding(input.bindingId)
      ),
    [IPC_CHANNELS.CABLE_RUN_CREATE]: (rawInput: unknown) =>
      executeValidatedHandler(createCableRunInputSchema, rawInput, (input) =>
        service.createCableRun(input)
      ),
    [IPC_CHANNELS.CABLE_RUN_UPDATE]: (rawInput: unknown) =>
      executeValidatedHandler(updateCableRunInputSchema, rawInput, (input) =>
        service.updateCableRun(input)
      ),
    [IPC_CHANNELS.CABLE_RUN_UPDATE_MEASURED]: (rawInput: unknown) =>
      executeValidatedHandler(updateCableMeasuredInputSchema, rawInput, (input) =>
        service.updateCableMeasured(input)
      ),
    [IPC_CHANNELS.CABLE_RUN_DELETE]: (rawInput: unknown) =>
      executeValidatedHandler(deleteCableRunInputSchema, rawInput, (input) =>
        service.deleteCableRun(input.cableRunId)
      ),
    [IPC_CHANNELS.NETWORK_LINK_CREATE]: (rawInput: unknown) =>
      executeValidatedHandler(createNetworkLinkInputSchema, rawInput, (input) =>
        service.createNetworkLink(input)
      ),
    [IPC_CHANNELS.NETWORK_LINK_DELETE]: (rawInput: unknown) =>
      executeValidatedHandler(deleteNetworkLinkInputSchema, rawInput, (input) =>
        service.deleteNetworkLink(input.linkId)
      ),
    [IPC_CHANNELS.SMART_LINKAGE_CREATE]: (rawInput: unknown) =>
      executeValidatedHandler(createSmartLinkageInputSchema, rawInput, (input) =>
        service.createSmartLinkage(input)
      ),
    [IPC_CHANNELS.SMART_LINKAGE_DELETE]: (rawInput: unknown) =>
      executeValidatedHandler(deleteSmartLinkageInputSchema, rawInput, (input) =>
        service.deleteSmartLinkage(input.linkageId)
      ),
    [IPC_CHANNELS.CABLE_RUN_AUTO_GENERATE]: (rawInput: unknown) =>
      executeValidatedHandler(autoGenerateWiringInputSchema, rawInput, (input) =>
        service.autoGenerateWiring(input)
      )
  }
}

/** 在 Electron 主进程注册全部 Slice 3 白名单 IPC 通道 */
export function registerWiringNetworkIpc(service: WiringNetworkService): void {
  registerIpcHandler(IPC_CHANNELS.CIRCUIT_CREATE, createCircuitInputSchema, (input) =>
    service.createCircuit(input)
  )
  registerIpcHandler(IPC_CHANNELS.CIRCUIT_DELETE, deleteCircuitInputSchema, (input) =>
    service.deleteCircuit(input.circuitId)
  )
  registerIpcHandler(
    IPC_CHANNELS.SWITCH_BINDING_CREATE,
    createSwitchBindingInputSchema,
    (input) => service.createSwitchBinding(input)
  )
  registerIpcHandler(
    IPC_CHANNELS.SWITCH_BINDING_DELETE,
    deleteSwitchBindingInputSchema,
    (input) => service.deleteSwitchBinding(input.bindingId)
  )
  registerIpcHandler(IPC_CHANNELS.CABLE_RUN_CREATE, createCableRunInputSchema, (input) =>
    service.createCableRun(input)
  )
  registerIpcHandler(IPC_CHANNELS.CABLE_RUN_UPDATE, updateCableRunInputSchema, (input) =>
    service.updateCableRun(input)
  )
  registerIpcHandler(
    IPC_CHANNELS.CABLE_RUN_UPDATE_MEASURED,
    updateCableMeasuredInputSchema,
    (input) => service.updateCableMeasured(input)
  )
  registerIpcHandler(IPC_CHANNELS.CABLE_RUN_DELETE, deleteCableRunInputSchema, (input) =>
    service.deleteCableRun(input.cableRunId)
  )
  registerIpcHandler(
    IPC_CHANNELS.NETWORK_LINK_CREATE,
    createNetworkLinkInputSchema,
    (input) => service.createNetworkLink(input)
  )
  registerIpcHandler(
    IPC_CHANNELS.NETWORK_LINK_DELETE,
    deleteNetworkLinkInputSchema,
    (input) => service.deleteNetworkLink(input.linkId)
  )
  registerIpcHandler(
    IPC_CHANNELS.SMART_LINKAGE_CREATE,
    createSmartLinkageInputSchema,
    (input) => service.createSmartLinkage(input)
  )
  registerIpcHandler(
    IPC_CHANNELS.SMART_LINKAGE_DELETE,
    deleteSmartLinkageInputSchema,
    (input) => service.deleteSmartLinkage(input.linkageId)
  )
  registerIpcHandler(
    IPC_CHANNELS.CABLE_RUN_AUTO_GENERATE,
    autoGenerateWiringInputSchema,
    (input) => service.autoGenerateWiring(input)
  )
}
