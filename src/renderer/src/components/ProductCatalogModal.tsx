import React, { useState } from 'react'
import { Download, FileSpreadsheet, Plus, Search, X } from 'lucide-react'
import { listGbSymbols } from '@shared/symbols/gbCatalog'
import type { ProductCategory } from '@shared/types/domain'
import { useModalEscape } from '@renderer/components/ui/UiPrimitives'
import { useWorkbenchStore } from '@renderer/store/useWorkbenchStore'

/**
 * 本地产品库管理、Excel/CSV 批量导入与新增 SKU 弹窗
 */
export const ProductCatalogModal: React.FC = () => {
  const {
    productModalOpen,
    setProductModalOpen,
    catalogItems,
    lastCatalogImportReport,
    isLoading,
    errorMessage,
    upsertCatalogSku,
    importCatalogFile,
    exportCatalogTemplate
  } = useWorkbenchStore()

  useModalEscape(productModalOpen, () => setProductModalOpen(false))

  const [tab, setTab] = useState<'browse' | 'add' | 'import'>('browse')
  const [keyword, setKeyword] = useState('')

  // 新增 SKU 表单状态
  const [brandName, setBrandName] = useState('')
  const [category, setCategory] = useState<ProductCategory>('light')
  const [modelName, setModelName] = useState('')
  const [symbolCode, setSymbolCode] = useState('LT_SPOT')
  const [skuCode, setSkuCode] = useState('')
  const [variantName, setVariantName] = useState('')
  const [unitPriceCny, setUnitPriceCny] = useState('299')
  const [protocol, setProtocol] = useState('Zigbee')
  const [powerMode, setPowerMode] = useState('220V_AC')
  const [ratedPowerW, setRatedPowerW] = useState('12')
  const [poeWatts, setPoeWatts] = useState('0')
  const [portCount, setPortCount] = useState('0')
  const [installHeightMm, setInstallHeightMm] = useState('2600')

  if (!productModalOpen) return null

  const filtered = catalogItems.filter((item) => {
    if (!keyword.trim()) return true
    const q = keyword.trim().toLowerCase()
    return (
      item.brandName.toLowerCase().includes(q) ||
      item.modelName.toLowerCase().includes(q) ||
      item.skuCode.toLowerCase().includes(q) ||
      item.variantName.toLowerCase().includes(q)
    )
  })

  const handlePickAndImport = async () => {
    if (!window.api) return
    const res = await window.api.catalog.pickImportFile()
    if (!res.ok || !res.data) return
    await importCatalogFile({
      filePath: res.data.filePath,
      fileName: res.data.fileName
    })
  }

  const handleCreateSku = async (event: React.FormEvent) => {
    event.preventDefault()
    const ok = await upsertCatalogSku({
      brandName,
      category,
      modelName,
      symbolCode,
      skuCode,
      variantName,
      unitPriceCny: Number(unitPriceCny) || 0,
      protocol: protocol.trim() || 'Zigbee',
      powerMode,
      ratedPowerW: Math.max(0, Number(ratedPowerW) || 0),
      poeWatts: Math.max(0, Number(poeWatts) || 0),
      portCount: Math.max(0, Number.parseInt(portCount, 10) || 0),
      defaultInstallHeightMm: Number(installHeightMm) || 1300
    })
    if (ok) {
      setBrandName('')
      setModelName('')
      setSkuCode('')
      setVariantName('')
      setTab('browse')
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-md"
      onClick={(e) => {
        if (e.target === e.currentTarget) setProductModalOpen(false)
      }}
    >
      <div className="glass-modal animate-modal-in flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-cad-border/80 shadow-2xl">
        {/* 头部导航 */}
        <div className="flex items-center justify-between border-b border-cad-border/70 bg-cad-panelAlt/40 px-4 py-3">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setTab('browse')}
              className={`rounded px-2.5 py-1 text-xs font-medium ${
                tab === 'browse' ? 'bg-cad-accent text-slate-950' : 'text-cad-muted hover:text-cad-text'
              }`}
            >
              产品库列表 ({catalogItems.length})
            </button>
            <button
              type="button"
              onClick={() => setTab('add')}
              className={`flex items-center gap-1 rounded px-2.5 py-1 text-xs font-medium ${
                tab === 'add' ? 'bg-cad-accent text-slate-950' : 'text-cad-muted hover:text-cad-text'
              }`}
            >
              <Plus className="h-3.5 w-3.5" />
              <span>新增产品 SKU</span>
            </button>
            <button
              type="button"
              onClick={() => setTab('import')}
              className={`flex items-center gap-1 rounded px-2.5 py-1 text-xs font-medium ${
                tab === 'import' ? 'bg-cad-accent text-slate-950' : 'text-cad-muted hover:text-cad-text'
              }`}
            >
              <FileSpreadsheet className="h-3.5 w-3.5" />
              <span>Excel / CSV 导入</span>
            </button>
          </div>
          <button
            type="button"
            onClick={() => setProductModalOpen(false)}
            className="rounded p-1 text-cad-muted hover:bg-cad-panelAlt hover:text-cad-text"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {errorMessage && (
          <div className="mx-4 mt-3 rounded border border-cad-danger/50 bg-cad-danger/10 px-3 py-2 text-xs text-cad-danger">
            {errorMessage}
          </div>
        )}

        <div className="flex-1 overflow-y-auto p-4 text-xs">
          {tab === 'browse' && (
            <div className="space-y-3">
              <div className="flex items-center gap-2 rounded border border-cad-border bg-cad-bg px-2.5 py-1.5">
                <Search className="h-3.5 w-3.5 text-cad-muted" />
                <input
                  type="text"
                  value={keyword}
                  onChange={(e) => setKeyword(e.target.value)}
                  placeholder="搜索品牌、型号或 SKU 编码..."
                  className="w-full bg-transparent text-xs text-cad-text focus:outline-none"
                />
              </div>

              <div className="space-y-2">
                {filtered.map((item) => (
                  <div
                    key={item.skuId}
                    className="flex items-center justify-between rounded border border-cad-border bg-cad-bg/70 px-3 py-2"
                  >
                    <div className="min-w-0 pr-3">
                      <div className="flex items-center gap-2">
                        <span className="rounded bg-cad-accent/15 px-1.5 py-0.5 font-mono text-[10px] text-cad-accent">
                          {item.symbolCode}
                        </span>
                        <span className="truncate font-semibold text-cad-text">
                          {item.brandName} · {item.modelName}
                        </span>
                      </div>
                      <div className="mt-1 font-mono text-[11px] text-cad-muted">
                        SKU: {item.skuCode} · {item.variantName} · {item.powerMode} · 默认高度 {item.defaultInstallHeightMm}mm
                      </div>
                    </div>
                    <div className="shrink-0 text-right font-mono">
                      <div className="text-xs font-semibold text-cad-warning">
                        ¥{item.unitPriceCny}
                      </div>
                      <div className="text-[10px] text-cad-muted">{item.protocol}</div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {tab === 'add' && (
            <form onSubmit={handleCreateSku} className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-cad-muted">品牌名称 *</label>
                  <input
                    type="text"
                    required
                    value={brandName}
                    onChange={(e) => setBrandName(e.target.value)}
                    placeholder="如：Aqara 绿米"
                    className="w-full rounded border border-cad-border bg-cad-bg px-2.5 py-1.5 text-cad-text"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-cad-muted">产品品类 *</label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value as ProductCategory)}
                    className="w-full rounded border border-cad-border bg-cad-bg px-2.5 py-1.5 text-cad-text"
                  >
                    <option value="light">照明灯具 (light)</option>
                    <option value="switch">开关温控 (switch)</option>
                    <option value="socket">插座配电 (socket)</option>
                    <option value="curtain">电动窗帘 (curtain)</option>
                    <option value="sensor">传感安防 (sensor)</option>
                    <option value="network">弱电网络 (network)</option>
                    <option value="gateway">网关影音 (gateway)</option>
                    <option value="water_hvac">水电暖通 (water_hvac)</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-cad-muted">型号名称 *</label>
                  <input
                    type="text"
                    required
                    value={modelName}
                    onChange={(e) => setModelName(e.target.value)}
                    placeholder="如：M30 防眩射灯"
                    className="w-full rounded border border-cad-border bg-cad-bg px-2.5 py-1.5 text-cad-text"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-cad-muted">绑定国标电气符号 *</label>
                  <select
                    value={symbolCode}
                    onChange={(e) => setSymbolCode(e.target.value)}
                    className="w-full rounded border border-cad-border bg-cad-bg px-2.5 py-1.5 text-cad-text"
                  >
                    {listGbSymbols().map((sym) => (
                      <option key={sym.code} value={sym.code}>
                        {sym.code} - {sym.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-cad-muted">SKU 编码 *</label>
                  <input
                    type="text"
                    required
                    value={skuCode}
                    onChange={(e) => setSkuCode(e.target.value)}
                    placeholder="唯一编码，如 YL-M30-24D"
                    className="w-full rounded border border-cad-border bg-cad-bg px-2.5 py-1.5 font-mono text-cad-text"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-cad-muted">规格描述 *</label>
                  <input
                    type="text"
                    required
                    value={variantName}
                    onChange={(e) => setVariantName(e.target.value)}
                    placeholder="如：12W 24° 白色"
                    className="w-full rounded border border-cad-border bg-cad-bg px-2.5 py-1.5 text-cad-text"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-cad-muted">参考单价（元）</label>
                  <input
                    type="number"
                    min={0}
                    value={unitPriceCny}
                    onChange={(e) => setUnitPriceCny(e.target.value)}
                    className="w-full rounded border border-cad-border bg-cad-bg px-2.5 py-1.5 font-mono text-cad-text"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-cad-muted">供电与默认高度 (mm)</label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={powerMode}
                      onChange={(e) => setPowerMode(e.target.value)}
                      className="w-1/2 rounded border border-cad-border bg-cad-bg px-2 py-1.5 font-mono text-cad-text"
                    />
                    <input
                      type="number"
                      min={0}
                      value={installHeightMm}
                      onChange={(e) => setInstallHeightMm(e.target.value)}
                      className="w-1/2 rounded border border-cad-border bg-cad-bg px-2 py-1.5 font-mono text-cad-text"
                    />
                  </div>
                </div>
                <div>
                  <label className="mb-1 block text-cad-muted">通讯协议 & 额定功率 (W)</label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={protocol}
                      onChange={(e) => setProtocol(e.target.value)}
                      placeholder="Zigbee / Matter / PoE"
                      className="w-1/2 rounded border border-cad-border bg-cad-bg px-2 py-1.5 text-cad-text"
                    />
                    <input
                      type="number"
                      min={0}
                      step="0.5"
                      value={ratedPowerW}
                      onChange={(e) => setRatedPowerW(e.target.value)}
                      placeholder="功率 W"
                      className="w-1/2 rounded border border-cad-border bg-cad-bg px-2 py-1.5 font-mono text-cad-text"
                    />
                  </div>
                </div>
                <div>
                  <label className="mb-1 block text-cad-muted">PoE 预算/功耗 (W) & 网口数</label>
                  <div className="flex gap-2">
                    <input
                      type="number"
                      min={0}
                      step="0.5"
                      value={poeWatts}
                      onChange={(e) => setPoeWatts(e.target.value)}
                      placeholder="PoE W"
                      className="w-1/2 rounded border border-cad-border bg-cad-bg px-2 py-1.5 font-mono text-cad-text"
                    />
                    <input
                      type="number"
                      min={0}
                      value={portCount}
                      onChange={(e) => setPortCount(e.target.value)}
                      placeholder="口数"
                      className="w-1/2 rounded border border-cad-border bg-cad-bg px-2 py-1.5 font-mono text-cad-text"
                    />
                  </div>
                </div>
              </div>
              <div className="flex justify-end pt-2">
                <button
                  type="submit"
                  disabled={isLoading}
                  className="rounded bg-cad-accent px-4 py-1.5 font-semibold text-slate-950 hover:brightness-110"
                >
                  保存到本地产品库
                </button>
              </div>
            </form>
          )}

          {tab === 'import' && (
            <div className="space-y-4">
              <div className="rounded border border-cad-border bg-cad-panelAlt p-3">
                <div className="mb-1 font-semibold text-cad-text">
                  第 1 步：下载标准 Excel 导入模板（含字段说明与示例）
                </div>
                <p className="mb-2.5 text-[11px] text-cad-muted">
                  模板包含品牌、品类、国标符号编码、单价、光束角与安装预留三值列，严格遵循规则 06 隔离要求。
                </p>
                <button
                  type="button"
                  onClick={() => void exportCatalogTemplate()}
                  className="inline-flex items-center gap-1.5 rounded border border-cad-border bg-cad-bg px-3 py-1.5 text-cad-text hover:border-cad-accent"
                >
                  <Download className="h-3.5 w-3.5 text-cad-accent" />
                  <span>导出 .xlsx 导入模板</span>
                </button>
              </div>

              <div className="rounded border border-dashed border-cad-border bg-cad-bg/60 p-4 text-center">
                <button
                  type="button"
                  disabled={isLoading}
                  onClick={() => void handlePickAndImport()}
                  className="inline-flex items-center gap-2 rounded bg-cad-accent px-4 py-2 font-semibold text-slate-950 hover:brightness-110 disabled:opacity-50"
                >
                  <FileSpreadsheet className="h-4 w-4" />
                  <span>{isLoading ? '校验导入中...' : '选择 .xlsx 或 .csv 文件批量导入'}</span>
                </button>
              </div>

              {lastCatalogImportReport && (
                <div className="rounded border border-cad-border bg-cad-panelAlt p-3">
                  <div className="font-semibold text-cad-text">
                    本次导入结果：共 {lastCatalogImportReport.totalRows} 行 · 成功{' '}
                    <span className="text-cad-success">{lastCatalogImportReport.importedCount}</span> 条 · 失败{' '}
                    <span className="text-cad-danger">{lastCatalogImportReport.failedRows.length}</span> 条
                  </div>
                  {lastCatalogImportReport.failedRows.length > 0 && (
                    <ul className="mt-2 max-h-32 space-y-1 overflow-y-auto text-[11px] text-cad-danger">
                      {lastCatalogImportReport.failedRows.map((err, i) => (
                        <li key={i}>
                          第 {err.row} 行 ({err.skuCode})：{err.message}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
