import { randomUUID } from 'node:crypto'
import { asc, eq } from 'drizzle-orm'
import type { ListCatalogInput, UpsertCatalogSkuInput } from '../../../shared/ipc/schemas'
import {
  GB_SYMBOL_CATALOG,
  isValidGbSymbolCode,
  listGbSymbols
} from '../../../shared/symbols/gbCatalog'
import type {
  LightingOpticalParams,
  ProductCatalogItem,
  ProductCategory,
  ProductInstallRuleSummary
} from '../../../shared/types/domain'
import type { AppDatabase } from '../client'
import { brands, installationRules, productModels, productSkus } from '../schema'

/**
 * 本地产品库（品牌 / 型号 / SKU / 默认安装预留规则）SQLite 数据仓库
 * 核心原则：修改或删除主产品库记录时，严禁修改任何已布置项目设备的 snapshot_json
 */

interface SeedCatalogEntry {
  brandName: string
  category: ProductCategory
  modelName: string
  symbolCode: keyof typeof GB_SYMBOL_CATALOG
  skuCode: string
  variantName: string
  unitPriceCny: number
  protocol: string
  powerMode: string
  ratedPowerW: number
  poeWatts: number
  portCount: number
  defaultInstallHeightMm: number
  defaultLighting: LightingOpticalParams | null
  installRule: {
    ruleName: string
    manufacturerMinMm: number | null
    designRecommendedMm: number | null
    measurementDatum: string
    basisNote: string
  }
}

const DEFAULT_SEED_ENTRIES: readonly SeedCatalogEntry[] = [
  {
    brandName: 'Aqara 绿米',
    category: 'switch',
    modelName: 'Z1 Pro 单火/零火通用单键开关',
    symbolCode: 'SW_1G_1W',
    skuCode: 'AQ-Z1P-1G-GRY',
    variantName: 'AG 肤感灰（单键）',
    unitPriceCny: 229,
    protocol: 'Zigbee',
    powerMode: 'L+N',
    ratedPowerW: 1.2,
    poeWatts: 0,
    portCount: 0,
    defaultInstallHeightMm: 1300,
    defaultLighting: null,
    installRule: {
      ruleName: '86型底盒开孔深度',
      manufacturerMinMm: 50,
      designRecommendedMm: 60,
      measurementDatum: '完成墙面',
      basisNote: '建议深底盒并预留零线，方便后续升级智能开关'
    }
  },
  {
    brandName: 'Aqara 绿米',
    category: 'switch',
    modelName: 'Z1 Pro 双联单控智能开关',
    symbolCode: 'SW_2G_1W',
    skuCode: 'AQ-Z1P-2G-GRY',
    variantName: 'AG 肤感灰（双键）',
    unitPriceCny: 269,
    protocol: 'Zigbee',
    powerMode: 'L+N',
    ratedPowerW: 1.5,
    poeWatts: 0,
    portCount: 0,
    defaultInstallHeightMm: 1300,
    defaultLighting: null,
    installRule: {
      ruleName: '86型底盒开孔深度',
      manufacturerMinMm: 50,
      designRecommendedMm: 60,
      measurementDatum: '完成墙面',
      basisNote: '需留足零火线压接空间'
    }
  },
  {
    brandName: 'Aqara 绿米',
    category: 'switch',
    modelName: 'Z1 Pro 四联智能场景开关',
    symbolCode: 'SW_4G_1W',
    skuCode: 'AQ-Z1P-4G-GRY',
    variantName: 'AG 肤感灰（四键）',
    unitPriceCny: 369,
    protocol: 'Zigbee',
    powerMode: 'L+N',
    ratedPowerW: 1.8,
    poeWatts: 0,
    portCount: 0,
    defaultInstallHeightMm: 1300,
    defaultLighting: null,
    installRule: {
      ruleName: '86型底盒开孔深度',
      manufacturerMinMm: 50,
      designRecommendedMm: 65,
      measurementDatum: '完成墙面',
      basisNote: '多路强电并线较多，优先使用 65mm 深底盒'
    }
  },
  {
    brandName: 'Aqara 绿米',
    category: 'switch',
    modelName: 'S1E 妙控智能开关屏',
    symbolCode: 'SW_SCREEN',
    skuCode: 'AQ-S1E-BLK',
    variantName: '星耀黑 4寸触控屏',
    unitPriceCny: 499,
    protocol: 'Wi-Fi',
    powerMode: 'L+N',
    ratedPowerW: 3.0,
    poeWatts: 0,
    portCount: 0,
    defaultInstallHeightMm: 1350,
    defaultLighting: null,
    installRule: {
      ruleName: '86型底盒内净深',
      manufacturerMinMm: 55,
      designRecommendedMm: 70,
      measurementDatum: '完成墙面',
      basisNote: '严禁使用单火接线，必须标配零火线'
    }
  },
  {
    brandName: '易来 Yeelight',
    category: 'light',
    modelName: 'Pro M20 深杯防眩射灯 24°',
    symbolCode: 'LT_SPOT',
    skuCode: 'YL-M20-24D-12W',
    variantName: '12W 24° 2700-6500K',
    unitPriceCny: 298,
    protocol: 'BLE Mesh',
    powerMode: '220V_AC',
    ratedPowerW: 12,
    poeWatts: 0,
    portCount: 0,
    defaultInstallHeightMm: 2600,
    defaultLighting: {
      beamAngleDeg: 24,
      tiltAngleDeg: 18,
      aimAzimuthDeg: 0,
      luminousFluxLm: 920,
      powerW: 12,
      cctMinK: 2700,
      cctMaxK: 6500,
      previewCctK: 3000,
      workPlaneHeightMm: 0,
      dimmingPercent: 100
    },
    installRule: {
      ruleName: '吊顶内净空与开孔直径',
      manufacturerMinMm: 95,
      designRecommendedMm: 120,
      measurementDatum: '完成吊顶',
      basisNote: '开孔 Ø75mm，吊顶内净空需留足散热与驱动空间'
    }
  },
  {
    brandName: '易来 Yeelight',
    category: 'light',
    modelName: 'Pro D10 广角均匀筒灯 60°',
    symbolCode: 'LT_DOWNLIGHT',
    skuCode: 'YL-D10-60D-10W',
    variantName: '10W 60° 全光谱双色温',
    unitPriceCny: 219,
    protocol: 'BLE Mesh',
    powerMode: '220V_AC',
    ratedPowerW: 10,
    poeWatts: 0,
    portCount: 0,
    defaultInstallHeightMm: 2600,
    defaultLighting: {
      beamAngleDeg: 60,
      tiltAngleDeg: 0,
      aimAzimuthDeg: 0,
      luminousFluxLm: 820,
      powerW: 10,
      cctMinK: 2700,
      cctMaxK: 6500,
      previewCctK: 3500,
      workPlaneHeightMm: 0,
      dimmingPercent: 100
    },
    installRule: {
      ruleName: '吊顶内净空高度',
      manufacturerMinMm: 85,
      designRecommendedMm: 110,
      measurementDatum: '完成吊顶',
      basisNote: '开孔 Ø75mm，避开龙骨与风管位置'
    }
  },
  {
    brandName: '易来 Yeelight',
    category: 'light',
    modelName: '极窄嵌入式磁吸轨道套件 1.5m',
    symbolCode: 'LT_TRACK',
    skuCode: 'YL-TRK-1500',
    variantName: '预埋无边框 48V 18W',
    unitPriceCny: 680,
    protocol: 'BLE Mesh',
    powerMode: '48V_DC',
    ratedPowerW: 18,
    poeWatts: 0,
    portCount: 0,
    defaultInstallHeightMm: 2600,
    defaultLighting: {
      beamAngleDeg: 36,
      tiltAngleDeg: 15,
      aimAzimuthDeg: 90,
      luminousFluxLm: 1450,
      powerW: 18,
      cctMinK: 2700,
      cctMaxK: 6500,
      previewCctK: 3500,
      workPlaneHeightMm: 0,
      dimmingPercent: 100
    },
    installRule: {
      ruleName: '木工吊顶开槽宽度',
      manufacturerMinMm: 42,
      designRecommendedMm: 50,
      measurementDatum: '完成吊顶',
      basisNote: '需木工阶段预埋轨道槽，并留好 48V 变压器检修口'
    }
  },
  {
    brandName: '易来 Yeelight',
    category: 'light',
    modelName: 'COB 线性洗墙灯带 14W/m',
    symbolCode: 'LT_STRIP',
    skuCode: 'YL-COB-14W',
    variantName: '24V 2700-6000K 调光灯带',
    unitPriceCny: 168,
    protocol: 'Zigbee',
    powerMode: '24V_DC',
    ratedPowerW: 14,
    poeWatts: 0,
    portCount: 0,
    defaultInstallHeightMm: 2650,
    defaultLighting: {
      beamAngleDeg: 120,
      tiltAngleDeg: 0,
      aimAzimuthDeg: 0,
      luminousFluxLm: 1200,
      powerW: 14,
      cctMinK: 2700,
      cctMaxK: 6000,
      previewCctK: 3000,
      workPlaneHeightMm: 0,
      dimmingPercent: 80
    },
    installRule: {
      ruleName: '灯槽挡光板遮挡深度',
      manufacturerMinMm: null,
      designRecommendedMm: 45,
      measurementDatum: '完成吊顶',
      basisNote: '实际灯槽遮挡与散热铝槽需木工交底复尺核实'
    }
  },
  {
    brandName: 'Aqara 绿米',
    category: 'sensor',
    modelName: 'FP2 毫米波人体存在传感器',
    symbolCode: 'SEN_PRESENCE',
    skuCode: 'AQ-FP2-WHT',
    variantName: '吸顶/侧装 5V/220V 供电',
    unitPriceCny: 429,
    protocol: 'Wi-Fi',
    powerMode: '220V_AC',
    ratedPowerW: 2.5,
    poeWatts: 0,
    portCount: 0,
    defaultInstallHeightMm: 2600,
    defaultLighting: null,
    installRule: {
      ruleName: '吊顶电源预留孔径',
      manufacturerMinMm: 40,
      designRecommendedMm: 50,
      measurementDatum: '完成吊顶',
      basisNote: '避开空调出风口与绿植直吹区域'
    }
  },
  {
    brandName: 'TP-LINK',
    category: 'network',
    modelName: 'XAP3007GC-PoE Wi-Fi 6 吸顶 AP',
    symbolCode: 'NET_AP_CEIL',
    skuCode: 'TP-XAP3007-POE',
    variantName: 'AX3000 双频 PoE 吸顶',
    unitPriceCny: 399,
    protocol: 'PoE',
    powerMode: 'PoE',
    ratedPowerW: 13.5,
    poeWatts: 13.5,
    portCount: 1,
    defaultInstallHeightMm: 2600,
    defaultLighting: null,
    installRule: {
      ruleName: '吊顶网线预留及 86 暗盒',
      manufacturerMinMm: 45,
      designRecommendedMm: 60,
      measurementDatum: '完成吊顶',
      basisNote: '建议从弱电箱直拉 Cat6A 非屏蔽网线至吸顶位'
    }
  },
  {
    brandName: 'TP-LINK',
    category: 'network',
    modelName: 'TL-SG1210P 10口千兆 PoE 弱电箱核心',
    symbolCode: 'NET_BOX',
    skuCode: 'TP-SG1210P-KIT',
    variantName: '8口PoE供电 总预算 123W',
    unitPriceCny: 699,
    protocol: 'PoE',
    powerMode: '220V_AC',
    ratedPowerW: 123,
    poeWatts: 0,
    portCount: 8,
    defaultInstallHeightMm: 500,
    defaultLighting: null,
    installRule: {
      ruleName: '嵌入式弱电箱内径深度',
      manufacturerMinMm: 120,
      designRecommendedMm: 150,
      measurementDatum: '完成墙面',
      basisNote: '弱电箱内需预留 220V 五孔电源插座与散热百叶'
    }
  }
]

/** 为国标符号自动生成“通用标准（不限型号）”基础设备安装预留规则 */
function buildGenericInstallRule(
  symbolCode: string,
  category: ProductCategory,
  defaultHeightMm: number
): SeedCatalogEntry['installRule'] {
  if (category === 'light') {
    return {
      ruleName: '灯具开孔与吊顶净空',
      manufacturerMinMm: 55,
      designRecommendedMm: 90,
      measurementDatum: '完成吊顶',
      basisNote: `标准定位高度 H=${defaultHeightMm}mm，具体型号定稿后按灯体高度微调`
    }
  }
  if (category === 'switch') {
    return {
      ruleName: '86型底盒安装深度与零线预留',
      manufacturerMinMm: 50,
      designRecommendedMm: 60,
      measurementDatum: '完成地面',
      basisNote: `完成面高度 ${defaultHeightMm}mm，底盒内建议预留零火线(L+N)以兼容全部智能开关`
    }
  }
  if (category === 'socket') {
    return {
      ruleName: '底盒高度与暗装深度',
      manufacturerMinMm: symbolCode === 'PWR_BOX' ? 120 : 50,
      designRecommendedMm: symbolCode === 'PWR_BOX' ? 140 : 60,
      measurementDatum: '完成地面',
      basisNote: `插座/配电箱标准安装高度 ${defaultHeightMm}mm，厨卫潮湿区请配防溅盒`
    }
  }
  if (category === 'curtain') {
    return {
      ruleName: '窗帘盒宽度与电源预留',
      manufacturerMinMm: 180,
      designRecommendedMm: 220,
      measurementDatum: '完成吊顶',
      basisNote: '单轨留 ≥180mm、双轨或梦幻帘建议 ≥220mm，盒内角落留 220V 三孔插座'
    }
  }
  if (category === 'water_hvac') {
    return {
      ruleName: '水暖管线与预留净空',
      manufacturerMinMm: 150,
      designRecommendedMm: 240,
      measurementDatum: '完成地面',
      basisNote: `施工定位高度 H=${defaultHeightMm}mm，需避开承重梁且强弱电管线间距 ≥300mm`
    }
  }
  return {
    ruleName: '智能传感/网络安装预留',
    manufacturerMinMm: 50,
    designRecommendedMm: 80,
    measurementDatum: '完成墙面',
    basisNote: `默认安装高度 H=${defaultHeightMm}mm，未定产品型号前可直接用通用点位出施工图`
  }
}

/** 构造覆盖全套 56 种常用水电/智能符号的“通用标准（不限型号）”基础设备列表 */
function buildAllGenericCatalogEntries(): SeedCatalogEntry[] {
  return listGbSymbols().map((spec) => {
    const isWeak = spec.defaultLayerCode === 'E-WEAK' || spec.defaultLayerCode === 'E-SMART'
    const isPowerHeavy =
      spec.code === 'SKT_16A' ||
      spec.code === 'HVAC_INDOOR' ||
      spec.code === 'PWR_BOX' ||
      spec.code === 'APP_DRYER' ||
      spec.code === 'WATER_HEATER_ELEC' ||
      spec.code === 'APP_OVEN' ||
      spec.code === 'APP_YUBA'

    const powerMode =
      spec.code === 'NET_AP_CEIL' || spec.code === 'NET_AP_WALL' || spec.code === 'SEC_CAM'
        ? 'PoE'
        : spec.code === 'SEN_DOOR' ||
            spec.code === 'SEN_PIR' ||
            spec.code === 'SEN_WATER' ||
            spec.code === 'SEN_TEMP' ||
            spec.code === 'SEC_LOCK'
          ? 'Battery/DC'
          : spec.defaultLayerCode === 'E-SWITCH'
            ? 'L+N'
            : '220V_AC'

    const protocol = isWeak
      ? spec.category === 'network'
        ? 'Ethernet'
        : 'Zigbee/Wi-Fi'
      : 'AC-Relay'

    const ratedPowerW =
      spec.defaultLighting?.powerW ??
      (spec.code === 'PWR_BOX'
        ? 0
        : isPowerHeavy
          ? 2500
          : spec.category === 'socket'
            ? 1000
            : spec.category === 'curtain'
              ? 45
              : powerMode === 'PoE'
                ? 13
                : 3)

    return {
      brandName: '通用标准（不限型号）',
      category: spec.category,
      modelName: `${spec.name}（通用款）`,
      symbolCode: spec.code,
      skuCode: `GEN-${spec.code}`,
      variantName: `H=${spec.defaultInstallHeightMm}mm · 免选型号直接画图`,
      unitPriceCny: 0,
      protocol,
      powerMode,
      ratedPowerW,
      poeWatts:
        spec.code === 'NET_BOX' || spec.code === 'NET_SWITCH_POE'
          ? 90
          : powerMode === 'PoE'
            ? 13
            : 0,
      portCount:
        spec.code === 'NET_BOX' || spec.code === 'NET_SWITCH_POE' || spec.code === 'NET_ROUTER'
          ? 8
          : 0,
      defaultInstallHeightMm: spec.defaultInstallHeightMm,
      defaultLighting: spec.defaultLighting ?? null,
      installRule: buildGenericInstallRule(spec.code, spec.category, spec.defaultInstallHeightMm)
    }
  })
}

/**
 * 幂等增量补全本地产品库（先生成全部 56 款通用标准基础设备，再补齐品牌示例款）
 * 已有 SKU 会自动跳过，绝不覆盖用户自定义修改或影响已布置设备的 snapshot_json
 */
export function ensureDefaultCatalogSeed(db: AppDatabase): void {
  const existingRows = db.select({ skuCode: productSkus.skuCode }).from(productSkus).all()
  const existingSet = new Set(existingRows.map((r) => r.skuCode))

  const fullSeeds: SeedCatalogEntry[] = [
    ...DEFAULT_SEED_ENTRIES,
    ...buildAllGenericCatalogEntries()
  ]

  for (const entry of fullSeeds) {
    if (!existingSet.has(entry.skuCode)) {
      upsertCatalogSkuRecord(db, entry)
      existingSet.add(entry.skuCode)
    }
  }
}

/** 按条件查询本地产品库完整列表 */
export function listCatalogItems(
  db: AppDatabase,
  filter?: ListCatalogInput
): ProductCatalogItem[] {
  const skuRows = db
    .select({
      skuId: productSkus.id,
      skuCode: productSkus.skuCode,
      variantName: productSkus.variantName,
      unitPriceCny: productSkus.unitPriceCny,
      dimensionsMmJson: productSkus.dimensionsMmJson,
      modelId: productModels.id,
      modelName: productModels.modelName,
      category: productModels.category,
      symbolCode: productModels.symbolCode,
      protocol: productModels.protocol,
      powerMode: productModels.powerMode,
      ratedPowerW: productModels.ratedPowerW,
      poeWatts: productModels.poeWatts,
      portCount: productModels.portCount,
      defaultInstallHeightMm: productModels.defaultInstallHeightMm,
      defaultLightingJson: productModels.defaultLightingJson,
      brandId: brands.id,
      brandName: brands.name
    })
    .from(productSkus)
    .innerJoin(productModels, eq(productSkus.modelId, productModels.id))
    .innerJoin(brands, eq(productModels.brandId, brands.id))
    .orderBy(asc(productModels.category), asc(brands.name), asc(productModels.modelName))
    .all()

  const allRules = db.select().from(installationRules).all()
  const rulesByModel = new Map<string, ProductInstallRuleSummary[]>()
  for (const r of allRules) {
    const list = rulesByModel.get(r.modelId) ?? []
    list.push({
      id: r.id,
      modelId: r.modelId,
      ruleName: r.ruleName,
      manufacturerMinMm: r.manufacturerMinMm,
      designRecommendedMm: r.designRecommendedMm,
      measurementDatum: r.measurementDatum,
      basisNote: r.basisNote
    })
    rulesByModel.set(r.modelId, list)
  }

  const keyword = filter?.keyword?.trim().toLowerCase() ?? ''
  const categoryFilter = filter?.category ?? 'all'

  return skuRows
    .map((row) => ({
      skuId: row.skuId,
      skuCode: row.skuCode,
      variantName: row.variantName,
      unitPriceCny: row.unitPriceCny,
      dimensionsMm: JSON.parse(row.dimensionsMmJson || '{}') as {
        w?: number
        h?: number
        d?: number
      },
      modelId: row.modelId,
      modelName: row.modelName,
      brandId: row.brandId,
      brandName: row.brandName,
      category: row.category as ProductCategory,
      symbolCode: row.symbolCode,
      protocol: row.protocol,
      powerMode: row.powerMode,
      ratedPowerW: row.ratedPowerW,
      poeWatts: row.poeWatts,
      portCount: row.portCount,
      defaultInstallHeightMm: row.defaultInstallHeightMm,
      defaultLighting: row.defaultLightingJson
        ? (JSON.parse(row.defaultLightingJson) as LightingOpticalParams)
        : null,
      installRules: rulesByModel.get(row.modelId) ?? []
    }))
    .filter((item) => {
      if (categoryFilter !== 'all' && item.category !== categoryFilter) {
        return false
      }
      if (keyword) {
        const haystack =
          `${item.brandName} ${item.modelName} ${item.variantName} ${item.skuCode} ${item.symbolCode}`.toLowerCase()
        return haystack.includes(keyword)
      }
      return true
    })
}

/** 按 SKU ID 查询单个产品详情 */
export function getCatalogItemBySkuId(
  db: AppDatabase,
  skuId: string
): ProductCatalogItem | null {
  const all = listCatalogItems(db)
  return all.find((item) => item.skuId === skuId) ?? null
}

/**
 * 新增或更新主产品库 SKU（自动匹配或创建品牌与型号）
 * 严格隔离：仅操作 brands/product_models/product_skus/installation_rules，绝不修改任何 device_instances.snapshot_json
 */
export function upsertCatalogSkuRecord(
  db: AppDatabase,
  input: UpsertCatalogSkuInput
): ProductCatalogItem {
  if (!isValidGbSymbolCode(input.symbolCode)) {
    throw new Error(`无效的国标符号编码：${input.symbolCode}`)
  }

  const now = new Date().toISOString()

  const targetSkuId = db.transaction((tx) => {
    // 1. 匹配或创建品牌
    const brandName = input.brandName.trim()
    let brandRow = tx.select().from(brands).where(eq(brands.name, brandName)).get()
    if (!brandRow) {
      const brandId = randomUUID()
      tx.insert(brands).values({ id: brandId, name: brandName, createdAt: now }).run()
      brandRow = { id: brandId, name: brandName, website: null, createdAt: now }
    }

    // 2. 若已传入 skuId 或 skuCode 已存在，按更新路径处理
    const existingById = input.skuId
      ? tx.select().from(productSkus).where(eq(productSkus.id, input.skuId)).get()
      : undefined
    const existingByCode = tx
      .select()
      .from(productSkus)
      .where(eq(productSkus.skuCode, input.skuCode.trim()))
      .get()
    const existingSku = existingById ?? existingByCode

    let modelId: string
    if (existingSku) {
      modelId = existingSku.modelId
      tx.update(productModels)
        .set({
          brandId: brandRow.id,
          category: input.category,
          modelName: input.modelName.trim(),
          symbolCode: input.symbolCode,
          protocol: input.protocol,
          powerMode: input.powerMode,
          ratedPowerW: input.ratedPowerW,
          poeWatts: input.poeWatts,
          portCount: input.portCount,
          defaultInstallHeightMm: input.defaultInstallHeightMm,
          defaultLightingJson: input.defaultLighting
            ? JSON.stringify(input.defaultLighting)
            : null,
          updatedAt: now
        })
        .where(eq(productModels.id, modelId))
        .run()

      tx.update(productSkus)
        .set({
          skuCode: input.skuCode.trim(),
          variantName: input.variantName.trim(),
          unitPriceCny: input.unitPriceCny,
          updatedAt: now
        })
        .where(eq(productSkus.id, existingSku.id))
        .run()
    } else {
      modelId = randomUUID()
      tx.insert(productModels)
        .values({
          id: modelId,
          brandId: brandRow.id,
          category: input.category,
          modelName: input.modelName.trim(),
          symbolCode: input.symbolCode,
          protocol: input.protocol,
          powerMode: input.powerMode,
          ratedPowerW: input.ratedPowerW,
          poeWatts: input.poeWatts,
          portCount: input.portCount,
          defaultInstallHeightMm: input.defaultInstallHeightMm,
          defaultLightingJson: input.defaultLighting
            ? JSON.stringify(input.defaultLighting)
            : null,
          createdAt: now,
          updatedAt: now
        })
        .run()

      const newSkuId = randomUUID()
      tx.insert(productSkus)
        .values({
          id: newSkuId,
          modelId,
          skuCode: input.skuCode.trim(),
          variantName: input.variantName.trim(),
          unitPriceCny: input.unitPriceCny,
          dimensionsMmJson: '{}',
          createdAt: now,
          updatedAt: now
        })
        .run()

      if (input.installRule) {
        tx.insert(installationRules)
          .values({
            id: randomUUID(),
            modelId,
            ruleName: input.installRule.ruleName,
            manufacturerMinMm: input.installRule.manufacturerMinMm,
            designRecommendedMm: input.installRule.designRecommendedMm,
            measurementDatum: input.installRule.measurementDatum,
            basisNote: input.installRule.basisNote ?? null,
            createdAt: now
          })
          .run()
      }

      return newSkuId
    }

    if (input.installRule) {
      tx.delete(installationRules).where(eq(installationRules.modelId, modelId)).run()
      tx.insert(installationRules)
        .values({
          id: randomUUID(),
          modelId,
          ruleName: input.installRule.ruleName,
          manufacturerMinMm: input.installRule.manufacturerMinMm,
          designRecommendedMm: input.installRule.designRecommendedMm,
          measurementDatum: input.installRule.measurementDatum,
          basisNote: input.installRule.basisNote ?? null,
          createdAt: now
        })
        .run()
    }

    return existingSku.id
  })

  const item = getCatalogItemBySkuId(db, targetSkuId)
  if (!item) {
    throw new Error('保存产品 SKU 后读取失败')
  }
  return item
}
