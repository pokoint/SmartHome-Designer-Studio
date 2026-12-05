import path from 'node:path'
import { app, BrowserWindow, shell } from 'electron'
import { createDatabase, type DatabaseHandle } from './db/client'
import { ensureDefaultCatalogSeed } from './db/repositories/catalogRepo'
import { registerCatalogDeviceIpc } from './ipc/catalogDeviceIpc'
import { registerDeliveryIpc } from './ipc/deliveryIpc'
import { registerLightingSceneIpc } from './ipc/lightingSceneIpc'
import { registerProjectIpc } from './ipc/projectIpc'
import { registerWiringNetworkIpc } from './ipc/wiringNetworkIpc'
import { registerWorkspaceIpc } from './ipc/workspaceIpc'
import { CatalogDeviceService } from './services/catalogDeviceService'
import { DeliveryService } from './services/deliveryService'
import { LightingSceneService } from './services/lightingSceneService'
import { ProjectService } from './services/projectService'
import { WiringNetworkService } from './services/wiringNetworkService'
import { WorkspaceService } from './services/workspaceService'

/**
 * Electron 主进程入口
 * 严格遵循规则 01：
 * - contextIsolation: true
 * - sandbox: true
 * - nodeIntegration: false
 * - 使用 path.join 与 app.getPath('userData') 兼容 Windows 路径
 */

let dbHandle: DatabaseHandle | null = null
let mainWindow: BrowserWindow | null = null

/** 创建主工作台窗口 */
function createMainWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1120,
    minHeight: 720,
    backgroundColor: '#0F1115',
    title: 'Smart Home Designer Studio V3.1',
    show: false,
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webSecurity: true
    }
  })

  // 等待首帧准备就绪后再显示窗口，避免启动白屏闪烁
  win.once('ready-to-show', () => {
    win.show()
  })

  win.on('closed', () => {
    mainWindow = null
  })

  // 禁止应用内随意跳出外部未知页面，改为调用系统默认浏览器打开安全链接
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://') || url.startsWith('http://')) {
      void shell.openExternal(url)
    }
    return { action: 'deny' }
  })

  // 开发模式加载 electron-vite 开发服务器；生产模式加载打包后的本地 HTML
  if (!app.isPackaged && process.env['ELECTRON_RENDERER_URL']) {
    void win.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    void win.loadFile(path.join(__dirname, '../renderer/index.html'))
  }

  return win
}

/** 初始化本地 SQLite 数据库并注册白名单 IPC */
function initializeBackend(): void {
  const userDataDir = app.getPath('userData')
  const dbPath = path.join(userDataDir, 'data', 'smarthome.db')
  const assetsRootDir = path.join(userDataDir, 'assets')

  dbHandle = createDatabase(dbPath)
  ensureDefaultCatalogSeed(dbHandle.db)

  const projectService = new ProjectService(dbHandle.db, assetsRootDir)
  const workspaceService = new WorkspaceService(dbHandle.db, assetsRootDir)
  const catalogDeviceService = new CatalogDeviceService(dbHandle.db)
  const wiringNetworkService = new WiringNetworkService(dbHandle.db)
  const deliveryService = new DeliveryService(dbHandle.db, userDataDir, assetsRootDir)
  const lightingSceneService = new LightingSceneService(dbHandle.db)

  registerProjectIpc(projectService, () => ({
    appName: 'Smart Home Designer Studio',
    version: app.getVersion(),
    platform: process.platform,
    userDataPath: userDataDir
  }))
  registerWorkspaceIpc(workspaceService)
  registerCatalogDeviceIpc(catalogDeviceService)
  registerWiringNetworkIpc(wiringNetworkService)
  registerDeliveryIpc(dbHandle.db, deliveryService)
  registerLightingSceneIpc(lightingSceneService)
}

app.whenReady().then(() => {
  // Windows 任务栏分组标识
  if (process.platform === 'win32') {
    app.setAppUserModelId('com.smarthome.designer.studio')
  }

  initializeBackend()
  mainWindow = createMainWindow()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      mainWindow = createMainWindow()
    } else if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.focus()
    }
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})

app.on('before-quit', () => {
  if (dbHandle) {
    dbHandle.close()
    dbHandle = null
  }
  mainWindow = null
})
