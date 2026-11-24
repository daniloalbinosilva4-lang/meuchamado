import React, { createContext, useContext } from 'react';
import { ChurchRole, ViewMode } from '../types/auth.js';
import { canSwitchToLeaderView, resolveAllowedViewMode } from '../utils/rbac.js';
import { safeUseEffect, safeUseState } from '../utils/state.js';

export interface RoleViewContextValue {
  currentView: ViewMode;
  canSwitch: boolean;
  activeRole: ChurchRole | null;
  toggleView: () => void;
  setView: (mode: ViewMode) => void;
}

const RoleViewContext = createContext<RoleViewContextValue | undefined>(undefined);

export interface RoleViewProviderProps {
  userRole?: ChurchRole | null;
  initialMode?: ViewMode;
  children?: React.ReactNode;
}

export const RoleViewProvider: React.FC<RoleViewProviderProps> = ({
  userRole = null,
  initialMode = 'member',
  children,
}) => {
  const canSwitch = canSwitchToLeaderView(userRole);
  const [currentView, setCurrentView] = safeUseState<ViewMode>(
    resolveAllowedViewMode(initialMode, userRole)
  );

  safeUseEffect(() => {
    // If the active role changes and no longer has leadership privilege, enforce member mode
    if (!canSwitchToLeaderView(userRole) && currentView === 'leader') {
      setCurrentView('member');
    }
  }, [userRole, currentView]);

  const toggleView = () => {
    if (!canSwitch) return;
    setCurrentView((prev) => (prev === 'member' ? 'leader' : 'member'));
  };

  const setView = (mode: ViewMode) => {
    setCurrentView(resolveAllowedViewMode(mode, userRole));
  };

  return React.createElement(
    RoleViewContext.Provider,
    {
      value: {
        currentView,
        canSwitch,
        activeRole: userRole || null,
        toggleView,
        setView,
      },
    },
    children
  );
};

export function useRoleView(): RoleViewContextValue {
  const context = useContext(RoleViewContext);
  if (!context) {
    throw new Error('useRoleView must be used within a RoleViewProvider');
  }
  return context;
}
