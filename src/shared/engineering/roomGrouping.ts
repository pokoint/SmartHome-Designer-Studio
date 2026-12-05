import { getGbSymbol } from '../symbols/gbCatalog'
import type {
  DeviceInstanceRecord,
  FloorWorkspaceData,
  PointMm,
  RoomRecord
} from '../types/domain'

/**
 * 房间功能类型分类与设备按房间自动归属分组引擎（纯 TypeScript）
 */

export const ROOM_TYPE_OPTIONS: ReadonlyArray<{ value: string; label: string }> = [
  { value: 'living', label: '客厅 / 起居室' },
  { value: 'dining', label: '餐厅' },
  { value: 'master_bedroom', label: '主卧室' },
  { value: 'bedroom', label: '次卧 / 儿童房' },
  { value: 'kitchen', label: '厨房' },
  { value: 'bathroom', label: '卫生间' },
  { value: 'balcony', label: '阳台' },
  { value: 'hallway', label: '玄关 / 过道' },
  { value: 'study', label: '书房' },
  { value: 'utility', label: '设备间 / 储藏室' },
  { value: 'general', label: '通用 / 公共区域' }
]

const ROOM_TYPE_LABEL_MAP = new Map(ROOM_TYPE_OPTIONS.map((o) => [o.value, o.label]))

/** 获取房间功能类型的中文可读名称 */
export function getRoomTypeLabel(roomType: string | null | undefined): string {
  if (!roomType) return '公共 / 未分区'
  return ROOM_TYPE_LABEL_MAP.get(roomType) ?? roomType
}

/**
 * 射线法（Ray-Casting）判断毫米世界坐标点是否位于闭合房间多边形内
 */
export function isPointInPolygon(
  pt: PointMm,
  polygon: readonly PointMm[]
): boolean {
  if (polygon.length < 3) return false
  let inside = false
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const xi = polygon[i].xMm
    const yi = polygon[i].yMm
    const xj = polygon[j].xMm
    const yj = polygon[j].yMm
    const intersect =
      yi > pt.yMm !== yj > pt.yMm &&
      pt.xMm < ((xj - xi) * (pt.yMm - yi)) / (yj - yi + 1e-9) + xi
    if (intersect) inside = !inside
  }
  return inside
}

/** 计算点到多边形边界的最短毫米距离，解决壁挂开关/插座贴墙中心线落点偏出轮廓几十毫米的问题 */
function pointToPolygonEdgeDistanceMm(pt: PointMm, polygon: readonly PointMm[]): number {
  if (polygon.length < 2) return Infinity
  let minDist = Infinity
  for (let i = 0; i < polygon.length; i += 1) {
    const a = polygon[i]
    const b = polygon[(i + 1) % polygon.length]
    const dx = b.xMm - a.xMm
    const dy = b.yMm - a.yMm
    const lenSq = dx * dx + dy * dy
    let t = 0
    if (lenSq > 1e-6) {
      t = Math.max(0, Math.min(1, ((pt.xMm - a.xMm) * dx + (pt.yMm - a.yMm) * dy) / lenSq))
    }
    const projX = a.xMm + t * dx
    const projY = a.yMm + t * dy
    const d = Math.hypot(pt.xMm - projX, pt.yMm - projY)
    if (d < minDist) minDist = d
  }
  return minDist
}

/**
 * 按世界坐标查找最匹配的房间：
 * 1. 先检查严格位于多边形内部的房间，若嵌套多个（如阳台在客厅大框内）取面积最小者；
 * 2. 若未严格落入（如壁挂设备贴墙中心线），在 toleranceMm (默认 150mm) 边界容差内匹配最近房间。
 */
export function findBestRoomForPoint(
  pt: PointMm,
  rooms: readonly RoomRecord[],
  toleranceMm = 150
): RoomRecord | null {
  const insideMatches = rooms.filter((r) => isPointInPolygon(pt, r.polygon))
  if (insideMatches.length > 0) {
    return [...insideMatches].sort((a, b) => a.areaSqm - b.areaSqm)[0]
  }

  let bestRoom: RoomRecord | null = null
  let bestDist = toleranceMm
  for (const room of rooms) {
    const dist = pointToPolygonEdgeDistanceMm(pt, room.polygon)
    if (dist <= bestDist) {
      bestDist = dist
      bestRoom = room
    }
  }
  return bestRoom
}

/**
 * 判断单台设备所属的房间记录（优先使用有效 roomId，其次按毫米坐标含贴墙容差自动匹配）
 */
export function resolveDeviceRoom(
  device: DeviceInstanceRecord,
  rooms: readonly RoomRecord[]
): RoomRecord | null {
  if (device.roomId) {
    const byId = rooms.find((r) => r.id === device.roomId)
    if (byId) return byId
  }
  return findBestRoomForPoint(
    { xMm: device.positionXMm, yMm: device.positionYMm },
    rooms,
    150
  )
}

export interface RoomDeviceGroup {
  /** 房间 ID，未匹配房间统一为 '__unassigned__' */
  roomKey: string
  roomName: string
  roomType: string
  roomTypeLabel: string
  areaSqm: number
  deviceCount: number
  totalPowerW: number
  switchCount: number
  lightCount: number
  socketCount: number
  waterPointCount: number
  smartCount: number
  devices: DeviceInstanceRecord[]
  deviceCodesSummary: string
}

/**
 * 按房间功能类型分组汇总当前楼层的全部设备清单、装机功率与分类统计
 */
export function groupWorkspaceByRoom(
  workspace: Pick<FloorWorkspaceData, 'rooms' | 'devices'>
): RoomDeviceGroup[] {
  const groupMap = new Map<string, RoomDeviceGroup>()

  for (const room of workspace.rooms) {
    groupMap.set(room.id, {
      roomKey: room.id,
      roomName: room.name,
      roomType: room.roomType,
      roomTypeLabel: getRoomTypeLabel(room.roomType),
      areaSqm: room.areaSqm,
      deviceCount: 0,
      totalPowerW: 0,
      switchCount: 0,
      lightCount: 0,
      socketCount: 0,
      waterPointCount: 0,
      smartCount: 0,
      devices: [],
      deviceCodesSummary: ''
    })
  }

  const unassigned: RoomDeviceGroup = {
    roomKey: '__unassigned__',
    roomName: '公共区域 / 未划房间',
    roomType: 'general',
    roomTypeLabel: '公共 / 未分区',
    areaSqm: 0,
    deviceCount: 0,
    totalPowerW: 0,
    switchCount: 0,
    lightCount: 0,
    socketCount: 0,
    waterPointCount: 0,
    smartCount: 0,
    devices: [],
    deviceCodesSummary: ''
  }

  for (const dev of workspace.devices) {
    const matched = resolveDeviceRoom(dev, workspace.rooms)
    const grp = matched ? (groupMap.get(matched.id) ?? unassigned) : unassigned

    const sym = getGbSymbol(dev.symbolCode)
    const powerW = dev.lighting?.powerW || dev.snapshot.ratedPowerW || 0

    grp.devices.push(dev)
    grp.deviceCount += 1
    grp.totalPowerW = Number((grp.totalPowerW + powerW).toFixed(1))

    if (sym.category === 'switch') grp.switchCount += 1
    else if (sym.category === 'light') grp.lightCount += 1
    else if (sym.category === 'socket') grp.socketCount += 1
    else if (sym.category === 'water_hvac') grp.waterPointCount += 1
    else grp.smartCount += 1
  }

  const allGroups = [...groupMap.values(), unassigned].filter(
    (g) => g.deviceCount > 0 || g.roomKey !== '__unassigned__'
  )

  return allGroups.map((g) => ({
    ...g,
    deviceCodesSummary: g.devices
      .map((d) => `${d.deviceCode}(${d.label})`)
      .join('、')
  }))
}
