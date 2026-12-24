import { Tabs } from 'expo-router/js-tabs';

import { FloatingTabBar } from '@/components/floating-tab-bar';
import { Backdrop } from '@/components/backdrop';
import { TabSwipe } from '@/components/tab-swipe';
import { Brand } from '@/constants/brand';

// Home, Reels, Chats (with Calls inside), Communities, Search and Profile share one floating bar, so it stays put while the screens change.
export default function TabsLayout() {
  return (
    <Tabs
      tabBar={(props) => <FloatingTabBar {...props} />}
      screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: Brand.base } }}
      // Swiping sideways goes to the page next to this one, in the order of the bar.
      screenLayout={({ children, route }) => <Backdrop><TabSwipe page={route.name}>{children}</TabSwipe></Backdrop>}>
      <Tabs.Screen name="index" options={{ title: 'Home' }} />
      <Tabs.Screen name="reels" options={{ title: 'Reels' }} />
      <Tabs.Screen name="chats" options={{ title: 'Chats' }} />
      <Tabs.Screen name="communities" options={{ title: 'Communities' }} />
      <Tabs.Screen name="search" options={{ title: 'Search' }} />
      <Tabs.Screen name="profile" options={{ title: 'Profile' }} />
    </Tabs>
  );
}
