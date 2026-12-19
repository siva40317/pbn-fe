import { Routes } from '@angular/router';
import { roleGuard } from './core/guards/role.guard';

export const routes: Routes = [
  {
    path: '',
    loadComponent: () =>
      import('./features/studio/studio.component').then((m) => m.StudioComponent),
    title: 'Varnajaalam — Custom Paint by Numbers'
  },
  {
    path: 'login',
    loadComponent: () =>
      import('./features/auth/login.component').then((m) => m.LoginComponent),
    title: 'Sign in · Varnajaalam'
  },
  {
    path: 'admin',
    canActivate: [roleGuard(['admin'])],
    loadComponent: () =>
      import('./features/admin/admin.component').then((m) => m.AdminComponent),
    title: 'Admin Studio · Varnajaalam'
  },
  {
    path: 'staff',
    canActivate: [roleGuard(['staff', 'admin'])],
    loadComponent: () =>
      import('./features/staff/staff.component').then((m) => m.StaffComponent),
    title: 'Staff Portal · Varnajaalam'
  },
  {
    path: 'partner',
    canActivate: [roleGuard(['reseller'])],
    loadComponent: () =>
      import('./features/partner/partner.component').then((m) => m.PartnerComponent),
    title: 'Partner Dashboard · Varnajaalam'
  },
  {
    path: '**',
    redirectTo: ''
  }
];
