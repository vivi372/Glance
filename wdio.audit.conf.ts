import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import '@wdio/tauri-service';
import { backupOriginalDb, restoreOriginalDb, clearDbFiles } from './e2e/helpers/dbIsolation';

// 전수 조사(audit) 전용 WDIO 설정: 기존 smoke.e2e.ts와 분리 실행되며 원본 glance.db를 자동 백업/복원합니다.
const candidateBinaries = [
    process.env.TAURI_APP_BINARY,
    process.env.CARGO_TARGET_DIR
        ? path.join(process.env.CARGO_TARGET_DIR, 'debug/glance.exe')
        : undefined,
    path.resolve(process.cwd(), 'src-tauri/target/debug/glance.exe'),
    path.join(os.tmpdir(), 'cargo-target/debug/glance.exe'),
    'C:/cargo-target/glance/debug/glance.exe',
].filter((p): p is string => Boolean(p));

export const resolvedAuditBinary =
    candidateBinaries.find((p) => fs.existsSync(p)) ??
    path.resolve(process.cwd(), 'src-tauri/target/debug/glance.exe');

export const config: WebdriverIO.Config = {
    runner: 'local',
    tsConfigPath: './tsconfig.e2e.json',

    specs: ['./e2e/specs/audit.*.e2e.ts'],
    exclude: [],

    maxInstances: 1,
    capabilities: [
        {
            browserName: 'tauri',
            'tauri:options': {
                application: resolvedAuditBinary,
            },
        } as WebdriverIO.Capabilities & {
            'tauri:options': { application: string };
        },
    ],

    logLevel: 'warn',
    bail: 0,
    waitforTimeout: 10000,
    connectionRetryTimeout: 120000,
    connectionRetryCount: 3,

    services: [
        [
            '@wdio/tauri-service',
            {
                driverProvider: 'external',
                autoInstallTauriDriver: true,
                captureBackendLogs: true,
                captureFrontendLogs: true,
            },
        ],
    ],

    framework: 'mocha',
    reporters: ['spec'],
    mochaOpts: {
        ui: 'bdd',
        timeout: 60000,
    },

    onPrepare: () => {
        backupOriginalDb();
        clearDbFiles();
    },

    onComplete: () => {
        restoreOriginalDb();
    },
};
