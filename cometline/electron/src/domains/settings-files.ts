import { randomUUID } from 'node:crypto';

type FileSystem = Pick<
	typeof import('node:fs'),
	| 'lstatSync'
	| 'readFileSync'
	| 'writeFileSync'
	| 'renameSync'
	| 'linkSync'
	| 'unlinkSync'
	| 'chmodSync'
>;

export function readSettingsFile(fs: FileSystem, path: string) {
	let text: string;
	try {
		text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(
			fs.readFileSync(path)
		);
	} catch (error) {
		if (
			(error as NodeJS.ErrnoException).code === 'ENOENT' &&
			!fs.lstatSync(path, { throwIfNoEntry: false })
		)
			return { path, text: null, data: {} as Record<string, unknown> };
		throw error;
	}
	try {
		const data: unknown = JSON.parse(text);
		if (data && typeof data === 'object' && !Array.isArray(data))
			return { path, text, data: data as Record<string, unknown> };
	} catch {
		// JSON.parse diagnostics can include credentials or private prompt text.
	}
	throw new Error(`Invalid settings document: ${path}`);
}

type Snapshot = ReturnType<typeof readSettingsFile>;

export function publishSettingsFile(
	fs: FileSystem,
	path: string,
	text: string,
	mode: number,
	processId: number,
	exclusive = false
) {
	const tmp = `${path}.${processId}.${randomUUID()}.tmp`;
	let cleanupError: unknown;
	try {
		fs.writeFileSync(tmp, text, { mode, flag: 'wx' });
		fs.chmodSync(tmp, mode);
		if (exclusive) fs.linkSync(tmp, path);
		else fs.renameSync(tmp, path);
	} finally {
		try {
			fs.unlinkSync(tmp);
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code !== 'ENOENT') cleanupError = error;
		}
	}
	if (cleanupError) throw cleanupError;
}

function retainOriginal(fs: FileSystem, file: Snapshot, processId: number) {
	if (file.text === null) return;
	const backup = `${file.path}.pre-runtime-personas.bak`;
	// Publish a fully written private file without ever replacing a prior backup.
	let stat = fs.lstatSync(backup, { throwIfNoEntry: false });
	if (!stat) {
		try {
			publishSettingsFile(fs, backup, file.text, 0o600, processId, true);
			if (readSettingsFile(fs, backup).text !== file.text)
				throw new Error('Settings backup mismatch');
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
		}
		stat = fs.lstatSync(backup);
	}
	if (
		!stat.isFile() ||
		!stat.size ||
		(process.platform !== 'win32' && (stat.mode & 0o777) !== 0o600)
	)
		throw new Error('Unsafe settings backup');
}

export function commitSettingsFiles(
	fs: FileSystem,
	processId: number,
	changes: { file: Snapshot; data: Record<string, unknown>; backup: boolean }[],
	verify: () => void
) {
	const applied: Snapshot[] = [];
	const pending = changes
		.map(({ file, data, backup }) => ({ file, text: JSON.stringify(data, null, 2), backup }))
		.filter(({ file, text }) => file.text !== text);
	for (const { file, backup } of pending) if (backup) retainOriginal(fs, file, processId);
	try {
		for (const { file, text } of pending) {
			if (readSettingsFile(fs, file.path).text !== file.text)
				throw new Error('Settings changed during save; retry');
			publishSettingsFile(fs, file.path, text, 0o600, processId);
			applied.push(file);
		}
		verify();
		for (const { file, text } of pending) {
			if (fs.readFileSync(file.path, 'utf8') !== text)
				throw new Error('Settings read-back mismatch');
		}
	} catch (error) {
		const failures: unknown[] = [];
		for (const file of applied.reverse()) {
			try {
				if (file.text === null) fs.unlinkSync(file.path);
				else publishSettingsFile(fs, file.path, file.text, 0o600, processId);
			} catch (failure) {
				failures.push(failure);
			}
		}
		if (failures.length)
			throw new AggregateError([error, ...failures], 'Settings rollback failed');
		throw error;
	}
}
