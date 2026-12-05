import React from 'react'
import type Konva from 'konva'
import { Arc, Circle, Ellipse, Group, Line, Rect, Text as KonvaText } from 'react-konva'
import { worldToCanvas } from '@shared/geometry/coords'
import { calculate2DLightFootprint } from '@shared/lighting/optics'
import { getGbSymbol } from '@shared/symbols/gbCatalog'
import type {
  AnnotationDisplayMode,
  CanvasTheme,
  DeviceInstanceRecord,
  WorkMode
} from '@shared/types/domain'

/**
 * 2D 灯光光束角光斑与色温投影渲染节点（仅在智能展示模式 + 光斑开关打开时渲染）
 * 严格放置于不可点击的底层 Layer，避免拦截设备选中与墙体操作
 */
export const LightFootprintNode: React.FC<{
  device: DeviceInstanceRecord
  scaleMmPerPx: number
}> = ({ device, scaleMmPerPx }) => {
  if (!device.lighting || device.lighting.dimmingPercent <= 0) {
    return null
  }

  const footprint = calculate2DLightFootprint(
    { xMm: device.positionXMm, yMm: device.positionYMm },
    device.installHeightMm,
    device.lighting
  )

  const centerPx = worldToCanvas(footprint.center, scaleMmPerPx)
  const fixturePx = worldToCanvas(
    { xMm: device.positionXMm, yMm: device.positionYMm },
    scaleMmPerPx
  )

  const radiusX = Math.max(8, footprint.semiMajorMm / scaleMmPerPx)
  const radiusY = Math.max(8, footprint.semiMinorMm / scaleMmPerPx)
  const color = footprint.cctColorHex
  const opacity = footprint.renderOpacity

  return (
    <Group listening={false}>
      {/* 外层柔和光晕（利用三层同心椭圆渐变模拟物理光斑衰减，兼容所有椭圆偏转角度） */}
      <Ellipse
        x={centerPx.xPx}
        y={centerPx.yPx}
        radiusX={radiusX}
        radiusY={radiusY}
        rotation={footprint.azimuthDeg}
        fill={color}
        opacity={opacity * 0.28}
      />
      <Ellipse
        x={centerPx.xPx}
        y={centerPx.yPx}
        radiusX={radiusX * 0.68}
        radiusY={radiusY * 0.68}
        rotation={footprint.azimuthDeg}
        fill={color}
        opacity={opacity * 0.45}
      />
      <Ellipse
        x={centerPx.xPx}
        y={centerPx.yPx}
        radiusX={radiusX * 0.36}
        radiusY={radiusY * 0.36}
        rotation={footprint.azimuthDeg}
        fill={color}
        opacity={opacity * 0.68}
      />

      {/* 若存在偏转洗墙，绘制灯具到光斑中心的照射导向虚线 */}
      {footprint.offsetMm > 30 && (
        <Line
          points={[fixturePx.xPx, fixturePx.yPx, centerPx.xPx, centerPx.yPx]}
          stroke={color}
          strokeWidth={1.2}
          dash={[4, 4]}
          opacity={0.75}
        />
      )}
    </Group>
  )
}

/**
 * 双模式国标电气符号 / 智能产品徽章渲染节点（共享 device_instances 坐标 SSOT）
 * - CAD 模式：严格按 GB_SYMBOL_CATALOG 渲染国标矢量符号 + 编号/供电/安装高度角标
 * - 智能展示模式：渲染圆润彩色产品图标徽章 + 设备编号 + 光束角/瓦数提示
 */
export const DeviceSymbolNode: React.FC<{
  device: DeviceInstanceRecord
  workMode: WorkMode
  theme: CanvasTheme
  scaleMmPerPx: number
  viewportScale: number
  selected: boolean
  isRelatedToSelected?: boolean
  isLinkSource?: boolean
  annotationDisplayMode?: AnnotationDisplayMode
  workerAnnotationVisible?: boolean
  relationLines?: string[]
  draggable: boolean
  onSelect: (shiftKey?: boolean) => void
  onContextMenu?: (e: Konva.KonvaEventObject<PointerEvent>) => void
  onDragEndMm: (newXMm: number, newYMm: number) => void
}> = ({
  device,
  workMode,
  theme,
  scaleMmPerPx,
  viewportScale,
  selected,
  isRelatedToSelected = false,
  isLinkSource = false,
  annotationDisplayMode,
  workerAnnotationVisible = true,
  relationLines = [],
  draggable,
  onSelect,
  onContextMenu,
  onDragEndMm
}) => {
  const posPx = worldToCanvas(
    { xMm: device.positionXMm, yMm: device.positionYMm },
    scaleMmPerPx
  )
  const symbolSpec = getGbSymbol(device.symbolCode)
  // 保持符号在各种缩放倍率下始终保持清晰的工程视觉尺寸
  const invScale = 1 / Math.max(0.15, viewportScale)

  const categoryColorMap: Record<string, string> = {
    light: '#FBBF24',
    switch: '#38BDF8',
    socket: '#FB7185',
    curtain: '#FB923C',
    sensor: '#A78BFA',
    network: '#34D399',
    gateway: '#818CF8',
    water_hvac: '#22D3EE'
  }
  const categoryColor = categoryColorMap[symbolSpec.category] ?? '#34D399'

  const effectiveMode: AnnotationDisplayMode =
    annotationDisplayMode ?? (workerAnnotationVisible ? 'full' : 'hidden')
  const showFullCard =
    selected || isRelatedToSelected || effectiveMode === 'full'
  const showCompactCode = effectiveMode === 'compact' && !selected && !isRelatedToSelected

  const strokeColor = isLinkSource
    ? '#F472B6'
    : selected
      ? '#38BDF8'
      : isRelatedToSelected
        ? '#10B981'
        : theme === 'dark'
          ? categoryColor
          : '#0F172A'

  const heightBadgeText =
    device.installHeightMm >= 2400
      ? `H=${device.installHeightMm}mm(吊顶)`
      : device.installHeightMm === 0
        ? '地面齐平'
        : `H=${device.installHeightMm}mm`

  return (
    <Group
      x={posPx.xPx}
      y={posPx.yPx}
      draggable={draggable}
      onClick={(e) => {
        e.cancelBubble = true
        onSelect(Boolean(e.evt.shiftKey))
      }}
      onContextMenu={(e) => {
        e.evt.preventDefault()
        e.cancelBubble = true
        onContextMenu?.(e)
      }}
      onDragEnd={(e) => {
        const nextXMm = Math.round(e.target.x() * scaleMmPerPx)
        const nextYMm = Math.round(e.target.y() * scaleMmPerPx)
        onDragEndMm(nextXMm, nextYMm)
      }}
    >
      {/* 连线起点高亮圈（点 A 连 B 时醒目提示） */}
      {isLinkSource && (
        <Circle
          x={0}
          y={0}
          radius={24 * invScale}
          stroke="#EC4899"
          strokeWidth={2.2 * invScale}
          fill="rgba(236, 72, 153, 0.14)"
        />
      )}

      {/* 选中高亮外圈 */}
      {selected && !isLinkSource && (
        <Circle
          x={0}
          y={0}
          radius={20 * invScale}
          stroke="#38BDF8"
          strokeWidth={1.6 * invScale}
          dash={[4 * invScale, 3 * invScale]}
        />
      )}

      {/* 与当前选中设备/开关存在拓扑连接的高亮指向圈 */}
      {isRelatedToSelected && !selected && !isLinkSource && (
        <Circle
          x={0}
          y={0}
          radius={21 * invScale}
          stroke="#10B981"
          strokeWidth={1.8 * invScale}
          fill="rgba(16, 185, 129, 0.12)"
          dash={[5 * invScale, 3 * invScale]}
        />
      )}

      {workMode === 'cad' ? (
        <Group scaleX={invScale} scaleY={invScale}>
          {/* 透明命中热区 */}
          <Circle x={0} y={0} radius={16} fill="rgba(0,0,0,0.001)" />
          {/* 旋转符号本体（不影响文字角标朝向） */}
          <Group rotation={device.rotationDeg}>
            {symbolSpec.primitives.map((prim, idx) => {
              if (prim.kind === 'circle') {
                return (
                  <Circle
                    key={idx}
                    x={prim.cx}
                    y={prim.cy}
                    radius={prim.r}
                    stroke={strokeColor}
                    strokeWidth={1.6}
                    fill={prim.filled ? strokeColor : undefined}
                  />
                )
              }
              if (prim.kind === 'line') {
                return (
                  <Line
                    key={idx}
                    points={prim.points}
                    stroke={strokeColor}
                    strokeWidth={1.5}
                    dash={prim.dashed ? [4, 3] : undefined}
                  />
                )
              }
              if (prim.kind === 'rect') {
                return (
                  <Rect
                    key={idx}
                    x={prim.x}
                    y={prim.y}
                    width={prim.width}
                    height={prim.height}
                    cornerRadius={prim.cornerRadius ?? 0}
                    stroke={strokeColor}
                    strokeWidth={1.5}
                  />
                )
              }
              if (prim.kind === 'arc') {
                return (
                  <Arc
                    key={idx}
                    x={prim.cx}
                    y={prim.cy}
                    innerRadius={prim.r}
                    outerRadius={prim.r}
                    angle={prim.endAngle - prim.startAngle}
                    rotation={prim.startAngle}
                    stroke={strokeColor}
                    strokeWidth={1.3}
                    dash={prim.dashed ? [3, 3] : undefined}
                  />
                )
              }
              if (prim.kind === 'text') {
                return (
                  <KonvaText
                    key={idx}
                    x={prim.x}
                    y={prim.y}
                    text={prim.text}
                    fontSize={prim.fontSize}
                    fontStyle="bold"
                    fill={strokeColor}
                  />
                )
              }
              return null
            })}
          </Group>

          {/* 工程与工人施工直读标注：支持 全显 / 精简编号 / 暂时隐藏（选中及关联设备自动展开） */}
          {showFullCard ? (
            <Group x={14} y={-14}>
              <Rect
                x={-3}
                y={-2}
                width={154}
                height={28 + relationLines.length * 12}
                cornerRadius={3}
                fill={theme === 'dark' ? 'rgba(15, 23, 42, 0.9)' : 'rgba(255, 255, 255, 0.94)'}
                stroke={
                  selected || isLinkSource
                    ? '#38BDF8'
                    : isRelatedToSelected
                      ? '#10B981'
                      : 'rgba(148, 163, 184, 0.45)'
                }
                strokeWidth={selected || isRelatedToSelected ? 1.2 : 0.8}
              />
              <KonvaText
                x={2}
                y={1}
                text={`${device.deviceCode} ${symbolSpec.name}`}
                fontSize={10}
                fontStyle="bold"
                fill={theme === 'dark' ? '#F8FAFC' : '#0F172A'}
              />
              <KonvaText
                x={2}
                y={13}
                text={`${heightBadgeText} · ${
                  device.lighting
                    ? `${device.lighting.beamAngleDeg}°/${device.lighting.powerW}W`
                    : device.snapshot.powerMode
                }`}
                fontSize={9}
                fontFamily="monospace"
                fill={theme === 'dark' ? '#FCD34D' : '#0369A1'}
              />
              {relationLines.map((rel, rIdx) => (
                <KonvaText
                  key={rIdx}
                  x={2}
                  y={25 + rIdx * 11}
                  text={rel}
                  fontSize={9}
                  fill={
                    rel.startsWith('联')
                      ? theme === 'dark'
                        ? '#F0ABFC'
                        : '#9333EA'
                      : theme === 'dark'
                        ? '#38BDF8'
                        : '#0284C7'
                  }
                />
              ))}
            </Group>
          ) : showCompactCode ? (
            <KonvaText
              x={14}
              y={-6}
              text={device.deviceCode}
              fontSize={10}
              fontFamily="monospace"
              fill={theme === 'dark' ? '#E2E8F0' : '#0F172A'}
            />
          ) : null}
        </Group>
      ) : (
        /* 智能展示模式：友好实物圆角徽章（含朝向旋转小三角） + 中文名称 + 联动同步展示 */
        <Group scaleX={invScale} scaleY={invScale}>
          <Group rotation={device.rotationDeg}>
            <Circle
              x={0}
              y={0}
              radius={13}
              fill={theme === 'dark' ? '#161920' : '#FFFFFF'}
              stroke={isLinkSource ? '#EC4899' : selected ? '#38BDF8' : categoryColor}
              strokeWidth={2}
              shadowColor="rgba(0,0,0,0.45)"
              shadowBlur={6}
            />
            <Circle x={0} y={0} radius={5} fill={categoryColor} />
            {/* 朝向指针（让用户在展示模式下也能直观看到设备旋转朝向） */}
            <Line points={[13, -3, 19, 0, 13, 3]} closed fill={categoryColor} />
          </Group>
          {(showFullCard || showCompactCode) && (
            <KonvaText
              x={-68}
              y={16}
              width={136}
              align="center"
              text={
                showFullCard
                  ? [
                      `${device.deviceCode} ${symbolSpec.name}`,
                      heightBadgeText,
                      ...relationLines
                    ].join('\n')
                  : device.deviceCode
              }
              fontSize={9.5}
              fontStyle="bold"
              fill={theme === 'dark' ? '#E6EDF3' : '#0F172A'}
            />
          )}
        </Group>
      )}
    </Group>
  )
}
