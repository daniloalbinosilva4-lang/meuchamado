import React from 'react';
import { AuthProvider, useAuth } from './context/AuthContext.js';
import { RoleViewProvider } from './context/RoleViewContext.js';
import { RootNavigator } from './navigation/RootNavigator.js';
import { isLeaderRole } from './utils/rbac.js';

export const AppContent: React.FC = () => {
  const { activeChurch } = useAuth();
  const isLeader = isLeaderRole(activeChurch?.role);
  return React.createElement(
    RoleViewProvider,
    {
      key: `role_view_${activeChurch?.id || 'none'}_${activeChurch?.role || 'none'}`,
      userRole: activeChurch?.role || null,
      initialMode: isLeader ? 'leader' : 'member',
    },
    React.createElement(RootNavigator, null)
  );
};

export const App: React.FC = () => {
  return React.createElement(
    AuthProvider,
    null,
    React.createElement(AppContent, null)
  );
};

// Safe root registration for Expo Go and EAS native build
try {
  const expoModule = 'expo';
  const { registerRootComponent } = require(expoModule);
  if (typeof registerRootComponent === 'function') {
    registerRootComponent(App);
  }
} catch {
  // Headless test or non-expo runner
}

export default App;
