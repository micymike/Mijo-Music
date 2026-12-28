const { app, BrowserWindow, shell } = require("electron");

// ALHAN_APP_URL is kept as a legacy fallback; MIJO_APP_URL is canonical.
const appUrl =
  process.env.MIJO_APP_URL ||
  process.env.ALHAN_APP_URL ||
  "https://mijo.semestra.co.ke";
const appOrigin = new URL(appUrl).origin;

function createWindow() {
  const window = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1024,
    minHeight: 680,
    backgroundColor: "#0b0d10",
    title: "MiJo Music",
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  window.loadURL(appUrl);

  // The shell only ever navigates inside the MiJo origin; anything else
  // (docs, release pages) opens in the user's browser.
  window.webContents.on("will-navigate", (event, url) => {
    if (new URL(url).origin !== appOrigin) {
      event.preventDefault();
      shell.openExternal(url);
    }
  });
  window.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: "deny" };
  });
}

app.whenReady().then(() => {
  createWindow();
  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
