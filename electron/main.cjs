const { app, BrowserWindow, Menu, shell, session } = require('electron');
const path = require('path');
const http = require('http');
const fs = require('fs');

const PREFERRED_PORT = 43210;
let localServer = null;
let mainWindow = null;

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.pdf': 'application/pdf',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf'
};

function startDistServer(distDir) {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const reqUrl = (req.url || '/').split('?')[0];
      let safePath = decodeURIComponent(reqUrl);
      if (safePath === '/' || safePath === '') {
        safePath = '/index.html';
      }

      const resolvedPath = path.normalize(path.join(distDir, safePath));
      // Prevent directory traversal outside distDir
      if (!resolvedPath.startsWith(path.normalize(distDir))) {
        res.writeHead(403);
        res.end('Forbidden');
        return;
      }

      fs.stat(resolvedPath, (err, stats) => {
        const fileToServe = !err && stats.isFile()
          ? resolvedPath
          : path.join(distDir, 'index.html');

        const ext = path.extname(fileToServe).toLowerCase();
        const contentType = MIME_TYPES[ext] || 'application/octet-stream';

        fs.readFile(fileToServe, (readErr, data) => {
          if (readErr) {
            res.writeHead(404);
            res.end('Not Found');
            return;
          }
          res.writeHead(200, { 'Content-Type': contentType });
          res.end(data);
        });
      });
    });

    server.on('error', (err) => {
      if (err.code === 'EADDRINUSE') {
        server.listen(0, '127.0.0.1');
      } else {
        reject(err);
      }
    });

    server.once('listening', () => {
      const addr = server.address();
      resolve({ server, port: addr.port });
    });

    server.listen(PREFERRED_PORT, '127.0.0.1');
  });
}

function buildAppMenu() {
  const template = [
    {
      label: 'File',
      submenu: [
        {
          label: 'Reload App',
          accelerator: 'CmdOrCtrl+R',
          click: () => mainWindow && mainWindow.reload()
        },
        {
          label: 'Print Current View',
          accelerator: 'CmdOrCtrl+P',
          click: () => mainWindow && mainWindow.webContents.print()
        },
        { type: 'separator' },
        { role: 'quit' }
      ]
    },
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' },
        { role: 'redo' },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'selectAll' }
      ]
    },
    {
      label: 'View',
      submenu: [
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' },
        { role: 'toggleDevTools' }
      ]
    }
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

async function createMainWindow() {
  // Strip Electron token from UA so Google Sign-In OAuth popups work cleanly
  const cleanUa = session.defaultSession.getUserAgent().replace(/\sElectron\/[^\s]+/g, '');
  session.defaultSession.setUserAgent(cleanUa);

  let startUrl = process.env.ELECTRON_START_URL;
  if (!startUrl) {
    const distDir = path.join(__dirname, '..', 'dist');
    const started = await startDistServer(distDir);
    localServer = started.server;
    startUrl = `http://localhost:${started.port}/`;
  }

  mainWindow = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 1024,
    minHeight: 700,
    title: 'KP Studio Quotation Builder',
    icon: path.join(__dirname, '..', 'build', 'icon.ico'),
    backgroundColor: '#FAFAF9',
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  mainWindow.once('ready-to-show', () => {
    if (mainWindow) {
      mainWindow.maximize();
      mainWindow.show();
    }
  });

  // Allow Firebase Auth / Google OAuth popups in-app; open other external links in default browser
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    const isAuthPopup =
      url.startsWith('https://accounts.google.com') ||
      url.includes('.firebaseapp.com/__/auth/') ||
      url.includes('.supabase.co/auth/') ||
      url.startsWith('http://localhost:') ||
      url === 'about:blank';

    if (isAuthPopup) {
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          width: 520,
          height: 680,
          autoHideMenuBar: true,
          parent: mainWindow,
          webPreferences: {
            contextIsolation: true,
            nodeIntegration: false
          }
        }
      };
    }

    if (url.startsWith('http://') || url.startsWith('https://')) {
      shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  mainWindow.loadURL(startUrl);
}

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(() => {
    buildAppMenu();
    createMainWindow().catch((err) => {
      console.error('Failed to start KP Studio Desktop:', err);
      app.quit();
    });
  });

  app.on('window-all-closed', () => {
    if (localServer) {
      try {
        localServer.close();
      } catch (_) {}
      localServer = null;
    }
    if (process.platform !== 'darwin') {
      app.quit();
    }
  });
}
