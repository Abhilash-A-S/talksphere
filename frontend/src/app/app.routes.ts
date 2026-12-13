import type { Routes } from '@angular/router';

export const routes: Routes = [
  { path: '', loadComponent: () => import('./entry/entry.component').then(m => m.EntryComponent) },
  { path: 'app', loadComponent: () => import('./workspace/workspace.component').then(m => m.WorkspaceComponent) },
  { path: '**', redirectTo: '' },
];
