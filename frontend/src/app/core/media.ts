import { inject, Injectable, signal } from '@angular/core';
import type { Socket } from 'socket.io-client';
import { Live } from './live';
import type { Call } from './models';

type Signal = RTCSessionDescriptionInit | RTCIceCandidateInit;

@Injectable({ providedIn: 'root' })
export class Media {
  private readonly live = inject(Live);
  private pc?: RTCPeerConnection;
  private local?: MediaStream;
  private candidates: RTCIceCandidateInit[] = [];
  private signals: Signal[] = [];
  private signaling = Promise.resolve();
  readonly incoming = signal<Call | null>(null);
  readonly call = signal<Call | null>(null);
  readonly status = signal('');
  readonly remote = signal<MediaStream | null>(null);

  bind(socket: Socket, actor: string) {
    socket.on('call-incoming', call => { this.incoming.set(call); this.status.set(''); });
    socket.on('call-ready', (call: Call & { iceServers: RTCIceServer[] }) => {
      void this.start(call, actor).catch(() => this.fail(call, 'Could not start media. Check microphone or camera permissions.'));
    });
    socket.on('call-signal', ({ callId, signal }: { callId: string; signal: Signal }) => {
      const call = this.call();
      if (call?.id !== callId) return;
      if (!this.pc) this.signals.push(signal);
      else this.handle(call, signal);
    });
    socket.on('call-ended', ({ callId, reason }: { callId: string; reason: string }) => {
      if (this.call()?.id === callId || this.incoming()?.id === callId) {
        this.reset();
        this.status.set('Call ' + reason.replaceAll('-', ' ') + '.');
      }
    });
    socket.on('disconnect', () => this.reset());
  }

  async request(roomId: string, kind: Call['kind']) {
    this.status.set('Requesting call…');
    try {
      const call = await this.live.send<Call>('call-request', { roomId, kind });
      if (this.call()?.id !== call.id) {
        this.call.set(call);
        this.status.set('Waiting for acceptance…');
      }
    } catch (error) { this.status.set(''); throw error; }
  }

  async respond(accepted: boolean) {
    const call = this.incoming();
    if (!call) return;
    await this.live.send('call-respond', { callId: call.id, accepted });
    if (this.incoming()?.id === call.id) this.incoming.set(null);
  }

  async end() {
    const call = this.call();
    this.reset();
    if (call) await this.live.send('call-end', { callId: call.id });
  }

  reset() {
    const pc = this.pc;
    this.pc = undefined;
    pc?.close();
    this.local?.getTracks().forEach(track => track.stop());
    this.local = undefined;
    this.candidates = [];
    this.signals = [];
    this.signaling = Promise.resolve();
    this.remote.set(null);
    this.call.set(null);
    this.incoming.set(null);
    this.status.set('');
  }

  private async start(call: Call & { iceServers: RTCIceServer[] }, actor: string) {
    this.incoming.set(null);
    this.call.set(call);
    this.status.set('Connecting media…');
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: call.kind === 'video' });
    if (this.call()?.id !== call.id) {
      stream.getTracks().forEach(track => track.stop());
      return;
    }
    this.local = stream;
    const pc = this.pc = new RTCPeerConnection({ iceServers: call.iceServers });
    stream.getTracks().forEach(track => pc.addTrack(track, stream));
    pc.ontrack = event => this.remote.set(event.streams[0] ?? new MediaStream([event.track]));
    pc.onconnectionstatechange = () => {
      if (this.pc !== pc) return;
      if (pc.connectionState === 'connected') this.status.set('Call connected.');
      if (pc.connectionState === 'failed') void this.fail(call, 'Media connection failed.');
    };
    pc.onicecandidate = ({ candidate }) => {
      if (candidate && this.pc === pc) {
        void this.live.send('call-signal', { callId: call.id, signal: candidate.toJSON() })
          .catch(() => this.fail(call, 'Media signaling failed.'));
      }
    };
    for (const signal of this.signals.splice(0)) this.handle(call, signal);
    if (call.from === actor) {
      await pc.setLocalDescription(await pc.createOffer());
      await this.live.send('call-signal', { callId: call.id, signal: pc.localDescription?.toJSON() });
    }
  }

  private handle(call: Call, signal: Signal) {
    this.signaling = this.signaling.then(async () => {
      const pc = this.pc;
      if (!pc || this.call()?.id !== call.id) return;
      if ('type' in signal) {
        await pc.setRemoteDescription(signal);
        for (const candidate of this.candidates.splice(0)) await pc.addIceCandidate(candidate);
        if (signal.type === 'offer') {
          await pc.setLocalDescription(await pc.createAnswer());
          await this.live.send('call-signal', { callId: call.id, signal: pc.localDescription?.toJSON() });
        }
      } else if (pc.remoteDescription) await pc.addIceCandidate(signal);
      else this.candidates.push(signal);
    }).catch(() => this.fail(call, 'Media signaling failed.'));
  }

  private async fail(call: Call, message: string) {
    if (this.call()?.id !== call.id) return;
    this.reset();
    this.status.set(message);
    await this.live.send('call-end', { callId: call.id }).catch(() => {});
  }
}
