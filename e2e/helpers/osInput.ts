import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

export interface WindowRect {
    left: number;
    top: number;
    right: number;
    bottom: number;
    width: number;
    height: number;
}

const WIN32_TYPE_CS = `
using System;
using System.Runtime.InteropServices;

public static class GlanceAuditWin32 {
    [StructLayout(LayoutKind.Sequential)]
    public struct RECT { public int Left, Top, Right, Bottom; }

    [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern IntPtr FindWindow(IntPtr lpClassName, string lpWindowName);
    [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
    [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hWnd, out RECT rect);
    [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
    [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
    [DllImport("user32.dll")] public static extern void mouse_event(uint dwFlags, int dx, int dy, uint dwData, UIntPtr dwExtraInfo);
    [DllImport("user32.dll")] public static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, UIntPtr dwExtraInfo);
    [DllImport("user32.dll")] public static extern bool PrintWindow(IntPtr hWnd, IntPtr hdcBlt, uint nFlags);
    [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);

    public const uint MOUSEEVENTF_LEFTDOWN = 0x0002;
    public const uint MOUSEEVENTF_LEFTUP = 0x0004;
    public const uint MOUSEEVENTF_RIGHTDOWN = 0x0008;
    public const uint MOUSEEVENTF_RIGHTUP = 0x0010;
    public const uint MOUSEEVENTF_MIDDLEDOWN = 0x0020;
    public const uint MOUSEEVENTF_MIDDLEUP = 0x0040;
    public const uint KEYEVENTF_KEYUP = 0x0002;
}
`;

function runPs(script: string): string {
    const full = `
Add-Type -AssemblyName System.Drawing
Add-Type -TypeDefinition @'
${WIN32_TYPE_CS}
'@
${script}
`;
    return execFileSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', full], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
    }).trim();
}

export function getWindowRectByTitle(title: string): WindowRect | null {
    const escaped = title.replace(/'/g, "''");
    const out = runPs(`
$hwnd = [GlanceAuditWin32]::FindWindow([IntPtr]::Zero, '${escaped}')
if ($hwnd -eq [IntPtr]::Zero -or -not [GlanceAuditWin32]::IsWindowVisible($hwnd)) {
  Write-Output 'NULL'
  exit 0
}
$rect = New-Object GlanceAuditWin32+RECT
[void][GlanceAuditWin32]::GetWindowRect($hwnd, [ref]$rect)
Write-Output ("$($rect.Left),$($rect.Top),$($rect.Right),$($rect.Bottom)")
`);
    if (!out || out === 'NULL') return null;
    const [left, top, right, bottom] = out.split(',').map(Number);
    return { left, top, right, bottom, width: right - left, height: bottom - top };
}

export function focusGlanceMainWindow(): boolean {
    const out = runPs(`
$proc = Get-Process -Name 'glance' -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowTitle -eq 'Glance' } | Select-Object -First 1
if (-not $proc -or $proc.MainWindowHandle -eq 0) {
  Write-Output 'FALSE'
  exit 0
}
[void][GlanceAuditWin32]::ShowWindow($proc.MainWindowHandle, 9)
[void][GlanceAuditWin32]::SetForegroundWindow($proc.MainWindowHandle)
Start-Sleep -Milliseconds 120
$fg = [GlanceAuditWin32]::GetForegroundWindow()
if ($fg -eq $proc.MainWindowHandle) { Write-Output 'TRUE' } else { Write-Output 'FALSE' }
`);
    return out === 'TRUE';
}

export function osClickAt(x: number, y: number, button: 'left' | 'right' | 'middle' = 'left'): void {
    const downFlag =
        button === 'right'
            ? 'MOUSEEVENTF_RIGHTDOWN'
            : button === 'middle'
              ? 'MOUSEEVENTF_MIDDLEDOWN'
              : 'MOUSEEVENTF_LEFTDOWN';
    const upFlag =
        button === 'right'
            ? 'MOUSEEVENTF_RIGHTUP'
            : button === 'middle'
              ? 'MOUSEEVENTF_MIDDLEUP'
              : 'MOUSEEVENTF_LEFTUP';
    runPs(`
[void][GlanceAuditWin32]::SetCursorPos(${Math.round(x)}, ${Math.round(y)})
Start-Sleep -Milliseconds 40
[GlanceAuditWin32]::mouse_event([GlanceAuditWin32]::${downFlag}, 0, 0, 0, [UIntPtr]::Zero)
Start-Sleep -Milliseconds 40
[GlanceAuditWin32]::mouse_event([GlanceAuditWin32]::${upFlag}, 0, 0, 0, [UIntPtr]::Zero)
`);
}

export function osDrag(x1: number, y1: number, x2: number, y2: number, steps = 10): void {
    runPs(`
[void][GlanceAuditWin32]::SetCursorPos(${Math.round(x1)}, ${Math.round(y1)})
Start-Sleep -Milliseconds 40
[GlanceAuditWin32]::mouse_event([GlanceAuditWin32]::MOUSEEVENTF_LEFTDOWN, 0, 0, 0, [UIntPtr]::Zero)
Start-Sleep -Milliseconds 60
for ($i = 1; $i -le ${steps}; $i++) {
  $cx = [int](${Math.round(x1)} + (${Math.round(x2 - x1)}) * $i / ${steps})
  $cy = [int](${Math.round(y1)} + (${Math.round(y2 - y1)}) * $i / ${steps})
  [void][GlanceAuditWin32]::SetCursorPos($cx, $cy)
  Start-Sleep -Milliseconds 20
}
Start-Sleep -Milliseconds 40
[GlanceAuditWin32]::mouse_event([GlanceAuditWin32]::MOUSEEVENTF_LEFTUP, 0, 0, 0, [UIntPtr]::Zero)
`);
}

const VK_MAP: Record<string, number> = {
    Control: 0x11,
    Shift: 0x10,
    Alt: 0x12,
    Tab: 0x09,
    Enter: 0x0d,
    Escape: 0x1b,
    Backspace: 0x08,
    ArrowUp: 0x26,
    ArrowDown: 0x28,
    ArrowLeft: 0x25,
    ArrowRight: 0x27,
    F5: 0x74,
    '0': 0x30,
    '-': 0xbd,
    '+': 0xbb,
    '=': 0xbb,
    '/': 0xbf,
    a: 0x41,
    f: 0x46,
    j: 0x4a,
    k: 0x4b,
    l: 0x4c,
    p: 0x50,
    r: 0x52,
    s: 0x53,
    t: 0x54,
    w: 0x57,
};

/** 실제 OS 키 조합 입력(keybd_event). 예: osPressChord(['Control', 't']) */
export function osPressChord(keys: string[], holdMs = 50): void {
    const vks = keys.map((k) => {
        const vk = VK_MAP[k] ?? VK_MAP[k.toLowerCase()];
        if (vk === undefined) throw new Error(`지원하지 않는 OS 키 이름: ${k}`);
        return vk;
    });
    const downLines = vks
        .map((vk) => `[GlanceAuditWin32]::keybd_event(${vk}, 0, 0, [UIntPtr]::Zero); Start-Sleep -Milliseconds 25`)
        .join('\n');
    const upLines = [...vks]
        .reverse()
        .map((vk) => `[GlanceAuditWin32]::keybd_event(${vk}, 0, [GlanceAuditWin32]::KEYEVENTF_KEYUP, [UIntPtr]::Zero); Start-Sleep -Milliseconds 20`)
        .join('\n');
    runPs(`
${downLines}
Start-Sleep -Milliseconds ${holdMs}
${upLines}
`);
}

export function osKeyDown(key: string): void {
    const vk = VK_MAP[key] ?? VK_MAP[key.toLowerCase()];
    if (vk === undefined) throw new Error(`지원하지 않는 OS 키 이름: ${key}`);
    runPs(`[GlanceAuditWin32]::keybd_event(${vk}, 0, 0, [UIntPtr]::Zero)`);
}

export function osKeyUp(key: string): void {
    const vk = VK_MAP[key] ?? VK_MAP[key.toLowerCase()];
    if (vk === undefined) throw new Error(`지원하지 않는 OS 키 이름: ${key}`);
    runPs(`[GlanceAuditWin32]::keybd_event(${vk}, 0, [GlanceAuditWin32]::KEYEVENTF_KEYUP, [UIntPtr]::Zero)`);
}

/** 메인 창 영역을 OS 스크린샷(CopyFromScreen)으로 PNG 저장합니다. */
export function captureMainWindowPng(fileName: string): string {
    const logsDir = path.resolve(process.cwd(), 'logs');
    fs.mkdirSync(logsDir, { recursive: true });
    const outPath = path.join(logsDir, fileName.endsWith('.png') ? fileName : `${fileName}.png`);
    const escapedPath = outPath.replace(/'/g, "''");
    runPs(`
$proc = Get-Process -Name 'glance' -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowTitle -eq 'Glance' } | Select-Object -First 1
if (-not $proc -or $proc.MainWindowHandle -eq 0) { exit 0 }
$rect = New-Object GlanceAuditWin32+RECT
[void][GlanceAuditWin32]::GetWindowRect($proc.MainWindowHandle, [ref]$rect)
$w = [Math]::Max(1, $rect.Right - $rect.Left)
$h = [Math]::Max(1, $rect.Bottom - $rect.Top)
$bmp = New-Object System.Drawing.Bitmap($w, $h)
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.CopyFromScreen($rect.Left, $rect.Top, 0, 0, $bmp.Size)
$bmp.Save('${escapedPath}', [System.Drawing.Imaging.ImageFormat]::Png)
$g.Dispose()
$bmp.Dispose()
`);
    return outPath;
}
