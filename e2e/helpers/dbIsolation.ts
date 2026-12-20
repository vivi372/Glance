import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const APP_DATA_DIR = path.join(
    process.env.APPDATA ?? path.join(os.homedir(), 'AppData', 'Roaming'),
    'com.glance.browser',
);

const DB_FILES = ['glance.db', 'glance.db-wal', 'glance.db-shm'];
const BACKUP_DIR = path.join(APP_DATA_DIR, '.audit-db-backup');
const MARKER_FILE = path.join(BACKUP_DIR, 'had-original.json');

export function getAppDataDir(): string {
    return APP_DATA_DIR;
}

export function getRuntimeLogPath(): string {
    return path.join(APP_DATA_DIR, 'logs', 'glance-runtime.log');
}

export function getDbPath(): string {
    return path.join(APP_DATA_DIR, 'glance.db');
}

/** 원본 glance.db(및 WAL/SHM)를 백업합니다. 이미 백업이 존재하면 덮어쓰지 않습니다. */
export function backupOriginalDb(): { backedUpFiles: string[] } {
    if (fs.existsSync(MARKER_FILE)) {
        const prev = JSON.parse(fs.readFileSync(MARKER_FILE, 'utf8')) as { backedUpFiles: string[] };
        return prev;
    }
    fs.mkdirSync(BACKUP_DIR, { recursive: true });
    const backedUpFiles: string[] = [];
    for (const name of DB_FILES) {
        const src = path.join(APP_DATA_DIR, name);
        const dst = path.join(BACKUP_DIR, name);
        if (fs.existsSync(src)) {
            fs.copyFileSync(src, dst);
            backedUpFiles.push(name);
        }
    }
    fs.writeFileSync(MARKER_FILE, JSON.stringify({ backedUpFiles, timestamp: new Date().toISOString() }, null, 2));
    return { backedUpFiles };
}

/** 격리 테스트를 위해 현재 DB 파일을 제거합니다(앱 기동 시 빈 DB 생성). */
export function clearDbFiles(): void {
    for (const name of DB_FILES) {
        const target = path.join(APP_DATA_DIR, name);
        if (fs.existsSync(target)) {
            try {
                fs.rmSync(target, { force: true });
            } catch {
                // 실행 중인 프로세스 점유 시 무시
            }
        }
    }
}

/** 백업된 원본 glance.db를 복원하고 임시 백업 디렉토리를 정리합니다. */
export function restoreOriginalDb(): { restored: boolean; files: string[] } {
    if (!fs.existsSync(MARKER_FILE)) {
        return { restored: false, files: [] };
    }
    const meta = JSON.parse(fs.readFileSync(MARKER_FILE, 'utf8')) as { backedUpFiles: string[] };
    clearDbFiles();
    for (const name of meta.backedUpFiles) {
        const src = path.join(BACKUP_DIR, name);
        const dst = path.join(APP_DATA_DIR, name);
        if (fs.existsSync(src)) {
            fs.copyFileSync(src, dst);
        }
    }
    fs.rmSync(BACKUP_DIR, { recursive: true, force: true });
    return { restored: true, files: meta.backedUpFiles };
}
