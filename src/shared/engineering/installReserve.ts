/**
 * 安装预留尺寸三值分离工程校验器（严格遵循规则 06）
 *
 * - manufacturerMinMm：厂家说明书最小硬性要求（未知时为 null，必须显示“待核实”）
 * - designRecommendedMm：设计师推荐装修预留值
 * - projectConfirmedMm：施工现场最终复尺确认值
 * - measurementDatum：测量基准（完成地面 / 完成吊顶 / 原始结构面）
 */

export interface InstallReserveThreeValues {
  manufacturerMinMm: number | null
  designRecommendedMm: number | null
  projectConfirmedMm: number | null
  measurementDatum: string
}

export interface InstallReserveEvaluation {
  /** 核实状态 */
  verifyStatus: 'verified' | 'pending_verify'
  /** 厂家最小要求展示文案（缺失固定返回“待核实”） */
  manufacturerDisplay: string
  /** 设计推荐展示文案 */
  designDisplay: string
  /** 现场确认展示文案 */
  confirmedDisplay: string
  /** 安全校核告警列表（空数组表示完全合规） */
  warnings: string[]
}

export function evaluateInstallReserve(
  input: InstallReserveThreeValues
): InstallReserveEvaluation {
  const warnings: string[] = []
  const mMin = input.manufacturerMinMm
  const dRec = input.designRecommendedMm
  const pConf = input.projectConfirmedMm

  const manufacturerDisplay = mMin === null ? '待核实' : `${mMin} mm`
  const designDisplay = dRec === null ? '未填写' : `${dRec} mm`
  const confirmedDisplay = pConf === null ? '待现场复尺' : `${pConf} mm`

  if (mMin === null) {
    warnings.push('缺少厂家安装手册最小要求依据（待核实），严禁直接用产品外壳尺寸代替预留尺寸')
  } else {
    if (dRec !== null && dRec < mMin) {
      warnings.push(`设计推荐预留 (${dRec} mm) 小于厂家最小要求 (${mMin} mm)`)
    }
    if (pConf !== null && pConf < mMin) {
      warnings.push(`现场最终确认值 (${pConf} mm) 低于厂家最小要求 (${mMin} mm)，存在装不下风险`)
    }
  }

  if (pConf === null) {
    warnings.push('现场最终确认值尚未复尺确认')
  }

  if (!input.measurementDatum.trim()) {
    warnings.push('请注明测量基准（如：完成地面 / 完成吊顶）')
  }

  const isCompliant =
    mMin !== null &&
    pConf !== null &&
    pConf >= mMin &&
    (dRec === null || dRec >= mMin) &&
    input.measurementDatum.trim().length > 0

  return {
    verifyStatus: isCompliant ? 'verified' : 'pending_verify',
    manufacturerDisplay,
    designDisplay,
    confirmedDisplay,
    warnings
  }
}
