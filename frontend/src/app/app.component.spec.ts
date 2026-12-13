import { provideHttpClient } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { describe, expect, it, vi } from 'vitest';
import { AppComponent } from './app.component';
import { routes } from './app.routes';
import { Api } from './core/api';

describe('AppComponent', () => {
  it('renders the entry route when an unknown URL is requested', async () => {
    TestBed.configureTestingModule({ imports: [AppComponent], providers: [provideHttpClient(), provideRouter(routes)] });
    vi.spyOn(TestBed.inject(Api), 'restore').mockResolvedValue(null);
    const fixture = TestBed.createComponent(AppComponent);
    fixture.detectChanges();
    await TestBed.inject(Router).navigateByUrl('/missing');
    fixture.detectChanges();
    await fixture.whenStable();
    const host = fixture.nativeElement as HTMLElement;
    expect(host.querySelector('app-entry h1')?.textContent).toMatch(/Great conversations/);
  });
});
