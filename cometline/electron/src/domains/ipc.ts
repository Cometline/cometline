import { ipcMain, type IpcMainEvent, type IpcMainInvokeEvent, type WebContents } from 'electron';

import {
	INVOKE_CHANNELS,
	SEND_CHANNELS,
	type InvokeMethod,
	type InvokeResponse,
	type SendMethod
} from '../shared/ipc-channels.js';

type Listener = (event: IpcMainEvent, ...args: unknown[]) => void;
type Invoker<K extends InvokeMethod> = (
	event: IpcMainInvokeEvent,
	...args: unknown[]
) => InvokeResponse<K> | Promise<InvokeResponse<K>>;

export type IpcHandlers = { [K in SendMethod]: Listener } & {
	[K in InvokeMethod]: Invoker<K>;
};

export function registerIpcHandlers(
	handlers: IpcHandlers,
	isAppContents: (contents: WebContents) => boolean
) {
	function trusted(event: IpcMainEvent | IpcMainInvokeEvent) {
		const frame = event.senderFrame;
		return (
			!!frame &&
			!event.sender.isDestroyed() &&
			frame === event.sender.mainFrame &&
			isAppContents(event.sender)
		);
	}

	for (const method of Object.keys(SEND_CHANNELS) as SendMethod[]) {
		ipcMain.on(SEND_CHANNELS[method], (event, ...args) => {
			if (trusted(event)) handlers[method](event, ...args);
		});
	}
	for (const method of Object.keys(INVOKE_CHANNELS) as InvokeMethod[]) {
		ipcMain.handle(INVOKE_CHANNELS[method], (event, ...args) => {
			if (!trusted(event)) throw new Error('Untrusted IPC sender');
			return handlers[method](event, ...args);
		});
	}
}
