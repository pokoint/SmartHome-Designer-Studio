import React, { useEffect, useMemo, useRef, useState } from 'react'
import * as THREE from 'three'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { OrbitControls } from '@react-three/drei'
import {
  computeFixtureLight3D,
  computeSceneBounds3D,
  extractCablePaths3D,
  extractDevices3D,
  extractRooms3D,
  extractWalls3D,
  type CablePath3D,
  type Device3DModel,
  type FixtureLight3D,
  type RoomShape3D,
  type SceneBounds3D,
  type WallBox3D
} from '@shared/lighting/scene3d'
import type {
  AmbientPreset,
  Camera3DMode,
  CeilingDisplayMode
} from '@shared/types/domain'
import { useWorkbenchStore } from '@renderer/store/useWorkbenchStore'
import { Cable, Compass, Eye, Footprints, Layers, Lightbulb, Moon, RotateCcw, Sun, Sunset } from 'lucide-react'

/**
 * 3D 室内白模与智能灯光实时渲染视口（React.lazy 按需懒加载）
 * - 严格从 Store 中同一份 SSOT（rooms / cadEntities / devices）派生 3D 几何与光源，绝不回写/修改坐标
 * - 支持全亮/会客/观影/起夜等灯光情景实时调光与调色温
 * - 支持 白天/黄昏/夜晚 环境光、吊顶三态（隐藏/半透明/实体）与 鸟瞰/第一人称漫游（WASD + 拖拽视角）
 */

const AMBIENT_CONFIG: Record<
  AmbientPreset,
  {
    bg: string
    ambientColor: string
    ambientIntensity: number
    dirColor: string
    dirIntensity: number
    gridCell: string
    gridSection: string
  }
> = {
  day: {
    bg: '#e2e8f0',
    ambientColor: '#ffffff',
    ambientIntensity: 0.9,
    dirColor: '#fffbeb',
    dirIntensity: 1.15,
    gridCell: '#cbd5e1',
    gridSection: '#94a3b8'
  },
  dusk: {
    bg: '#162032',
    ambientColor: '#cbd5e1',
    ambientIntensity: 0.36,
    dirColor: '#fdba74',
    dirIntensity: 0.42,
    gridCell: '#24324a',
    gridSection: '#384b6b'
  },
  night: {
    bg: '#080b12',
    ambientColor: '#94a3b8',
    ambientIntensity: 0.14,
    dirColor: '#60a5fa',
    dirIntensity: 0.16,
    gridCell: '#161f30',
    gridSection: '#26344d'
  }
}

/** 根据房间多边形构建贴地或吊顶的 Three.js Shape 挤压几何体 */
function buildRoomPrismGeometry(pointsXZ: Array<{ x: number; z: number }>, thicknessM: number): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape()
  pointsXZ.forEach((pt, idx) => {
    // 网格旋转 rotation.x = -Math.PI/2 后，局部 +Y 映射到世界 -Z，故传入 -pt.z
    if (idx === 0) {
      shape.moveTo(pt.x, -pt.z)
    } else {
      shape.lineTo(pt.x, -pt.z)
    }
  })
  shape.closePath()

  return new THREE.ExtrudeGeometry(shape, {
    depth: thicknessM,
    bevelEnabled: false,
    steps: 1
  })
}

/** 房间地台与天花板组件（带资源自动销毁） */
const RoomSlabMesh: React.FC<{
  room: RoomShape3D
  ceilingMode: CeilingDisplayMode
  isDay: boolean
}> = ({ room, ceilingMode, isDay }) => {
  const floorGeom = useMemo(() => buildRoomPrismGeometry(room.pointsXZ, 0.04), [room.pointsXZ])
  const ceilingGeom = useMemo(() => buildRoomPrismGeometry(room.pointsXZ, 0.05), [room.pointsXZ])

  useEffect(() => {
    return () => {
      floorGeom.dispose()
      ceilingGeom.dispose()
    }
  }, [floorGeom, ceilingGeom])

  return (
    <group>
      {/* 房间地板台面 */}
      <mesh geometry={floorGeom} position={[0, 0.005, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <meshStandardMaterial
          color={isDay ? '#f1f5f9' : '#334155'}
          roughness={0.85}
          metalness={0.05}
        />
      </mesh>

      {/* 吊顶天花板（支持隐藏 / 半透明 / 实体） */}
      {ceilingMode !== 'hidden' && (
        <mesh
          geometry={ceilingGeom}
          position={[0, room.ceilingHeightM, 0]}
          rotation={[-Math.PI / 2, 0, 0]}
          receiveShadow
          castShadow={ceilingMode === 'solid'}
        >
          <meshStandardMaterial
            color="#e2e8f0"
            roughness={0.9}
            transparent={ceilingMode === 'translucent'}
            opacity={ceilingMode === 'translucent' ? 0.24 : 1}
            side={THREE.DoubleSide}
          />
        </mesh>
      )}
    </group>
  )
}

/** 3D 室内墙体白模批量实例化渲染（数百段识别墙体仅需 1 次 GPU Draw Call，防 Windows 集成显卡卡死） */
const WallsInstancedMesh: React.FC<{ walls: WallBox3D[] }> = ({ walls }) => {
  const meshRef = useRef<THREE.InstancedMesh | null>(null)
  const geometry = useMemo(() => new THREE.BoxGeometry(1, 1, 1), [])
  const material = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: '#e8ecf2',
        roughness: 0.82,
        metalness: 0.04
      }),
    []
  )

  useEffect(() => {
    return () => {
      geometry.dispose()
      material.dispose()
    }
  }, [geometry, material])

  useEffect(() => {
    const mesh = meshRef.current
    if (!mesh) return
    const dummy = new THREE.Object3D()
    walls.forEach((wall, idx) => {
      dummy.position.set(wall.centerX, wall.centerY, wall.centerZ)
      dummy.rotation.set(0, wall.rotationYRad, 0)
      dummy.scale.set(
        Math.max(0.01, wall.lengthM),
        Math.max(0.01, wall.heightM),
        Math.max(0.01, wall.thicknessM)
      )
      dummy.updateMatrix()
      mesh.setMatrixAt(idx, dummy.matrix)
    })
    mesh.count = walls.length
    mesh.instanceMatrix.needsUpdate = true
  }, [walls])

  if (walls.length === 0) return null
  return (
    <instancedMesh
      key={`walls-${walls.length}`}
      ref={meshRef}
      args={[geometry, material, walls.length]}
      castShadow
      receiveShadow
    />
  )
}

/** 3D 分类水电与智能终端设备白模节点（开关/插座/配电箱/热水器/空调/电视/家电按真实标高渲染） */
const Device3DModelNode: React.FC<{
  model: Device3DModel
  selected: boolean
  onSelect: (deviceId: string) => void
}> = ({ model, selected, onSelect }) => {
  const baseColor = selected ? '#38bdf8' : model.colorHex
  return (
    <group
      position={[model.position.x, model.position.y, model.position.z]}
      rotation={[0, model.rotationYRad, 0]}
      onClick={(e) => {
        e.stopPropagation()
        onSelect(model.deviceId)
      }}
    >
      {model.shapeKind === 'water_heater' ? (
        <mesh castShadow>
          <cylinderGeometry
            args={[
              model.dimensionsM.d / 2,
              model.dimensionsM.d / 2,
              model.dimensionsM.w,
              18
            ]}
          />
          <meshStandardMaterial color={baseColor} roughness={0.35} metalness={0.2} />
        </mesh>
      ) : model.shapeKind === 'sensor' ? (
        <mesh castShadow>
          <cylinderGeometry args={[0.075, 0.085, 0.04, 16]} />
          <meshStandardMaterial color={baseColor} roughness={0.4} />
        </mesh>
      ) : (
        <mesh castShadow receiveShadow>
          <boxGeometry
            args={[model.dimensionsM.w, model.dimensionsM.h, model.dimensionsM.d]}
          />
          <meshStandardMaterial
            color={baseColor}
            roughness={model.shapeKind === 'tv' ? 0.25 : 0.55}
            metalness={model.shapeKind === 'box' || model.shapeKind === 'appliance' ? 0.25 : 0.05}
          />
        </mesh>
      )}
    </group>
  )
}

/** 3D 水电强弱电立管与走线透视图 */
const CableRun3DTube: React.FC<{ path: CablePath3D }> = ({ path }) => {
  const geom = useMemo(() => {
    if (path.points3D.length < 2) return null
    const vecs = path.points3D.map((p) => new THREE.Vector3(p.x, p.y, p.z))
    const curve = new THREE.CurvePath<THREE.Vector3>()
    for (let i = 0; i < vecs.length - 1; i++) {
      if (vecs[i].distanceTo(vecs[i + 1]) > 0.01) {
        curve.add(new THREE.LineCurve3(vecs[i], vecs[i + 1]))
      }
    }
    if (curve.curves.length === 0) return null
    return new THREE.TubeGeometry(
      curve,
      Math.max(8, curve.curves.length * 4),
      path.cableKind.startsWith('water_') ? 0.018 : 0.013,
      6,
      false
    )
  }, [path.cableKind, path.points3D])

  useEffect(() => {
    return () => {
      geom?.dispose()
    }
  }, [geom])

  if (!geom) return null
  return (
    <mesh geometry={geom}>
      <meshStandardMaterial
        color={path.colorHex}
        emissive={path.colorHex}
        emissiveIntensity={0.35}
        roughness={0.4}
      />
    </mesh>
  )
}

/** 单个智能灯具 3D 模型 + SpotLight / Strip 实时渲染 */
const FixtureLightNode: React.FC<{
  light: FixtureLight3D
  showCone: boolean
  selected: boolean
  enableShadow?: boolean
  onSelect: (deviceId: string) => void
}> = ({ light, showCone, selected, enableShadow = false, onSelect }) => {
  // R3F SpotLight 必须将 target 对象挂入场景树，否则默认始终照向世界原点 (0,0,0)
  const targetObj = useMemo(() => new THREE.Object3D(), [])

  useEffect(() => {
    targetObj.position.set(light.target.x, light.target.y, light.target.z)
    targetObj.updateMatrixWorld()
  }, [targetObj, light.target.x, light.target.y, light.target.z])

  // 计算可选 3D 光锥体朝向与几何尺寸
  const coneTransform = useMemo(() => {
    const startVec = new THREE.Vector3(light.position.x, light.position.y, light.position.z)
    const endVec = new THREE.Vector3(light.target.x, light.target.y, light.target.z)
    const dir = endVec.clone().sub(startVec)
    const height = Math.max(0.2, dir.length())
    const mid = startVec.clone().addScaledVector(dir, 0.5)
    // ConeGeometry 默认尖端朝 +Y、底面朝 -Y；要让尖端位于 startVec 并指向 endVec，需让局部 -Y 对齐 dir
    const quat = new THREE.Quaternion().setFromUnitVectors(
      new THREE.Vector3(0, -1, 0),
      dir.clone().normalize()
    )
    return { mid, height, quat }
  }, [light.position, light.target])

  const emissiveStrength = light.isOn ? 0.4 + (light.dimmingPercent / 100) * 1.4 : 0

  return (
    <group>
      <primitive object={targetObj} />

      {/* 灯具本体外壳（可点击选中并与右侧检查器联动） */}
      {light.kind === 'strip' ? (
        <mesh
          position={[light.position.x, light.position.y, light.position.z]}
          rotation={[0, light.rotationYRad, 0]}
          onClick={(e) => {
            e.stopPropagation()
            onSelect(light.deviceId)
          }}
        >
          <boxGeometry args={[1.4, 0.04, 0.06]} />
          <meshStandardMaterial
            color={selected ? '#38bdf8' : '#cbd5e1'}
            emissive={light.colorHex}
            emissiveIntensity={emissiveStrength}
            roughness={0.35}
          />
        </mesh>
      ) : (
        <mesh
          position={[light.position.x, light.position.y, light.position.z]}
          onClick={(e) => {
            e.stopPropagation()
            onSelect(light.deviceId)
          }}
        >
          <cylinderGeometry args={[0.085, 0.095, 0.05, 16]} />
          <meshStandardMaterial
            color={selected ? '#38bdf8' : '#e2e8f0'}
            emissive={light.colorHex}
            emissiveIntensity={emissiveStrength}
            roughness={0.3}
          />
        </mesh>
      )}

      {/* 实际 3D 光源：聚光灯或线型洗墙补光（仅主灯开启实时投影避免 WebGL 纹理单元溢出黑屏） */}
      {light.isOn && light.kind === 'spot' && (
        <spotLight
          position={[light.position.x, Math.max(0.1, light.position.y - 0.04), light.position.z]}
          target={targetObj}
          color={light.colorHex}
          intensity={light.intensity}
          distance={light.distanceM}
          angle={light.angleRad}
          penumbra={light.penumbra}
          decay={1.25}
          castShadow={enableShadow}
          shadow-mapSize-width={512}
          shadow-mapSize-height={512}
          shadow-bias={-0.0008}
        />
      )}

      {light.isOn && light.kind === 'strip' && (
        <pointLight
          position={[light.position.x, Math.max(0.1, light.position.y - 0.12), light.position.z]}
          color={light.colorHex}
          intensity={light.intensity * 0.85}
          distance={light.distanceM}
          decay={1.35}
        />
      )}

      {/* 可选半透明光锥辅助预览 */}
      {showCone && light.isOn && light.kind === 'spot' && (
        <mesh
          position={[coneTransform.mid.x, coneTransform.mid.y, coneTransform.mid.z]}
          quaternion={coneTransform.quat}
        >
          <coneGeometry args={[Math.min(2.6, Math.max(0.25, light.coneRadiusM)), coneTransform.height, 24, 1, true]} />
          <meshBasicMaterial
            color={light.colorHex}
            transparent
            opacity={0.07 + (light.dimmingPercent / 100) * 0.12}
            side={THREE.DoubleSide}
            depthWrite={false}
          />
        </mesh>
      )}
    </group>
  )
}

/** 相机控制器（支持 鸟瞰 Orbit + 重置视角 + 第一人称 WASD 漫游） */
const SceneCameraController: React.FC<{
  cameraMode: Camera3DMode
  bounds: SceneBounds3D
  resetNonce: number
}> = ({ cameraMode, bounds, resetNonce }) => {
  const { camera, gl } = useThree()
  const keysPressed = useRef<Record<string, boolean>>({})
  const draggingLook = useRef(false)
  const lastMouse = useRef({ x: 0, y: 0 })
  const yawPitch = useRef({ yaw: -Math.PI * 0.25, pitch: -0.05 })
  const orbitTarget = useMemo<[number, number, number]>(
    () => [bounds.centerX, 0.9, bounds.centerZ],
    // 仅在显式重置或首次初始化时锚定 Orbit 目标，防止拖拽调光滑块后重渲染抢回相机视角
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [resetNonce]
  )

  // 重置或切换相机模式时自动对准房屋中心
  useEffect(() => {
    const dist = Math.max(6, bounds.spanM * 0.95)
    if (cameraMode === 'orbit') {
      camera.position.set(bounds.centerX + dist * 0.65, dist * 0.72, bounds.centerZ + dist * 0.75)
      camera.lookAt(bounds.centerX, 1.0, bounds.centerZ)
    } else {
      // 第一人称站在房屋中心南侧往室内看，眼高 1.65m
      camera.position.set(bounds.centerX, 1.65, bounds.maxZ - 0.8)
      yawPitch.current = { yaw: 0, pitch: -0.04 }
      const euler = new THREE.Euler(yawPitch.current.pitch, yawPitch.current.yaw, 0, 'YXZ')
      camera.quaternion.setFromEuler(euler)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [camera, cameraMode, resetNonce])

  // 漫游模式键盘与鼠标左键拖拽视角监听
  useEffect(() => {
    if (cameraMode !== 'walkthrough') return

    const isTypingInInput = (target: EventTarget | null) => {
      if (!(target instanceof HTMLElement)) return false
      const tag = target.tagName
      return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT'
    }

    const onKeyDown = (e: KeyboardEvent) => {
      if (isTypingInInput(e.target)) return
      keysPressed.current[e.code] = true
    }
    const onKeyUp = (e: KeyboardEvent) => {
      keysPressed.current[e.code] = false
    }
    const onWindowBlur = () => {
      keysPressed.current = {}
      draggingLook.current = false
    }
    const dom = gl.domElement
    const onMouseDown = (e: MouseEvent) => {
      if (e.button === 0 || e.button === 2) {
        draggingLook.current = true
        lastMouse.current = { x: e.clientX, y: e.clientY }
      }
    }
    const onMouseMove = (e: MouseEvent) => {
      if (!draggingLook.current) return
      const dx = e.clientX - lastMouse.current.x
      const dy = e.clientY - lastMouse.current.y
      lastMouse.current = { x: e.clientX, y: e.clientY }
      yawPitch.current.yaw -= dx * 0.0045
      yawPitch.current.pitch = Math.max(
        -Math.PI / 2.4,
        Math.min(Math.PI / 2.4, yawPitch.current.pitch - dy * 0.0045)
      )
    }
    const onMouseUp = () => {
      draggingLook.current = false
    }

    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('keyup', onKeyUp)
    window.addEventListener('blur', onWindowBlur)
    dom.addEventListener('mousedown', onMouseDown)
    window.addEventListener('mousemove', onMouseMove)
    window.addEventListener('mouseup', onMouseUp)

    return () => {
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
      window.removeEventListener('blur', onWindowBlur)
      dom.removeEventListener('mousedown', onMouseDown)
      window.removeEventListener('mousemove', onMouseMove)
      window.removeEventListener('mouseup', onMouseUp)
      keysPressed.current = {}
      draggingLook.current = false
    }
  }, [cameraMode, gl.domElement])

  useFrame((_, delta) => {
    if (cameraMode !== 'walkthrough') return
    const euler = new THREE.Euler(yawPitch.current.pitch, yawPitch.current.yaw, 0, 'YXZ')
    camera.quaternion.setFromEuler(euler)

    const speed = 3.6 * Math.min(0.1, delta)
    const forward = new THREE.Vector3(0, 0, -1).applyEuler(new THREE.Euler(0, yawPitch.current.yaw, 0))
    const right = new THREE.Vector3(1, 0, 0).applyEuler(new THREE.Euler(0, yawPitch.current.yaw, 0))

    if (keysPressed.current['KeyW'] || keysPressed.current['ArrowUp']) {
      camera.position.addScaledVector(forward, speed)
    }
    if (keysPressed.current['KeyS'] || keysPressed.current['ArrowDown']) {
      camera.position.addScaledVector(forward, -speed)
    }
    if (keysPressed.current['KeyD'] || keysPressed.current['ArrowRight']) {
      camera.position.addScaledVector(right, speed)
    }
    if (keysPressed.current['KeyA'] || keysPressed.current['ArrowLeft']) {
      camera.position.addScaledVector(right, -speed)
    }
    camera.position.y = 1.65
  })

  if (cameraMode === 'orbit') {
    return (
      <OrbitControls
        makeDefault
        target={orbitTarget}
        enableDamping
        dampingFactor={0.08}
        maxPolarAngle={Math.PI / 2 - 0.03}
        minDistance={1.5}
        maxDistance={Math.max(25, bounds.spanM * 3)}
      />
    )
  }

  return null
}

/** 3D 视口主组件（默认导出，供 React.lazy 动态导入） */
const Scene3DViewport: React.FC = () => {
  const {
    activeProject,
    activeFloorId,
    rooms,
    cadEntities,
    devices,
    cableRuns,
    lightingScenes,
    activeLightingSceneId,
    ambientPreset3D,
    ceilingMode3D,
    cameraMode3D,
    showLightCones3D,
    showPipes3D,
    sceneOverrideDraft,
    selectedDeviceId,
    setSelectedDeviceId,
    setAmbientPreset3D,
    setCeilingMode3D,
    setCameraMode3D,
    toggleLightCones3D,
    togglePipes3D,
    selectLightingScene,
    seedDefaultLightingScenes
  } = useWorkbenchStore()

  const layers = useMemo(
    () => activeProject?.layers.filter((l) => l.floorId === activeFloorId) ?? [],
    [activeProject?.layers, activeFloorId]
  )

  const [resetNonce, setResetNonce] = useState(0)

  const activeFloor = activeProject?.floors.find((f) => f.id === activeFloorId)
  const floorElevationMm = activeFloor?.elevationMm ?? 2800
  const ceilingHeightMm = activeFloor?.ceilingHeightMm ?? 2600

  const walls3D = useMemo(
    () => extractWalls3D(cadEntities, layers, rooms, floorElevationMm),
    [cadEntities, layers, rooms, floorElevationMm]
  )

  const rooms3D = useMemo(
    () => extractRooms3D(rooms, ceilingHeightMm),
    [rooms, ceilingHeightMm]
  )

  const lights3D = useMemo(() => {
    const out: FixtureLight3D[] = []
    for (const dev of devices) {
      const override = sceneOverrideDraft[dev.id]
      const computed = computeFixtureLight3D(dev, ceilingHeightMm, override)
      if (computed) out.push(computed)
    }
    return out
  }, [devices, ceilingHeightMm, sceneOverrideDraft])

  const devices3D = useMemo(
    () => extractDevices3D(devices, ceilingHeightMm),
    [devices, ceilingHeightMm]
  )

  const cablePaths3D = useMemo(
    () => (showPipes3D ? extractCablePaths3D(cableRuns, devices, ceilingHeightMm) : []),
    [showPipes3D, cableRuns, devices, ceilingHeightMm]
  )

  const bounds = useMemo(
    () => computeSceneBounds3D(walls3D, rooms3D, lights3D, devices3D),
    [walls3D, rooms3D, lights3D, devices3D]
  )

  const ambientCfg = AMBIENT_CONFIG[ambientPreset3D]

  return (
    <div className="relative h-full w-full overflow-hidden">
      {/* Three.js R3F 画布 */}
      <Canvas
        shadows
        dpr={[1, 2]}
        camera={{ fov: 46, near: 0.1, far: 160 }}
        gl={{ antialias: true, toneMapping: THREE.ACESFilmicToneMapping, toneMappingExposure: 1.05 }}
        onPointerMissed={() => setSelectedDeviceId(null)}
      >
        <color attach="background" args={[ambientCfg.bg]} />

        {/* 基础环境光与柔和天光 */}
        <ambientLight color={ambientCfg.ambientColor} intensity={ambientCfg.ambientIntensity} />
        <directionalLight
          position={[bounds.centerX + 8, 14, bounds.centerZ + 6]}
          color={ambientCfg.dirColor}
          intensity={ambientCfg.dirIntensity}
          castShadow
          shadow-mapSize-width={1024}
          shadow-mapSize-height={1024}
        />

        {/* 地坪网格底板 */}
        <mesh
          rotation={[-Math.PI / 2, 0, 0]}
          position={[bounds.centerX, -0.002, bounds.centerZ]}
          receiveShadow
        >
          <planeGeometry args={[Math.max(40, bounds.spanM * 3), Math.max(40, bounds.spanM * 3)]} />
          <meshStandardMaterial
            color={ambientPreset3D === 'day' ? '#cbd5e1' : '#0f172a'}
            roughness={0.95}
          />
        </mesh>
        <gridHelper
          args={[
            Math.max(30, Math.ceil(bounds.spanM * 2.2)),
            Math.max(30, Math.ceil(bounds.spanM * 2.2)),
            ambientCfg.gridSection,
            ambientCfg.gridCell
          ]}
          position={[bounds.centerX, 0.001, bounds.centerZ]}
        />

        {/* 房间地板与可切换吊顶 */}
        {rooms3D.map((room) => (
          <RoomSlabMesh
            key={room.id}
            room={room}
            ceilingMode={ceilingMode3D}
            isDay={ambientPreset3D === 'day'}
          />
        ))}

        {/* 挤出墙体白模（支持由 CAD 导入双线墙体单批次 InstancedMesh 生成） */}
        <WallsInstancedMesh walls={walls3D} />

        {/* 非灯具智能与水电设备三维模型（严格读取 SSOT 安装高度与旋转朝向） */}
        {devices3D.map((model) => (
          <Device3DModelNode
            key={model.deviceId}
            model={model}
            selected={model.deviceId === selectedDeviceId}
            onSelect={setSelectedDeviceId}
          />
        ))}

        {/* 3D 强弱电及水路三维立管透视图 */}
        {cablePaths3D.map((cp) => (
          <CableRun3DTube key={cp.id} path={cp} />
        ))}

        {/* 智能灯光光源与光锥（最多前 4 盏主射灯投射实时阴影，防止多灯超 GPU 纹理单元崩溃） */}
        {(() => {
          let shadowCount = 0
          return lights3D.map((light) => {
            const enableShadow =
              light.isOn && light.kind === 'spot' && shadowCount < 4
            if (enableShadow) shadowCount += 1
            return (
              <FixtureLightNode
                key={light.deviceId}
                light={light}
                showCone={showLightCones3D}
                selected={light.deviceId === selectedDeviceId}
                enableShadow={enableShadow}
                onSelect={setSelectedDeviceId}
              />
            )
          })
        })()}

        <SceneCameraController
          cameraMode={cameraMode3D}
          bounds={bounds}
          resetNonce={resetNonce}
        />
      </Canvas>

      {/* 顶部悬浮 3D 控制条 */}
      <div className="pointer-events-auto absolute left-3 right-3 top-3 z-20 flex flex-wrap items-center justify-between gap-2">
        {/* 左侧：快捷灯光情景切换胶囊 */}
        <div className="glass-hud flex flex-wrap items-center gap-1 rounded-xl p-1">
          <span className="flex items-center gap-1 px-2 text-[11px] font-semibold text-cad-muted">
            <Lightbulb className="h-3.5 w-3.5 text-amber-400" />
            灯光情景:
          </span>
          {lightingScenes.length === 0 ? (
            <button
              type="button"
              onClick={() => void seedDefaultLightingScenes()}
              className="rounded-lg bg-cad-accent/20 px-2.5 py-1 text-[11px] text-cad-accent hover:bg-cad-accent/30"
            >
              + 一键生成 4 套情景
            </button>
          ) : (
            lightingScenes.map((scene) => {
              const active = scene.id === activeLightingSceneId
              return (
                <button
                  key={scene.id}
                  type="button"
                  onClick={() => selectLightingScene(scene.id)}
                  className={`rounded-lg px-2.5 py-1 text-[11px] font-medium transition ${
                    active
                      ? 'bg-cad-accent text-slate-950 font-semibold shadow-sm'
                      : 'text-cad-text hover:bg-cad-panelAlt'
                  }`}
                >
                  {scene.name}
                </button>
              )
            })
          )}
        </div>

        {/* 右侧：时段 / 吊顶 / 视角 / 3D管线 / 光锥 / 重置相机 */}
        <div className="glass-hud flex flex-wrap items-center gap-1.5 rounded-xl p-1">
          {/* 环境时段 */}
          <div className="flex items-center rounded bg-cad-panelAlt p-0.5">
            <button
              type="button"
              onClick={() => setAmbientPreset3D('day')}
              title="白天采光"
              className={`flex items-center gap-1 rounded px-2 py-0.5 text-[11px] ${
                ambientPreset3D === 'day'
                  ? 'bg-cad-accent font-semibold text-slate-950'
                  : 'text-cad-muted hover:text-cad-text'
              }`}
            >
              <Sun className="h-3 w-3" />
              白天
            </button>
            <button
              type="button"
              onClick={() => setAmbientPreset3D('dusk')}
              title="黄昏氛围"
              className={`flex items-center gap-1 rounded px-2 py-0.5 text-[11px] ${
                ambientPreset3D === 'dusk'
                  ? 'bg-cad-accent font-semibold text-slate-950'
                  : 'text-cad-muted hover:text-cad-text'
              }`}
            >
              <Sunset className="h-3 w-3" />
              黄昏
            </button>
            <button
              type="button"
              onClick={() => setAmbientPreset3D('night')}
              title="夜晚暗场（突出智能灯光）"
              className={`flex items-center gap-1 rounded px-2 py-0.5 text-[11px] ${
                ambientPreset3D === 'night'
                  ? 'bg-cad-accent font-semibold text-slate-950'
                  : 'text-cad-muted hover:text-cad-text'
              }`}
            >
              <Moon className="h-3 w-3" />
              夜晚
            </button>
          </div>

          {/* 吊顶显示 */}
          <button
            type="button"
            onClick={() => {
              const next: Record<CeilingDisplayMode, CeilingDisplayMode> = {
                hidden: 'translucent',
                translucent: 'solid',
                solid: 'hidden'
              }
              setCeilingMode3D(next[ceilingMode3D])
            }}
            className="flex items-center gap-1 rounded border border-cad-border bg-cad-panelAlt px-2 py-0.5 text-[11px] text-cad-text hover:border-cad-accent"
            title="点击切换吊顶形态"
          >
            <Layers className="h-3 w-3 text-cad-accent" />
            吊顶:{' '}
            {ceilingMode3D === 'hidden'
              ? '隐藏'
              : ceilingMode3D === 'translucent'
                ? '半透明'
                : '实体'}
          </button>

          {/* 相机模式 */}
          <button
            type="button"
            onClick={() =>
              setCameraMode3D(cameraMode3D === 'orbit' ? 'walkthrough' : 'orbit')
            }
            className={`flex items-center gap-1 rounded border px-2 py-0.5 text-[11px] ${
              cameraMode3D === 'walkthrough'
                ? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-300'
                : 'border-cad-border bg-cad-panelAlt text-cad-text'
            }`}
            title="切换鸟瞰旋转或第一人称漫游"
          >
            {cameraMode3D === 'orbit' ? (
              <>
                <Compass className="h-3 w-3 text-cad-accent" />
                鸟瞰旋转
              </>
            ) : (
              <>
                <Footprints className="h-3 w-3 text-emerald-400" />
                室内漫游(WASD)
              </>
            )}
          </button>

          {/* 3D 管线透视 */}
          <button
            type="button"
            onClick={togglePipes3D}
            className={`flex items-center gap-1 rounded border px-2 py-0.5 text-[11px] ${
              showPipes3D
                ? 'border-sky-500/60 bg-sky-500/15 text-sky-300'
                : 'border-cad-border bg-cad-panelAlt text-cad-muted'
            }`}
            title="显示或隐藏三维强弱电/给排水立管走线"
          >
            <Cable className="h-3 w-3" />
            3D管线
          </button>

          {/* 光锥显示 */}
          <button
            type="button"
            onClick={toggleLightCones3D}
            className={`flex items-center gap-1 rounded border px-2 py-0.5 text-[11px] ${
              showLightCones3D
                ? 'border-amber-500/60 bg-amber-500/15 text-amber-300'
                : 'border-cad-border bg-cad-panelAlt text-cad-muted'
            }`}
            title="切换 3D 聚光光锥预览"
          >
            <Eye className="h-3 w-3" />
            光锥
          </button>

          <button
            type="button"
            onClick={() => setResetNonce((n) => n + 1)}
            className="flex items-center gap-1 rounded border border-cad-border bg-cad-panelAlt px-2 py-0.5 text-[11px] text-cad-text hover:border-cad-accent"
            title="重置 3D 视角"
          >
            <RotateCcw className="h-3 w-3" />
            重置
          </button>
        </div>
      </div>

      {/* 左下角操作提示浮标 */}
      <div className="glass-hud pointer-events-none absolute bottom-3 left-3 z-20 rounded-xl px-3 py-1.5 text-[11px] text-cad-muted">
        {cameraMode3D === 'orbit'
          ? `鸟瞰：左键旋转 · 右键平移 · 滚轮缩放 | 已同步 ${walls3D.length} 段墙体 · ${lights3D.length} 灯 + ${devices3D.length} 水电终端(真实标高) · ${cablePaths3D.length} 条管线`
          : '漫游模式：W/A/S/D 或方向键室内行走（眼高 1.65m） · 按住鼠标左键拖拽环顾四周'}
      </div>
    </div>
  )
}

export default Scene3DViewport
