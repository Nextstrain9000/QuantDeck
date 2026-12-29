const {
  app,
  BrowserWindow,
  shell,
  dialog,
  Menu,
  session,
  safeStorage,
  Notification,
} = require('electron')
const { randomUUID } = require('node:crypto')
const { join } = require('node:path')
const { once } = require('node:events')
const { mkdirSync } = require('node:fs')
const { pathToFileURL } = require('node:url')
const origin = 'http://127.0.0.1:43179'
let server, win
function create(fragment = '') {
  win = new BrowserWindow({
    width: 1440,
    height: 960,
    minWidth: 870,
    minHeight: 610,
    backgroundColor: '#f6f8fc',
    show: false,
    title: 'QuantDeck · 投资研究',
    autoHideMenuBar: true,
    icon: join(app.getAppPath(), 'dist', 'icon-512.png'),
    webPreferences: {
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true,
      webviewTag: false,
    },
  })
  win.webContents.setWindowOpenHandler(({ url }) => {
    try {
      if (['https:', 'http:'].includes(new URL(url).protocol)) shell.openExternal(url).catch(() => {})
    } catch {}
    return { action: 'deny' }
  })
  win.webContents.on('will-navigate', (event, url) => {
    if (new URL(url).origin !== origin) event.preventDefault()
  })
  win.once('ready-to-show', () => win.show())
  win.on('closed', () => {
    win = null
  })
  win.loadURL(origin + fragment)
}
async function start() {
  await app.whenReady()
  const dir = app.getPath('userData')
  mkdirSync(dir, { recursive: true })
  process.chdir(dir)
  process.env.DATA_DIR = join(dir, 'data')
  process.env.HOST = '127.0.0.1'
  process.env.PORT = '43179'
  // Only the app's own top-level web contents can use its saved connection.
  // Electron serves the packaged UI itself. Retire the old PWA shell
  // without touching user settings, cookies, or the research database.
  await session.defaultSession.clearStorageData({ origin, storages: ['serviceworkers', 'cachestorage'] })
  const desktopToken = randomUUID()
  const vault = await import(pathToFileURL(join(app.getAppPath(), 'server', 'device.mjs')).href)
  await vault.installDevice(safeStorage, dir, desktopToken)
  session.defaultSession.webRequest.onBeforeSendHeaders(
    { urls: ['http://127.0.0.1/*'] },
    (details, callback) => {
      const headers = details.requestHeaders
      if (
        win &&
        !win.isDestroyed() &&
        details.webContentsId === win.webContents.id &&
        details.url.startsWith(origin + '/api/') &&
        win.webContents.getURL().startsWith(origin + '/')
      )
        headers['X-QuantDeck-Desktop'] = desktopToken
      callback({ requestHeaders: headers })
    },
  )
  if (process.platform === 'win32') app.setAppUserModelId('app.quantdeck.research')
  const alerts = await import(pathToFileURL(join(app.getAppPath(), 'server', 'native-alerts.mjs')).href)
  alerts.attachNativeAlerts(Notification, () => {
    if (!win || win.isDestroyed()) {
      create('/#alerts')
      return
    }
    if (win.isMinimized()) win.restore()
    win.show()
    win.focus()
    if (win.webContents.getURL().startsWith(origin + '/'))
      win.webContents.loadURL(origin + '/#alerts').catch(() => {})
  })
  const { server: local } = await import(
    pathToFileURL(join(app.getAppPath(), 'server', 'main.mjs')).href
  )
  server = local
  if (!server.listening) await once(server, 'listening')
  session.defaultSession.setPermissionRequestHandler((wc, permission, callback) =>
    callback(permission === 'notifications' && wc?.getURL().startsWith(origin + '/')),
  )
  const isMac = process.platform === 'darwin'
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      ...(isMac ? [{ role: 'appMenu' }] : []),
      {
        label: '文件',
        submenu: [
          { label: '打开研究数据目录', click: () => shell.openPath(dir) },
          { type: 'separator' },
          { role: isMac ? 'close' : 'quit' },
        ],
      },
      {
        label: '编辑',
        submenu: [
          { role: 'undo' },
          { role: 'redo' },
          { type: 'separator' },
          { role: 'cut' },
          { role: 'copy' },
          { role: 'paste' },
          { role: 'selectAll' },
        ],
      },
      {
        label: '显示',
        submenu: [
          { role: 'reload' },
          { role: 'resetZoom' },
          { role: 'zoomIn' },
          { role: 'zoomOut' },
          { role: 'togglefullscreen' },
        ],
      },
      { label: '窗口', submenu: [{ role: 'minimize' }, { role: 'zoom' }] },
    ]),
  )
  create()
  app.on('activate', () => {
    if (!win) create()
  })
}
if (!app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance', () => {
    if (!win && server?.listening) create()
    if (win?.isMinimized()) win.restore()
    win?.focus()
  })
  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit()
  })
  app.on('will-quit', () => server?.close())
  start().catch((e) => {
    dialog.showErrorBox('QuantDeck 启动失败', e.message)
    app.quit()
  })
}
