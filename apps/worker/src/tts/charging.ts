import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export async function isCharging(): Promise<boolean> {
  if (process.platform !== 'win32') return true;
  try {
    const { stdout } = await execFileAsync(
      'powershell.exe',
      [
        '-NoProfile',
        '-Command',
        '(Get-CimInstance -ClassName Win32_Battery | Select-Object -ExpandProperty BatteryStatus) -join ","',
      ],
      { timeout: 3000 },
    );
    const raw = stdout.trim();
    if (!raw) return true; // No battery (desktop) -> treat as AC powered
    // BatteryStatus: 2 = AC power connected, 6..9 = charging
    const statuses = raw.split(',').map((s) => Number(s.trim()));
    return statuses.some((code) => code === 2 || (code >= 6 && code <= 9));
  } catch {
    return true;
  }
}
