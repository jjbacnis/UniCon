/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Defines presentation navigation, independent of authentication or server permissions.
 */

import { Bell, CircleHelp, House, LogIn, MessageCircle, Settings, UserRound } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

export type ShellVariant = 'guest' | 'student';
export type NavigationItem = { label: string; to: string; icon: LucideIcon };

export function appPath(basePath: string, path: string) {
  return `${basePath}/${path}`;
}

export function navigationItems(variant: ShellVariant, basePath: string): NavigationItem[] {
  const home = { label: 'Home', to: appPath(basePath, 'feed'), icon: House };
  return variant === 'student'
    ? [
        home,
        { label: 'Notifications', to: appPath(basePath, 'notifications'), icon: Bell },
        { label: 'Messages', to: appPath(basePath, 'messages'), icon: MessageCircle },
        { label: 'Profile', to: appPath(basePath, 'profile'), icon: UserRound },
      ]
    : [home, { label: 'Join Unicon', to: appPath(basePath, 'auth'), icon: LogIn }];
}

export function secondaryNavigation(variant: ShellVariant, basePath: string): NavigationItem[] {
  return [
    ...(variant === 'student'
      ? [{ label: 'Settings and Privacy', to: appPath(basePath, 'settings'), icon: Settings }]
      : []),
    { label: 'About Unicon', to: appPath(basePath, 'about'), icon: CircleHelp },
  ];
}
