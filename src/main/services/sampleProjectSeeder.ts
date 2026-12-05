import { randomUUID } from 'node:crypto'
import { generateRoleHandoverDrafts } from '../../shared/engineering/handover'
import type { FloorWorkspaceData, ProjectDetail } from '../../shared/types/domain'
import type { AppDatabase } from '../db/client'
import { ensureDefaultCatalogSeed, listCatalogItems } from '../db/repositories/catalogRepo'
import { placeDeviceRecord, upsertDeviceInstallOverrideRecord } from '../db/repositories/deviceRepo'
import {
  createFloorRecord,
  createRoomRecord,
  getFloorWorkspaceRecord,
  saveFloorCadSnapshotRecord,
  updateFloorRecord
} from '../db/repositories/floorWorkspaceRepo'
import { replaceAutoHandoverTasksRecord } from '../db/repositories/handoverRepo'
import { seedDefaultLightingScenesRecord } from '../db/repositories/lightingSceneRepo'
import { createProjectRecord, openProjectRecord } from '../db/repositories/projectRepo'
import {
  createCableRunRecord,
  createCircuitRecord,
  createNetworkLinkRecord,
  createSmartLinkageRecord,
  createSwitchBindingRecord
} from '../db/repositories/wiringNetworkRepo'

/**
 * 内置“四层住宅验收样本项目（澜庭别墅）”一键生成器
 * 包含：B1 地下影音室 / 1F 客餐厅 / 2F 主卧套房 / 3F 露台书房
 * 全量覆盖双线墙体、房间分区、国标灯具/开关/传感器/AP/弱电箱、控制弧线、四维走线、PoE 链路与 6 角色交底
 */
export function createFourFloorSampleProject(db: AppDatabase): ProjectDetail {
  ensureDefaultCatalogSeed(db)
  const catalog = listCatalogItems(db)
  const findSku = (symbolCode: string) => {
    const found = catalog.find((c) => c.symbolCode === symbolCode)
    if (!found) {
      throw new Error(`样本初始化缺少产品：${symbolCode}`)
    }
    return found.skuId
  }

  // 1. 创建项目并把默认 1F 整理好，再追加 B1 / 2F / 3F
  const created = createProjectRecord(db, {
    name: '澜庭四层别墅全屋智能样本项目',
    clientName: '林先生（样本验收）',
    address: '示范区澜庭院 8 栋',
    description: '内置四层住宅验收样本：无主灯光影 + 强弱电施工图 + PoE 全屋覆盖',
    defaultScaleDenominator: 100
  })

  const projectId = created.project.id
  const floor1Id = created.activeFloorId
  updateFloorRecord(db, {
    floorId: floor1Id,
    name: '1F 客餐厅层',
    elevationMm: 3200,
    ceilingHeightMm: 2900
  })

  const floorB1 = createFloorRecord(db, {
    projectId,
    name: 'B1 地下影音室',
    elevationMm: 3400,
    ceilingHeightMm: 3000
  })
  const floor2 = createFloorRecord(db, {
    projectId,
    name: '2F 主卧套房层',
    elevationMm: 2900,
    ceilingHeightMm: 2650
  })
  const floor3 = createFloorRecord(db, {
    projectId,
    name: '3F 书房露台层',
    elevationMm: 2800,
    ceilingHeightMm: 2600
  })

  const now = new Date().toISOString()

  // 为每层构建标准外墙、房间、设备、回路与走线
  const floorConfigs = [
    {
      floorId: floor1Id,
      layers: created.layers,
      roomName: '1F 挑空客厅',
      widthMm: 7800,
      heightMm: 5600,
      circuitCode: 'WL-1F-1',
      circuitName: '1F 客厅无主灯照明'
    },
    {
      floorId: floorB1.floor.id,
      layers: floorB1.layers,
      roomName: 'B1 家庭影院',
      widthMm: 6800,
      heightMm: 4800,
      circuitCode: 'WL-B1-1',
      circuitName: 'B1 影院氛围灯路'
    },
    {
      floorId: floor2.floor.id,
      layers: floor2.layers,
      roomName: '2F 主卧套房',
      widthMm: 7200,
      heightMm: 5200,
      circuitCode: 'WL-2F-1',
      circuitName: '2F 主卧双控照明'
    },
    {
      floorId: floor3.floor.id,
      layers: floor3.layers,
      roomName: '3F 多功能书房',
      widthMm: 6000,
      heightMm: 4500,
      circuitCode: 'WL-3F-1',
      circuitName: '3F 书房照明'
    }
  ]

  const workspaces: FloorWorkspaceData[] = []

  for (const cfg of floorConfigs) {
    const wallLayerId =
      cfg.layers.find((l) => l.code === 'A-WALL')?.id ?? cfg.layers[0].id
    const dimLayerId =
      cfg.layers.find((l) => l.code === 'E-DIM')?.id ?? cfg.layers[0].id

    const w = cfg.widthMm
    const h = cfg.heightMm

    // 外墙矩形四面双线墙 + 尺寸标注
    saveFloorCadSnapshotRecord(db, {
      floorId: cfg.floorId,
      entities: [
        {
          id: randomUUID(),
          floorId: cfg.floorId,
          layerId: wallLayerId,
          entityType: 'wall',
          geometry: { type: 'wall', start: { xMm: 0, yMm: 0 }, end: { xMm: w, yMm: 0 } },
          style: { wallThicknessMm: 240 },
          source: 'manual',
          createdAt: now,
          updatedAt: now
        },
        {
          id: randomUUID(),
          floorId: cfg.floorId,
          layerId: wallLayerId,
          entityType: 'wall',
          geometry: { type: 'wall', start: { xMm: w, yMm: 0 }, end: { xMm: w, yMm: h } },
          style: { wallThicknessMm: 240 },
          source: 'manual',
          createdAt: now,
          updatedAt: now
        },
        {
          id: randomUUID(),
          floorId: cfg.floorId,
          layerId: wallLayerId,
          entityType: 'wall',
          geometry: { type: 'wall', start: { xMm: w, yMm: h }, end: { xMm: 0, yMm: h } },
          style: { wallThicknessMm: 240 },
          source: 'manual',
          createdAt: now,
          updatedAt: now
        },
        {
          id: randomUUID(),
          floorId: cfg.floorId,
          layerId: wallLayerId,
          entityType: 'wall',
          geometry: { type: 'wall', start: { xMm: 0, yMm: h }, end: { xMm: 0, yMm: 0 } },
          style: { wallThicknessMm: 240 },
          source: 'manual',
          createdAt: now,
          updatedAt: now
        },
        {
          id: randomUUID(),
          floorId: cfg.floorId,
          layerId: dimLayerId,
          entityType: 'dim',
          geometry: { type: 'dim', start: { xMm: 0, yMm: -500 }, end: { xMm: w, yMm: -500 } },
          style: {},
          source: 'manual',
          createdAt: now,
          updatedAt: now
        }
      ]
    })

    const room = createRoomRecord(db, {
      floorId: cfg.floorId,
      name: cfg.roomName,
      roomType: 'living',
      polygon: [
        { xMm: 120, yMm: 120 },
        { xMm: w - 120, yMm: 120 },
        { xMm: w - 120, yMm: h - 120 },
        { xMm: 120, yMm: h - 120 }
      ],
      fillColorHex: '#0EA5E9'
    })

    // 放置开关、防眩射灯、筒灯、存在传感器、吸顶 AP 与弱电箱
    const sw = placeDeviceRecord(db, {
      floorId: cfg.floorId,
      skuId: findSku('SW_2G_1W'),
      positionXMm: 450,
      positionYMm: h - 300,
      rotationDeg: 0,
      roomId: room.id
    })
    const spot1 = placeDeviceRecord(db, {
      floorId: cfg.floorId,
      skuId: findSku('LT_SPOT'),
      positionXMm: Math.round(w * 0.3),
      positionYMm: 900,
      rotationDeg: 90,
      roomId: room.id
    })
    const down1 = placeDeviceRecord(db, {
      floorId: cfg.floorId,
      skuId: findSku('LT_DOWNLIGHT'),
      positionXMm: Math.round(w * 0.65),
      positionYMm: Math.round(h * 0.5),
      rotationDeg: 0,
      roomId: room.id
    })
    const sen = placeDeviceRecord(db, {
      floorId: cfg.floorId,
      skuId: findSku('SEN_PRESENCE'),
      positionXMm: Math.round(w * 0.5),
      positionYMm: Math.round(h * 0.35),
      rotationDeg: 0,
      roomId: room.id
    })
    const netBox = placeDeviceRecord(db, {
      floorId: cfg.floorId,
      skuId: findSku('NET_BOX'),
      positionXMm: 400,
      positionYMm: 450,
      rotationDeg: 0,
      roomId: room.id
    })
    const ap = placeDeviceRecord(db, {
      floorId: cfg.floorId,
      skuId: findSku('NET_AP_CEIL'),
      positionXMm: Math.round(w * 0.55),
      positionYMm: Math.round(h * 0.72),
      rotationDeg: 0,
      roomId: room.id
    })

    // 为射灯补录一次现场确认尺寸以展示“已核实”状态
    if (spot1.installOverrides[0]) {
      upsertDeviceInstallOverrideRecord(db, {
        deviceInstanceId: spot1.id,
        overrideId: spot1.installOverrides[0].id,
        ruleName: spot1.installOverrides[0].ruleName,
        manufacturerMinMm: spot1.installOverrides[0].manufacturerMinMm,
        designRecommendedMm: spot1.installOverrides[0].designRecommendedMm,
        projectConfirmedMm: 125,
        measurementDatum: spot1.installOverrides[0].measurementDatum
      })
    }

    const circuit = createCircuitRecord(db, {
      floorId: cfg.floorId,
      circuitCode: cfg.circuitCode,
      name: cfg.circuitName,
      circuitType: 'lighting',
      wireSpec: 'BV-3x2.5',
      breakerAmps: 16,
      colorHex: '#F59E0B'
    })

    createSwitchBindingRecord(db, {
      floorId: cfg.floorId,
      switchDeviceId: sw.id,
      gangIndex: 1,
      targetCircuitId: circuit.id,
      targetDeviceId: spot1.id,
      controlMode: 'single_way',
      arcOffsetMm: 350
    })
    createSwitchBindingRecord(db, {
      floorId: cfg.floorId,
      switchDeviceId: sw.id,
      gangIndex: 2,
      targetCircuitId: circuit.id,
      targetDeviceId: down1.id,
      controlMode: 'single_way',
      arcOffsetMm: -350
    })

    createCableRunRecord(db, {
      floorId: cfg.floorId,
      circuitId: circuit.id,
      fromDeviceId: sw.id,
      toDeviceId: spot1.id,
      cableKind: 'power',
      cableSpec: 'BV-3x2.5',
      points: [
        { xMm: sw.positionXMm, yMm: sw.positionYMm },
        { xMm: spot1.positionXMm, yMm: sw.positionYMm },
        { xMm: spot1.positionXMm, yMm: spot1.positionYMm }
      ]
    })

    createCableRunRecord(db, {
      floorId: cfg.floorId,
      fromDeviceId: netBox.id,
      toDeviceId: ap.id,
      cableKind: 'weak',
      cableSpec: 'Cat6A',
      points: [
        { xMm: netBox.positionXMm, yMm: netBox.positionYMm },
        { xMm: ap.positionXMm, yMm: netBox.positionYMm },
        { xMm: ap.positionXMm, yMm: ap.positionYMm }
      ]
    })

    createNetworkLinkRecord(db, {
      floorId: cfg.floorId,
      uplinkDeviceId: netBox.id,
      downlinkDeviceId: ap.id,
      portLabel: 'Port-01',
      vlanTag: 'VLAN10',
      poePowerW: 13.5,
      linkMedia: 'Cat6A'
    })

    // 添加一条直观的智能家居联动示例：人体存在传感器 -> 筒灯
    createSmartLinkageRecord(db, {
      floorId: cfg.floorId,
      sourceDeviceId: sen.id,
      targetDeviceId: down1.id,
      linkageType: 'automation',
      triggerEvent: '检测到空间有人进入（无人 3 分钟延时关闭）',
      actionDesc: '自动缓启筒灯至 80% 柔和亮度'
    })

    // 为每层预置 4 套标准智能灯光情景（全亮/会客/观影/起夜）
    seedDefaultLightingScenesRecord(db, cfg.floorId)

    const ws = getFloorWorkspaceRecord(db, cfg.floorId)
    if (ws) workspaces.push(ws)
  }

  // 自动生成 6 角色施工交底清单
  const drafts = generateRoleHandoverDrafts(workspaces)
  replaceAutoHandoverTasksRecord(db, projectId, drafts)

  const opened = openProjectRecord(db, projectId)
  if (!opened) {
    throw new Error('样本项目创建后读取失败')
  }
  return opened
}
