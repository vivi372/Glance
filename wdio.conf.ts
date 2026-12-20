import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import '@wdio/tauri-service';
import { backupOriginalDb, clearDbFiles, restoreOriginalDb } from './e2e/helpers/dbIsolation';

// 기본 테스트 대상은 debug 빌드 바이너리이며, 필요 시 TAURI_APP_BINARY 환경변수로 교체 가능합니다.
const candidateBinaries = [
    process.env.TAURI_APP_BINARY,
    process.env.CARGO_TARGET_DIR
        ? path.join(process.env.CARGO_TARGET_DIR, 'debug/glance.exe')
        : undefined,
    path.resolve(process.cwd(), 'src-tauri/target/debug/glance.exe'),
    path.join(os.tmpdir(), 'cargo-target/debug/glance.exe'),
    'C:/cargo-target/glance/debug/glance.exe',
].filter((p): p is string => Boolean(p));
const defaultAppBinary =
    candidateBinaries.find((p) => fs.existsSync(p)) ??
    path.resolve(process.cwd(), 'src-tauri/target/debug/glance.exe');

export const config: WebdriverIO.Config = {
    runner: 'local',
    tsConfigPath: './tsconfig.e2e.json',

    specs: ['./e2e/specs/**/*.e2e.ts'],
    exclude: ['./e2e/specs/audit.*.e2e.ts'],

    maxInstances: 1,
    capabilities: [
        {
            browserName: 'tauri',
            'tauri:options': {
                application: process.env.TAURI_APP_BINARY ?? defaultAppBinary,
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
                // tauri-driver가 PATH에 설치되어 있으며, 필요 시 EdgeDriver 자동 매칭을 지원합니다.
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

    onWorkerStart: () => {
        clearDbFiles();
    },

    onComplete: () => {
        restoreOriginalDb();
    },
};
