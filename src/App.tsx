import { PAGE_MANIFEST } from '../packages/shared-contracts/src/index';
import { AndroidCompanionPanel } from './components/AndroidCompanionPanel';
import { DesktopShell } from './components/DesktopShell';
import { AIAssistantPage } from './pages/AIAssistantPage';
import { AutomationStudioPage } from './pages/AutomationStudioPage';
import { DashboardPage } from './pages/DashboardPage';
import { DesktopControlPage } from './pages/DesktopControlPage';
import { GestureStudioPage } from './pages/GestureStudioPage';
import { LiveCameraPage } from './pages/LiveCameraPage';
import { MemoryPage } from './pages/MemoryPage';
import { ModuleGatePage } from './pages/ModuleGatePage';
import { RemoteAccessPage } from './pages/RemoteAccessPage';
import { ScreenIntelligencePage } from './pages/ScreenIntelligencePage';
import { SecurityCenterPage } from './pages/SecurityCenterPage';
import { SettingsPage } from './pages/SettingsPage';
import { TerminalControlPage } from './pages/TerminalControlPage';
import { JarvisProvider, useJarvis } from './state/JarvisContext';

function JarvisRouter() {
  const { activePage } = useJarvis();

  if (activePage === 'dashboard') {
    return <DashboardPage />;
  }
  if (activePage === 'ai-assistant') {
    return <AIAssistantPage />;
  }
  if (activePage === 'live-camera') {
    return <LiveCameraPage />;
  }
  if (activePage === 'gesture-studio') {
    return <GestureStudioPage />;
  }
  if (activePage === 'desktop-control') {
    return <DesktopControlPage />;
  }
  if (activePage === 'screen-intelligence') {
    return <ScreenIntelligencePage />;
  }
  if (activePage === 'automation-studio') {
    return <AutomationStudioPage />;
  }
  if (activePage === 'terminal-control') {
    return <TerminalControlPage />;
  }
  if (activePage === 'remote-access') {
    return <RemoteAccessPage />;
  }
  if (activePage === 'memory') {
    return <MemoryPage />;
  }
  if (activePage === 'security-center') {
    return <SecurityCenterPage />;
  }
  if (activePage === 'settings') {
    return <SettingsPage />;
  }

  const item = PAGE_MANIFEST.find((p) => p.id === activePage) ?? PAGE_MANIFEST[0]!;
  return <ModuleGatePage item={item} />;
}

function AppContent() {
  const { mobileCompanionMode } = useJarvis();
  if (mobileCompanionMode) {
    return <AndroidCompanionPanel standalone />;
  }
  return (
    <DesktopShell>
      <JarvisRouter />
    </DesktopShell>
  );
}

export default function App() {
  return (
    <JarvisProvider>
      <AppContent />
    </JarvisProvider>
  );
}
