"use strict";
const { contextBridge, ipcRenderer } = require("electron");

let videos = [];
try { videos = ipcRenderer.sendSync("ctg:videos"); } catch (e) { videos = []; }

contextBridge.exposeInMainWorld("ctgDesktop", {
  platform: process.platform,
  videos,
  onAction: cb => ipcRenderer.on("ctg:action", (_e, action) => cb(String(action)))
});
