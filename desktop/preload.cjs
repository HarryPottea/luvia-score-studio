'use strict';
const {contextBridge}=require('electron');
// Capability marker only. No key, filesystem, shell or generic IPC exposed.
contextBridge.exposeInMainWorld('jwooDesktop',Object.freeze({active:true}));
