import { Tabs } from 'expo-router/js-tabs';

import { FloatingTabBar } from '@/components/floating-tab-bar';
import { Brand } from '@/constants/brand';
import { useDesktop } from '@/lib/layout';

// Home, Chats (with Calls inside), Communities and Profile share one floating bar, so it stays put while the screens change.
export default function TabsLayout() {
  const desktop = useDesktop();
  return (
    <Tabs
      tabBar={(props) => <FloatingTabBar {...props} />}
      screenOptions={{ headerShown: false, tabBarPosition: desktop ? 'left' : 'bottom', sceneStyle: { backgroundColor: Brand.black } }}>
      <Tabs.Screen name="index" options={{ title: 'Home' }} />
      <Tabs.Screen name="chats" options={{ title: 'Chats' }} />
      <Tabs.Screen name="communities" options={{ title: 'Communities' }} />
      <Tabs.Screen name="search" options={{ title: 'Search' }} />
      <Tabs.Screen name="profile" options={{ title: 'Profile' }} />
    </Tabs>
  );
}
