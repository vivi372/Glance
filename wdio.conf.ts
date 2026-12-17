import path from 'node:path';
import '@wdio/tauri-service';

// 기본 테스트 대상은 debug 빌드 바이너리이며, 필요 시 TAURI_APP_BINARY 환경변수로 교체 가능합니다.
const defaultAppBinary = path.resolve(
    process.cwd(),
    'src-tauri/target/debug/glance.exe',
);

export const config: WebdriverIO.Config = {
    runner: 'local',
    tsConfigPath: './tsconfig.e2e.json',

    specs: ['./e2e/specs/**/*.e2e.ts'],
    exclude: [],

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
};
