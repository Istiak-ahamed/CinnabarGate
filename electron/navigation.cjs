/**
 * Keeps the app window on the gateway's own pages. The window has a preload bridge
 * (updates, uninstaller, window controls) that other websites must never receive.
 */
function parseUrl(url) {
  try {
    return new URL(url);
  } catch {
    return null;
  }
}

function isGatewayPage(url, gatewayUrl) {
  return parseUrl(url)?.origin === new URL(gatewayUrl).origin;
}

/** Only web links go to the browser. Other schemes could start programs on the user's machine. */
function isWebLink(url) {
  const protocol = parseUrl(url)?.protocol;
  return protocol === "https:" || protocol === "http:";
}

function guardNavigation(webContents, gatewayUrl, openExternal) {
  const openInBrowser = (url) => {
    if (isWebLink(url)) void openExternal(url);
  };
  webContents.setWindowOpenHandler(({ url }) => {
    openInBrowser(url);
    return { action: "deny" };
  });
  const keepOnGateway = (event, url) => {
    if (isGatewayPage(url, gatewayUrl)) return;
    event.preventDefault();
    openInBrowser(url);
  };
  // Fired for page-initiated navigation only, so the splash and error screens still load.
  webContents.on("will-navigate", keepOnGateway);
  webContents.on("will-redirect", keepOnGateway);
}

module.exports = { guardNavigation, isGatewayPage, isWebLink };
