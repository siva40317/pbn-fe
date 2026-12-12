import { Routes } from '@angular/router';
import { roleGuard } from './core/guards/role.guard';

export const routes: Routes = [
  {
    path: '',
    loadComponent: () =>
      import('./features/studio/studio.component').then((m) => m.StudioComponent),
    title: 'PaletteCraft Studio — Custom Paint by Numbers'
  },
  {
    path: 'login',
    loadComponent: () =>
      import('./features/auth/login.component').then((m) => m.LoginComponent),
    title: 'Sign in · PaletteCraft Studio'
  },
  {
    path: 'admin',
    canActivate: [roleGuard(['admin'])],
    loadComponent: () =>
      import('./features/admin/admin.component').then((m) => m.AdminComponent),
    title: 'Admin Studio · PaletteCraft'
  },
  {
    path: 'staff',
    canActivate: [roleGuard(['staff', 'admin'])],
    loadComponent: () =>
      import('./features/staff/staff.component').then((m) => m.StaffComponent),
    title: 'Staff Portal · PaletteCraft'
  },
  {
    path: 'partner',
    canActivate: [roleGuard(['reseller'])],
    loadComponent: () =>
      import('./features/partner/partner.component').then((m) => m.PartnerComponent),
    title: 'Partner Dashboard · PaletteCraft'
  },
  {
    path: '**',
    redirectTo: ''
  }
];
