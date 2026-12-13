import { Injectable, signal } from '@angular/core';
import { io, type Socket } from 'socket.io-client';

@Injectable({ providedIn: 'root' })
export class Live {
  private socket?: Socket;
  readonly connected = signal(false);
  readonly error = signal('');

  open() {
    this.close();
    const socket = this.socket = io({ transports: ['websocket'], autoConnect: false });
    socket.on('connect', () => { this.connected.set(true); this.error.set(''); });
    socket.on('disconnect', () => this.connected.set(false));
    socket.on('connect_error', error => this.error.set(error.message));
    return socket;
  }

  async send<T = void>(event: string, data: object = {}): Promise<T> {
    if (!this.socket?.connected) throw new Error('Live connection is unavailable.');
    const reply = await this.socket.timeout(8_000).emitWithAck(event, data) as { ok: boolean; data: T; error: string };
    if (!reply.ok) throw new Error(reply.error);
    return reply.data;
  }

  close() {
    this.socket?.removeAllListeners();
    this.socket?.disconnect();
    this.socket = undefined;
    this.connected.set(false);
    this.error.set('');
  }
}
