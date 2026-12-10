export type ConnectionStatus = 'online' | 'degraded' | 'offline';

let currentConnectionStatus: ConnectionStatus =
  typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'online';

export function getConnectionStatus(): ConnectionStatus {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return 'offline';
  }
  return currentConnectionStatus;
}

export function setConnectionStatus(status: ConnectionStatus): void {
  currentConnectionStatus = status;
}
