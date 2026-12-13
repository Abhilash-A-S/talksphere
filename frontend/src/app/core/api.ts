import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { inject, Injectable, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import type { GuestSetup, Session } from './models';

@Injectable({ providedIn: 'root' })
export class Api {
  private readonly http = inject(HttpClient);
  readonly session = signal<Session | null>(null);
  readonly googleEnabled = signal(false);

  async request<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
    try {
      return await firstValueFrom(this.http.request<T>(method, '/api/' + path, {
        body, headers: { 'X-TalkSphere': '1' },
      }));
    } catch (error) {
      if (error instanceof HttpErrorResponse) {
        if (error.status === 401) this.session.set(null);
        throw new Error(error.error?.message ?? 'The server could not complete the request.');
      }
      throw error;
    }
  }

  async restore() {
    const result = await this.request<{ session: Session | null; googleEnabled: boolean }>('auth/session');
    this.session.set(result.session);
    this.googleEnabled.set(result.googleEnabled);
    return result.session;
  }

  async createGuest(profile: GuestSetup) {
    const session = await this.request<Session>('auth/guest', 'POST', profile);
    this.session.set(session);
  }

  async confirmMemberAge() {
    const session = await this.request<Session>('auth/adult', 'POST', { adult: true });
    this.session.set(session);
  }

  async logout() {
    await this.request('auth/logout', 'POST', {});
    this.session.set(null);
  }
}
