import { Injectable, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { StudioStoreService } from './studio-store.service';
import type { UserRole, UserSession } from '../models/studio.models';

const SESSION_KEY = 'pc_user_session_v1';

interface DemoAccount {
  uid: string;
  identifier: string;
  password: string;
  email: string;
  displayName: string;
  role: UserRole;
  sellerRef?: string;
}

export const DEMO_ACCOUNTS: DemoAccount[] = [
  {
    uid: 'uid-admin-1',
    identifier: 'admin@palettecraft.demo',
    password: 'Admin@123',
    email: 'admin@palettecraft.demo',
    displayName: 'Studio Admin',
    role: 'admin'
  },
  {
    uid: 'uid-staff-1',
    identifier: 'staff@palettecraft.demo',
    password: 'Staff@123',
    email: 'staff@palettecraft.demo',
    displayName: 'Ananya (Operations)',
    role: 'staff'
  },
  {
    uid: 'uid-rsl-101',
    identifier: 'PC-RSL-101',
    password: 'Partner@123',
    email: 'partner@palettecraft.demo',
    displayName: 'Meera Nair',
    role: 'reseller',
    sellerRef: 'PC-RSL-101'
  }
];

/**
 * Role-based AuthService.
 * Swap signIn/signOut with Firebase Auth (signInWithEmailAndPassword + Custom Claims)
 * when `environment.useFirebaseBackend` is enabled.
 */
@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly router = inject(Router);
  private readonly store = inject(StudioStoreService);

  readonly session = signal<UserSession | null>(this.loadSession());
  readonly isLoggedIn = computed(() => this.session() !== null);
  readonly role = computed<UserRole | null>(() => this.session()?.role ?? null);

  private loadSession(): UserSession | null {
    try {
      const raw = localStorage.getItem(SESSION_KEY);
      return raw ? (JSON.parse(raw) as UserSession) : null;
    } catch {
      return null;
    }
  }

  login(identifier: string, password: string): { ok: boolean; error?: string; user?: UserSession } {
    const cleanId = identifier.trim().toLowerCase();
    const cleanPw = password.trim();

    // 1. Seeded demo accounts (individual per-user accounts, never shared passwords)
    const demo = DEMO_ACCOUNTS.find(
      (a) =>
        (a.identifier.toLowerCase() === cleanId || a.email.toLowerCase() === cleanId) &&
        a.password === cleanPw
    );
    if (demo) {
      if (demo.role === 'reseller' && demo.sellerRef) {
        const r = this.store.resellers().find((x) => x.sellerRef === demo.sellerRef);
        if (r?.deleted) {
          return { ok: false, error: 'This reseller account has been disabled by Admin.' };
        }
      }
      const user: UserSession = {
        uid: demo.uid,
        email: demo.email,
        displayName: demo.displayName,
        role: demo.role,
        sellerRef: demo.sellerRef
      };
      this.persist(user);
      return { ok: true, user };
    }

    // 2. Dynamically created/approved reseller credentials
    const dyn = this.store.getDynamicResellerCreds();
    const key = identifier.trim().toUpperCase();
    if (dyn[key] && dyn[key].password === cleanPw) {
      const r = this.store.resellers().find((x) => x.sellerRef.toUpperCase() === key);
      if (r?.deleted) {
        return { ok: false, error: 'This reseller account has been disabled by Admin.' };
      }
      const user: UserSession = {
        uid: `uid-${key.toLowerCase()}`,
        email: dyn[key].email,
        displayName: dyn[key].name,
        role: 'reseller',
        sellerRef: key
      };
      this.persist(user);
      return { ok: true, user };
    }

    return { ok: false, error: 'Invalid credentials. Try one of the quick demo logins below.' };
  }

  logout(): void {
    this.session.set(null);
    localStorage.removeItem(SESSION_KEY);
    void this.router.navigate(['/']);
  }

  getHomeRouteForRole(role: UserRole): string {
    switch (role) {
      case 'admin':
        return '/admin';
      case 'staff':
        return '/staff';
      case 'reseller':
        return '/partner';
    }
  }

  private persist(user: UserSession): void {
    this.session.set(user);
    localStorage.setItem(SESSION_KEY, JSON.stringify(user));
  }
}
