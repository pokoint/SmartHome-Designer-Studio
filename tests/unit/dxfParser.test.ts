import { describe, expect, it } from 'vitest'
import { parseDxfContent } from '../../src/main/parsers/dxfConverter'
import { worldToDxf } from '../../src/shared/geometry/coords'

/**
 * 标准 ASCII DXF 解析样本（单位：毫米 $INSUNITS=4，包含图层、LINE、LWPOLYLINE、ARC、TEXT）
 */
const SAMPLE_DXF = `0
SECTION
2
HEADER
9
$INSUNITS
70
4
0
ENDSEC
0
SECTION
2
TABLES
0
TABLE
2
LAYER
70
1
0
LAYER
2
A-WALL
70
0
62
7
6
CONTINUOUS
0
ENDTAB
0
ENDSEC
0
SECTION
2
ENTITIES
0
LINE
8
A-WALL
10
100.5
20
-2500.25
11
4100.5
21
-2500.25
0
LWPOLYLINE
8
A-WALL
90
3
70
1
10
0
20
0
10
3000
20
0
10
3000
20
-4000
0
ARC
8
A-WALL
10
1500
20
-1500
40
600
50
0
51
90
0
TEXT
8
A-WALL
10
500
20
-800
40
200
1
客厅主墙
50
0
0
ENDSEC
0
EOF
`

/**
 * DXF 解析器与 Y 轴翻转往返精度测试（tests/unit/dxfParser.test.ts）
 */
describe('DXF 解析器与 Y 轴翻转往返精度', () => {
  it('能正确解析图层、LINE、LWPOLYLINE、ARC 与 TEXT，且往返误差 < 0.01mm', () => {
    const result = parseDxfContent(SAMPLE_DXF)

    expect(result.layers.some((l) => l.name === 'A-WALL')).toBe(true)
    expect(result.entities).toHaveLength(4)

    const lineEnt = result.entities.find((e) => e.entityType === 'line')
    expect(lineEnt?.geometry.type).toBe('line')
    if (lineEnt?.geometry.type === 'line') {
      // DXF 中 y = -2500.25，翻转回内部 Y 轴向下应为 +2500.25
      expect(lineEnt.geometry.start.xMm).toBeCloseTo(100.5, 4)
      expect(lineEnt.geometry.start.yMm).toBeCloseTo(2500.25, 4)

      // 再转回 DXF 坐标，往返误差必须 < 0.01mm
      const backDxf = worldToDxf(lineEnt.geometry.start)
      expect(Math.abs(backDxf.x - 100.5)).toBeLessThan(0.01)
      expect(Math.abs(backDxf.y - -2500.25)).toBeLessThan(0.01)
    }

    const polyEnt = result.entities.find((e) => e.entityType === 'polyline')
    expect(polyEnt?.geometry.type).toBe('polyline')
    if (polyEnt?.geometry.type === 'polyline') {
      expect(polyEnt.geometry.closed).toBe(true)
      expect(polyEnt.geometry.points).toHaveLength(3)
      expect(polyEnt.geometry.points[2]).toEqual({ xMm: 3000, yMm: 4000 })
    }

    const arcEnt = result.entities.find((e) => e.entityType === 'arc')
    expect(arcEnt?.geometry.type).toBe('arc')
    if (arcEnt?.geometry.type === 'arc') {
      expect(arcEnt.geometry.radiusMm).toBe(600)
      expect(arcEnt.geometry.startAngleDeg).toBeCloseTo(-90, 4)
      expect(arcEnt.geometry.endAngleDeg).toBeCloseTo(0, 4)
    }

    const textEnt = result.entities.find((e) => e.entityType === 'text')
    expect(textEnt?.geometry.type).toBe('text')
    if (textEnt?.geometry.type === 'text') {
      expect(textEnt.geometry.text).toBe('客厅主墙')
      expect(textEnt.geometry.position).toEqual({ xMm: 500, yMm: 800 })
    }
  })
})
