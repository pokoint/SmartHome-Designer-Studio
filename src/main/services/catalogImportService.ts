import ExcelJS from 'exceljs'
import path from 'node:path'
import { upsertCatalogSkuInputSchema } from '../../shared/ipc/schemas'
import { getGbSymbol, isValidGbSymbolCode } from '../../shared/symbols/gbCatalog'
import type { ProductCatalogItem } from '../../shared/types/domain'
import type { AppDatabase } from '../db/client'
import { upsertCatalogSkuRecord } from '../db/repositories/catalogRepo'

/**
 * 本地产品库 Excel (.xlsx) / CSV (.csv) 模板生成与批量导入校验服务
 */

export interface CatalogImportReport {
  totalRows: number
  importedCount: number
  failedRows: Array<{ row: number; skuCode: string; message: string }>
  importedItems: ProductCatalogItem[]
}

const TEMPLATE_HEADERS = [
  '品牌名称*',
  '品类*(switch/light/sensor/network/gateway)',
  '型号名称*',
  '国标符号编码*',
  'SKU编码*',
  '规格描述*',
  '参考单价(元)*',
  '通信协议',
  '供电方式',
  '额定功率(W)',
  'PoE功率(W)',
  '网口数',
  '默认安装高度(mm)',
  '光束角(度)',
  '偏转角(度)',
  '光通量(lm)',
  '预览色温(K)',
  '预留项名称',
  '厂家最小要求(mm,可空)',
  '设计推荐预留(mm,可空)',
  '测量基准'
] as const

/** 生成带示例行与字段说明的标准 Excel (.xlsx) 导入模板 Buffer */
export async function buildCatalogTemplateBuffer(): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook()
  const sheet = workbook.addWorksheet('智能家居产品库导入模板')

  sheet.addRow([...TEMPLATE_HEADERS])
  sheet.addRow([
    'Aqara 绿米',
    'switch',
    'H1 Pro 三联开关',
    'SW_3G_1W',
    'AQ-H1P-3G-WHT',
    '雅致白（三键零火）',
    329,
    'Zigbee',
    'L+N',
    1.5,
    0,
    0,
    1300,
    '',
    '',
    '',
    '',
    '86底盒开孔深度',
    50,
    65,
    '完成墙面'
  ])
  sheet.addRow([
    '易来 Yeelight',
    'light',
    'M30 窄光束重点射灯',
    'LT_SPOT',
    'YL-M30-15D-10W',
    '10W 15° 防眩黑杯',
    319,
    'BLE Mesh',
    '220V_AC',
    10,
    0,
    0,
    2600,
    15,
    20,
    780,
    3000,
    '吊顶内净空高度',
    95,
    120,
    '完成吊顶'
  ])

  const headerRow = sheet.getRow(1)
  headerRow.font = { bold: true }
  sheet.columns.forEach((col) => {
    col.width = 20
  })

  const arrayBuffer = await workbook.xlsx.writeBuffer()
  return Buffer.from(arrayBuffer)
}

/** 轻量级 RFC4180 CSV 解析（支持带引号逗号字段与 UTF-8 BOM） */
function parseCsvLines(csvText: string): string[][] {
  const cleanText = csvText.replace(/^\uFEFF/, '')
  const rows: string[][] = []
  let currentRow: string[] = []
  let currentField = ''
  let inQuotes = false

  for (let i = 0; i < cleanText.length; i += 1) {
    const ch = cleanText[i]
    const next = cleanText[i + 1]

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        currentField += '"'
        i += 1
      } else if (ch === '"') {
        inQuotes = false
      } else {
        currentField += ch
      }
      continue
    }

    if (ch === '"') {
      inQuotes = true
    } else if (ch === ',') {
      currentRow.push(currentField.trim())
      currentField = ''
    } else if (ch === '\r' && next === '\n') {
      currentRow.push(currentField.trim())
      rows.push(currentRow)
      currentRow = []
      currentField = ''
      i += 1
    } else if (ch === '\n' || ch === '\r') {
      currentRow.push(currentField.trim())
      rows.push(currentRow)
      currentRow = []
      currentField = ''
    } else {
      currentField += ch
    }
  }

  if (currentField.length > 0 || currentRow.length > 0) {
    currentRow.push(currentField.trim())
    rows.push(currentRow)
  }

  return rows.filter((r) => r.some((cell) => cell.length > 0))
}

function toOptionalInt(raw: string): number | null {
  const trimmed = raw.trim()
  if (!trimmed) return null
  const n = Number(trimmed)
  return Number.isFinite(n) ? Math.round(n) : null
}

function toOptionalNumber(raw: string, fallback: number): number {
  const trimmed = raw.trim()
  if (!trimmed) return fallback
  const n = Number(trimmed)
  return Number.isFinite(n) ? n : fallback
}

function cellToString(value: ExcelJS.CellValue): string {
  if (value === null || value === undefined) return ''
  if (typeof value === 'object' && 'text' in value && typeof value.text === 'string') {
    return value.text.trim()
  }
  if (typeof value === 'object' && 'result' in value) {
    return String(value.result ?? '').trim()
  }
  return String(value).trim()
}

/**
 * 解析并批量导入 Excel (.xlsx) 或 CSV (.csv) 产品库
 * 单行校验失败仅记入 failedRows，不阻断其余合法产品入库
 */
export async function importCatalogBuffer(params: {
  db: AppDatabase
  fileName: string
  buffer: Buffer
}): Promise<CatalogImportReport> {
  const ext = path.extname(params.fileName).toLowerCase()
  let dataRows: string[][] = []

  if (ext === '.csv') {
    const allRows = parseCsvLines(params.buffer.toString('utf8'))
    dataRows = allRows.slice(1)
  } else if (ext === '.xlsx') {
    const workbook = new ExcelJS.Workbook()
    await workbook.xlsx.load(params.buffer)
    const sheet = workbook.worksheets[0]
    if (!sheet) {
      throw new Error('Excel 文件中未找到任何工作表')
    }
    sheet.eachRow((row, rowNumber) => {
      if (rowNumber === 1) return
      const cells: string[] = []
      for (let col = 1; col <= TEMPLATE_HEADERS.length; col += 1) {
        cells.push(cellToString(row.getCell(col).value))
      }
      if (cells.some((c) => c.length > 0)) {
        dataRows.push(cells)
      }
    })
  } else {
    throw new Error('仅支持导入 .xlsx 或 .csv 格式的产品库表格')
  }

  const importedItems: ProductCatalogItem[] = []
  const failedRows: Array<{ row: number; skuCode: string; message: string }> = []

  for (let idx = 0; idx < dataRows.length; idx += 1) {
    const rowNumber = idx + 2
    const cols = dataRows[idx]
    const getCol = (i: number) => (cols[i] ?? '').trim()

    const brandName = getCol(0)
    const category = getCol(1)
    const modelName = getCol(2)
    const symbolCode = getCol(3)
    const skuCode = getCol(4)
    const variantName = getCol(5)
    const unitPriceRaw = getCol(6)

    if (!isValidGbSymbolCode(symbolCode)) {
      failedRows.push({
        row: rowNumber,
        skuCode: skuCode || '-',
        message: `国标符号编码 "${symbolCode}" 无效，请填写如 SW_1G_1W / LT_SPOT / NET_AP_CEIL`
      })
      continue
    }

    const symbolSpec = getGbSymbol(symbolCode)
    const unitPriceCny = Number(unitPriceRaw)
    if (!Number.isFinite(unitPriceCny) || unitPriceCny < 0) {
      failedRows.push({
        row: rowNumber,
        skuCode: skuCode || '-',
        message: '参考单价必须为大于等于 0 的数字'
      })
      continue
    }

    const beamRaw = getCol(13)
    const hasLighting = symbolSpec.hasOptics || beamRaw.length > 0
    const defaultLighting = hasLighting
      ? {
          beamAngleDeg: toOptionalNumber(beamRaw, symbolSpec.defaultLighting?.beamAngleDeg ?? 36),
          tiltAngleDeg: toOptionalNumber(getCol(14), symbolSpec.defaultLighting?.tiltAngleDeg ?? 0),
          aimAzimuthDeg: 0,
          luminousFluxLm: toOptionalNumber(getCol(15), symbolSpec.defaultLighting?.luminousFluxLm ?? 800),
          powerW: toOptionalNumber(getCol(9), symbolSpec.defaultLighting?.powerW ?? 10),
          cctMinK: 2700,
          cctMaxK: 6500,
          previewCctK: Math.round(toOptionalNumber(getCol(16), 3500)),
          workPlaneHeightMm: 0,
          dimmingPercent: 100
        }
      : null

    const ruleName = getCol(17)
    const installRule = ruleName
      ? {
          ruleName,
          manufacturerMinMm: toOptionalInt(getCol(18)),
          designRecommendedMm: toOptionalInt(getCol(19)),
          measurementDatum: getCol(20) || '完成地面'
        }
      : undefined

    const candidate = {
      brandName,
      category,
      modelName,
      symbolCode,
      skuCode,
      variantName,
      unitPriceCny,
      protocol: getCol(7) || 'Zigbee',
      powerMode: getCol(8) || 'L+N',
      ratedPowerW: toOptionalNumber(getCol(9), 0),
      poeWatts: toOptionalNumber(getCol(10), 0),
      portCount: Math.round(toOptionalNumber(getCol(11), 0)),
      defaultInstallHeightMm: Math.round(
        toOptionalNumber(getCol(12), symbolSpec.defaultInstallHeightMm)
      ),
      defaultLighting,
      installRule
    }

    const parsed = upsertCatalogSkuInputSchema.safeParse(candidate)
    if (!parsed.success) {
      failedRows.push({
        row: rowNumber,
        skuCode: skuCode || '-',
        message: parsed.error.issues[0]?.message ?? '数据格式校验失败'
      })
      continue
    }

    try {
      const saved = upsertCatalogSkuRecord(params.db, parsed.data)
      importedItems.push(saved)
    } catch (err) {
      failedRows.push({
        row: rowNumber,
        skuCode: skuCode || '-',
        message: err instanceof Error ? err.message : '数据库写入失败'
      })
    }
  }

  return {
    totalRows: dataRows.length,
    importedCount: importedItems.length,
    failedRows,
    importedItems
  }
}
