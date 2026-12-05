import { describe, expect, it } from 'vitest'
import { decodeDxfBuffer, parseDxfContent } from '../../src/main/parsers/dxfConverter'

/**
 * 含 INSERT 块、负缩放镜像、DIMENSION 标注块、LWPOLYLINE 圆弧凸度(bulge)、ELLIPSE、SOLID、PaperSpace 过滤的 DXF 测试用例
 */
const COMPLEX_DXF = `0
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
DS-门窗
70
0
62
3
6
CONTINUOUS
0
ENDTAB
0
ENDSEC
0
SECTION
2
BLOCKS
0
BLOCK
8
0
2
DOOR_BLOCK
70
0
10
0
20
0
30
0
0
LINE
8
0
10
0
20
0
11
0
21
900
0
ARC
8
0
10
0
20
0
40
900
50
0
51
90
0
ENDBLK
0
BLOCK
8
0
2
*D1
70
0
10
0
20
0
30
0
0
LINE
8
SH-尺寸标注
10
0
20
1000
11
3000
21
1000
0
MTEXT
8
SH-尺寸标注
10
1500
20
1100
40
200
1
3000
0
ENDBLK
0
ENDSEC
0
SECTION
2
ENTITIES
0
INSERT
8
DS-门窗
2
DOOR_BLOCK
10
2000
20
-3000
41
-1
42
1
50
0
0
DIMENSION
8
SH-尺寸标注
2
*D1
10
3000
20
1000
0
LWPOLYLINE
8
0
90
2
70
0
10
0
20
0
42
1
10
1000
20
0
0
ELLIPSE
8
0
10
500
20
-500
11
300
21
0
40
0.5
41
0
42
6.283185
0
SOLID
8
0
10
0
20
0
11
100
21
0
12
0
22
100
13
100
23
100
0
LINE
8
0
67
1
10
99999
20
99999
11
100100
21
100100
0
ENDSEC
0
EOF
`

describe('复杂国标 CAD DXF 块/标注/编码完整解析验证', () => {
  it('正确展开 INSERT 镜像图块、DIMENSION 标注块、bulge 凸度圆弧、ELLIPSE、SOLID 并剔除 PaperSpace', () => {
    const result = parseDxfContent(COMPLEX_DXF)

    // 1. PaperSpace 图元（67=1）坐标 (99999, -99999) 必须被排除在外接范围之外
    expect(result.boundsMm).not.toBeNull()
    expect(result.boundsMm!.maxX).toBeLessThan(10000)

    // 2. 门图块（LINE + 镜像 ARC->polyline）全部继承到 DS-门窗 图层
    const doorEntities = result.entities.filter((e) => e.layerName === 'DS-门窗')
    expect(doorEntities.length).toBe(2)

    // 3. DIMENSION 匿名块 *D1 应展开为线与文本 '3000'
    const dimTexts = result.entities.filter(
      (e) => e.layerName === 'SH-尺寸标注' && e.geometry.type === 'text'
    )
    expect(dimTexts).toHaveLength(1)

    // 4. LWPOLYLINE 带 bulge=1 凸度应插值超过 2 个采样点
    const bulgePoly = result.entities.find(
      (e) => e.geometry.type === 'polyline' && e.geometry.points.length > 4
    )
    expect(bulgePoly).toBeDefined()

    // 5. ELLIPSE 和 SOLID 都已成功转为 polyline
    const polys = result.entities.filter((e) => e.geometry.type === 'polyline')
    expect(polys.length).toBeGreaterThanOrEqual(4)
  })

  it('UTF-8 与 ANSI_936/GBK 中文 DXF 字节流应零乱码智能解码', () => {
    const utf8Text = '客厅平面图-智能照明'
    expect(decodeDxfBuffer(Buffer.from(utf8Text, 'utf8'))).toBe(utf8Text)

    // GBK 字节序列：中文 "客厅" (0xBF 0xCD 0xCC 0xFC) 在 UTF-8 解码会产生 \uFFFD，应自动转为 gb18030 解码
    const gbkBytes = Buffer.from([0xbf, 0xcd, 0xcc, 0xfc])
    expect(decodeDxfBuffer(gbkBytes)).toBe('客厅')
  })
})
