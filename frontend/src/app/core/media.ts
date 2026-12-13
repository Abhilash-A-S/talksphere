import { inject, Injectable, signal } from '@angular/core';
import type { Socket } from 'socket.io-client';
import { Live } from './live';
import { Sounds } from './sounds';
import type { Call } from './models';

type Signal = RTCSessionDescriptionInit | RTCIceCandidateInit;
type Phase = 'ringing' | 'connecting' | 'connected';
type Upgrade = { callId: string; upgradeId: string; from: string };
type ReadyCall = Call & { iceServers: RTCIceServer[] };

@Injectable({ providedIn: 'root' })
export class Media {
  private readonly live = inject(Live);
  private readonly sounds = inject(Sounds);
  private pc?: RTCPeerConnection;
  private local?: MediaStream;
  private candidates: RTCIceCandidateInit[] = [];
  private signals: Signal[] = [];
  private signaling = Promise.resolve();
  private readonly ended = new Set<string>();
  private phaseVersion = 0;
  private connectTimer?: ReturnType<typeof setTimeout>;
  readonly incoming = signal<Call | null>(null);
  readonly call = signal<Call | null>(null);
  readonly phase = signal<Phase | null>(null);
  readonly upgrade = signal<Upgrade | null>(null);
  readonly status = signal('');
  readonly audio = signal<MediaStream | null>(null);
  readonly video = signal<MediaStream | null>(null);
  readonly preview = signal<MediaStream | null>(null);
  readonly requesting = signal(false);
  readonly muted = signal(false);
  readonly camera = signal(false);
  readonly peerCamera = signal(false);
  readonly cameraPending = signal(false);

  bind(socket: Socket, actor: string) {
    socket.on('call-incoming', (call: Call) => {
      this.incoming.set(call);
      this.status.set('');
      this.sounds.setRing('ringtone');
    });
    socket.on('call-ready', (call: ReadyCall) => {
      void this.start(call, actor).catch(() => this.fail(call, 'Could not start media. Check microphone or camera permissions.'));
    });
    socket.on('call-signal', ({ callId, signal }: { callId: string; signal: Signal }) => {
      const call = this.call();
      if (call?.id !== callId) return;
      if (!this.pc) this.signals.push(signal);
      else this.handle(call, signal);
    });
    socket.on('call-ended', ({ callId, reason }: { callId: string; reason: string }) => {
      this.ended.add(callId);
      if (this.ended.size > 32) this.ended.delete(this.ended.values().next().value!);
      if (this.call()?.id === callId || this.incoming()?.id === callId) {
        this.reset();
        this.status.set('Call ' + reason.replaceAll('-', ' ') + '.');
      }
    });
    socket.on('call-camera', ({ callId, enabled }: { callId: string; enabled: boolean }) => {
      if (this.call()?.id === callId) this.peerCamera.set(enabled);
    });
    socket.on('call-upgrade-pending', (upgrade: Upgrade) => {
      if (this.call()?.id === upgrade.callId) this.upgrade.set(upgrade);
    });
    socket.on('call-upgrade-result', ({ callId, upgradeId, result }: Upgrade & { result: string }) => {
      const call = this.call();
      if (call?.id !== callId || this.upgrade()?.upgradeId !== upgradeId) return;
      this.upgrade.set(null);
      if (result !== 'accepted') {
        this.status.set('Video request ' + result + '. Audio is still connected.');
        return;
      }
      this.call.set({ ...call, kind: 'video' });
      this.status.set('');
      void this.enableCamera().catch(() => {
        if (this.call()?.id === callId) this.status.set('Camera unavailable. You can keep talking on audio.');
      });
    });
    socket.on('disconnect', () => this.reset());
  }

  async request(roomId: string, kind: Call['kind']) {
    if (this.requesting() || this.incoming() || this.call()) return;
    this.requesting.set(true);
    this.status.set('');
    const version = this.phaseVersion;
    try {
      const call = await this.live.send<Call>('call-request', { roomId, kind });
      if (this.phaseVersion !== version || this.ended.has(call.id) || this.call()?.id === call.id) return;
      this.call.set(call);
      this.phase.set('ringing');
      this.sounds.setRing('ringback');
    } finally { this.requesting.set(false); }
  }

  async respond(accepted: boolean) {
    const call = this.incoming();
    if (!call) return;
    await this.live.send('call-respond', { callId: call.id, accepted });
  }

  async end() {
    const call = this.call();
    if (!call) return;
    await this.live.send('call-end', { callId: call.id });
    if (this.call()?.id === call.id) this.reset();
  }

  async requestVideo() {
    const call = this.call();
    if (!call || !call.canVideo || call.kind !== 'audio' || this.phase() !== 'connected' || this.upgrade()) return;
    await this.live.send('call-upgrade', { callId: call.id });
  }

  async respondToVideo(accepted: boolean) {
    const upgrade = this.upgrade();
    if (upgrade) await this.live.send('call-upgrade-respond', {
      callId: upgrade.callId, upgradeId: upgrade.upgradeId, accepted,
    });
  }

  toggleMicrophone() {
    const track = this.local?.getAudioTracks()[0];
    if (!track) return;
    track.enabled = !track.enabled;
    this.muted.set(!track.enabled);
  }

  async toggleCamera() {
    if (this.call()?.kind !== 'video') return;
    const track = this.local?.getVideoTracks()[0];
    if (this.cameraPending()) return;
    if (!track || track.readyState !== 'live') {
      await this.enableCamera();
      return;
    }
    const callId = this.call()!.id;
    const sender = this.videoSender();
    track.stop();
    this.local?.removeTrack(track);
    this.camera.set(false);
    this.preview.set(null);
    await this.live.send('call-camera', { callId, enabled: false });
    if (sender) await sender.replaceTrack(null);
  }

  reset() {
    ++this.phaseVersion;
    clearTimeout(this.connectTimer);
    this.sounds.setRing(null);
    const pc = this.pc;
    this.pc = undefined;
    pc?.close();
    this.local?.getTracks().forEach(track => track.stop());
    this.local = undefined;
    this.candidates = [];
    this.signals = [];
    this.signaling = Promise.resolve();
    this.audio.set(null);
    this.video.set(null);
    this.preview.set(null);
    this.call.set(null);
    this.incoming.set(null);
    this.phase.set(null);
    this.muted.set(false);
    this.camera.set(false);
    this.peerCamera.set(false);
    this.cameraPending.set(false);
    this.upgrade.set(null);
    this.requesting.set(false);
    this.status.set('');
  }

  private async start(call: ReadyCall, actor: string) {
    this.sounds.setRing(null);
    this.incoming.set(null);
    this.call.set(call);
    this.phase.set('connecting');
    this.status.set('');
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: call.kind === 'video' });
    if (this.call()?.id !== call.id) {
      stream.getTracks().forEach(track => track.stop());
      return;
    }
    this.local = stream;
    this.connectTimer = setTimeout(() => {
      void this.fail(call, 'The media connection timed out. You can keep chatting and try calling again.');
    }, 25_000);
    const pc = this.pc = new RTCPeerConnection({ iceServers: call.iceServers });
    stream.getTracks().forEach(track => pc.addTrack(track, stream));
    if (call.from === actor && call.kind === 'audio' && call.canVideo) {
      pc.addTransceiver('video', { direction: 'sendrecv' });
    }
    const videoTrack = stream.getVideoTracks()[0];
    if (videoTrack) this.setPreview(videoTrack, call.id);
    pc.ontrack = ({ track }) => {
      if (this.pc !== pc) return;
      if (track.kind === 'audio') {
        this.audio.set(new MediaStream([track]));
        return;
      }
      const stream = new MediaStream([track]);
      const show = () => { if (this.pc === pc) this.video.set(stream); };
      const hide = () => { if (this.pc === pc && this.video() === stream) this.video.set(null); };
      if (!track.muted) show();
      track.onunmute = show;
      track.onmute = hide;
      track.onended = hide;
    };
    pc.onconnectionstatechange = () => {
      if (this.pc !== pc) return;
      if (pc.connectionState === 'connected') {
        clearTimeout(this.connectTimer);
        this.phase.set('connected');
      }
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

  private videoSender() {
    return this.pc?.getTransceivers().find(item => item.receiver.track.kind === 'video')?.sender;
  }

  private async enableCamera() {
    const call = this.call();
    const sender = this.videoSender();
    if (!call || call.kind !== 'video' || !sender || !this.local) throw new Error('Camera is not ready.');
    if (this.cameraPending()) return;
    this.cameraPending.set(true);
    let track: MediaStreamTrack | undefined;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      track = stream.getVideoTracks()[0];
      if (!track) throw new Error('Camera is unavailable.');
      if (this.call()?.id !== call.id || !this.local) { track.stop(); return; }
      await sender.replaceTrack(track);
      if (this.call()?.id !== call.id || !this.local) { track.stop(); return; }
      this.local.addTrack(track);
      this.setPreview(track, call.id);
    } catch (error) {
      track?.stop();
      throw error;
    } finally {
      if (this.call()?.id === call.id) this.cameraPending.set(false);
    }
  }

  private setPreview(track: MediaStreamTrack, callId: string) {
    this.preview.set(new MediaStream([track]));
    this.camera.set(true);
    track.onended = () => {
      if (this.call()?.id !== callId) return;
      this.preview.set(null);
      this.camera.set(false);
      void this.live.send('call-camera', { callId, enabled: false }).catch(() => {});
    };
    void this.live.send('call-camera', { callId, enabled: true }).catch(() => {});
  }

  private handle(call: Call, signal: Signal) {
    this.signaling = this.signaling.then(async () => {
      const pc = this.pc;
      if (!pc || this.call()?.id !== call.id) return;
      if ('type' in signal) {
        await pc.setRemoteDescription(signal);
        if (signal.type === 'offer') {
          // An incoming audio call reserves a video slot for a later, mutually accepted upgrade.
          if (call.canVideo && call.kind === 'audio') {
            const video = pc.getTransceivers().find(item => item.receiver.track.kind === 'video');
            if (video) video.direction = 'sendrecv';
          }
        }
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
