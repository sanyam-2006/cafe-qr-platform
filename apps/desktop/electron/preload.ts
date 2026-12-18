import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('desktopBridge', {
  notifyOrder: (payload: { title: string; body: string }) => {
    ipcRenderer.send('notify-order', payload);
  },
});
