import { describe, expect, it } from 'vitest'
import {
  GB_SYMBOL_CATALOG,
  generateNextDeviceCode,
  isValidGbSymbolCode,
  listGbSymbols
} from '../../src/shared/symbols/gbCatalog'

/**
 * 国标电气符号库单元测试（tests/unit/gbCatalog.test.ts）
 */
describe('国标建筑电气符号库与自动编号', () => {
  it('包含完整 72 种核心国标与家装水电智能图例且均拥有有效矢量原语', () => {
    const symbols = listGbSymbols()
    expect(symbols.length).toBe(72)

    const requiredCodes = [
      'SW_1G_1W',
      'SW_2G_1W',
      'SW_3G_1W',
      'SW_4G_1W',
      'SW_1G_2W',
      'SW_2G_2W',
      'SW_MID',
      'SW_SCENE',
      'SW_SCREEN',
      'LT_DOWNLIGHT',
      'LT_SPOT',
      'LT_TRACK',
      'LT_STRIP',
      'LT_DRIVER',
      'SEN_PRESENCE',
      'NET_AP_CEIL',
      'NET_BOX',
      'SKT_5PIN',
      'SKT_16A',
      'PWR_BOX',
      'LEB_BOX',
      'CUR_TRACK',
      'SEC_LOCK',
      'SEC_INTERCOM',
      'GW_HUB',
      'HVAC_INDOOR',
      'HVAC_MANIFOLD',
      'WATER_COLD_HOT',
      'WATER_COLD_ONLY',
      'GAS_VALVE',
      'WATER_HEATER_GAS',
      'WATER_HEATER_ELEC',
      'APP_YUBA',
      'APP_CLOTHES_RACK',
      'APP_RANGE_HOOD',
      'APP_FRIDGE',
      'APP_OVEN',
      'APP_PURIFIER',
      'WATER_VALVE_MAIN',
      'APP_TV_WALL'
    ]

    for (const code of requiredCodes) {
      expect(isValidGbSymbolCode(code)).toBe(true)
      expect(GB_SYMBOL_CATALOG[code as keyof typeof GB_SYMBOL_CATALOG].primitives.length).toBeGreaterThan(0)
    }
  })

  it('按设备品类自动生成不重复连续工程编号 (SW-001 / LT-001 / AP-001)', () => {
    expect(generateNextDeviceCode([], 'SW_1G_1W')).toBe('SW-001')
    expect(generateNextDeviceCode(['SW-001', 'SW-002', 'LT-001'], 'SW_4G_1W')).toBe('SW-003')
    expect(generateNextDeviceCode(['SW-001', 'LT-009'], 'LT_SPOT')).toBe('LT-010')
    expect(generateNextDeviceCode(['AP-001'], 'NET_AP_CEIL')).toBe('AP-002')
  })
})
