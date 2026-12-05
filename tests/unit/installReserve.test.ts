import { describe, expect, it } from 'vitest'
import { evaluateInstallReserve } from '../../src/shared/engineering/installReserve'

/**
 * 安装预留三值分离与安全校核单元测试（tests/unit/installReserve.test.ts）
 */
describe('安装预留三值分离校验器', () => {
  it('缺少厂家最小要求时必须显示“待核实”，且状态为 pending_verify', () => {
    const res = evaluateInstallReserve({
      manufacturerMinMm: null,
      designRecommendedMm: 50,
      projectConfirmedMm: 55,
      measurementDatum: '完成吊顶'
    })

    expect(res.manufacturerDisplay).toBe('待核实')
    expect(res.verifyStatus).toBe('pending_verify')
    expect(res.warnings.some((w) => w.includes('待核实'))).toBe(true)
  })

  it('现场确认值低于厂家最小要求时必须给出安全风险告警', () => {
    const res = evaluateInstallReserve({
      manufacturerMinMm: 95,
      designRecommendedMm: 120,
      projectConfirmedMm: 80,
      measurementDatum: '完成吊顶'
    })

    expect(res.verifyStatus).toBe('pending_verify')
    expect(res.warnings.some((w) => w.includes('低于厂家最小要求'))).toBe(true)
  })

  it('三值齐全且满足厂家最小要求及标注测量基准时，状态为 verified 且无告警', () => {
    const res = evaluateInstallReserve({
      manufacturerMinMm: 95,
      designRecommendedMm: 120,
      projectConfirmedMm: 125,
      measurementDatum: '完成吊顶'
    })

    expect(res.verifyStatus).toBe('verified')
    expect(res.warnings).toHaveLength(0)
  })
})
