import Ionicons from '@expo/vector-icons/Ionicons';
import { router, useGlobalSearchParams, usePathname, type Href } from 'expo-router';
import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { Avatar } from '@/components/avatar';
import { Pressable } from '@/components/pressable';
import { ReelsIcon } from '@/components/reels-icon';
import { Brand, ink, themed } from '@/constants/brand';
import { useDesktop } from '@/lib/layout';
import { tapHere } from '@/lib/page-top';
import { sectionOf, type Section } from '@/lib/sections';
import { useSession } from '@/lib/session';
import { badgeText, useUnread } from '@/lib/unread';

const ITEMS: { name: Section; label: string; icon: 'home' | 'film' | 'chatbubbles' | 'people' | 'search' | 'person-circle'; href: Href }[] = [
  { name: 'index', label: 'Home', icon: 'home', href: '/' },
  { name: 'reels', label: 'Reels', icon: 'film', href: '/reels' },
  { name: 'chats', label: 'Chats', icon: 'chatbubbles', href: '/chats' },
  { name: 'communities', label: 'Communities', icon: 'people', href: '/communities' },
  { name: 'search', label: 'Search', icon: 'search', href: '/search' },
  { name: 'profile', label: 'Profile', icon: 'person-circle', href: '/profile' },
];
const ITEM = 60;
/** How much the item under the arrow grows, and how far (in pixels) the effect reaches to its neighbours. */
const GROW = 0.35;
const REACH = 56;

const calm = () => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/**
 * The website's menu on wide screens: a floating bar of glass on the left of every page. Items grow under the arrow and
 * their neighbours a little less, like the Mac Dock.
 */
export function SideMenu() {
  const desktop = useDesktop();
  const path = usePathname();
  const { community, group } = useGlobalSearchParams<{ community?: string; group?: string }>();
  const { profile } = useSession();
  const unread = useUnread();
  const [arrow, setArrow] = useState<number>();
  const [still, setStill] = useState(false);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setStill(calm());
  }, []);
  // A call and the photo viewer use the whole screen.
  if (!desktop || !profile || path.startsWith('/call/') || path.startsWith('/post/')) return null;
  const here = sectionOf(path, community === '1' && group !== '1');
  const badges: Partial<Record<Section, number>> = { chats: unread.messages + unread.missedCalls, communities: unread.communities };
  const track = {
    onMouseMove: (event: { clientY: number; currentTarget: { getBoundingClientRect: () => { top: number } } }) => setArrow(event.clientY - event.currentTarget.getBoundingClientRect().top),
    onMouseLeave: () => setArrow(undefined),
  } as object;
  return (
    <View pointerEvents="box-none" style={styles.place}>
      <View style={styles.glass} accessibilityRole="tablist" accessibilityLabel="Main menu">
        <View style={styles.beads} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          {[5, 7, 9, 7, 5].map((size, index) => (
            <View key={index} style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: Brand.saffron, opacity: 0.45 + index * 0.1 }} />
          ))}
        </View>
        <View {...track}>
          {ITEMS.map((item, index) => {
            const on = item.name === here;
            const color = on ? Brand.accent : Brand.text;
            const count = badges[item.name] ?? 0;
            const away = arrow === undefined || still ? Infinity : arrow - (index + 0.5) * ITEM;
            const scale = 1 + GROW * Math.exp(-(away * away) / (2 * REACH * REACH * 0.5));
            return (
              <Pressable
                key={item.name}
                accessibilityRole="tab"
                aria-selected={on}
                accessibilityLabel={count > 0 ? `${item.label}, ${count} unread` : item.label}
                style={styles.item}
                // Goes back to the menu page if it is already open underneath, instead of piling up copies.
                onPress={() => (path === item.href ? tapHere() : router.dismissTo(item.href))}>
                {on ? <View style={styles.on} /> : null}
                <View style={[styles.grow, { transform: [{ scale }] }]}>
                  <View>
                    {item.name === 'profile' ? (
                      <View style={[styles.photo, on && styles.photoOn]}>
                        <Avatar path={profile.avatar_path} name={profile.display_name} size={28} circle />
                      </View>
                    ) : item.name === 'reels' ? (
                      <ReelsIcon size={27} color={color} filled={on} />
                    ) : (
                      <Ionicons name={on ? item.icon : `${item.icon}-outline`} size={27} color={color} />
                    )}
                    {count > 0 ? (
                      <View style={styles.badge} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
                        <Text style={styles.badgeText}>{badgeText(count)}</Text>
                      </View>
                    ) : null}
                  </View>
                </View>
              </Pressable>
            );
          })}
        </View>
      </View>
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  place: { position: 'absolute', left: 14, top: 0, bottom: 0, justifyContent: 'center' },
  glass: {
    width: 68,
    alignItems: 'center',
    paddingTop: 16,
    paddingBottom: 8,
    borderRadius: 30,
    borderWidth: 1,
    borderColor: Brand.scheme === 'dark' ? 'rgba(255,255,255,0.18)' : 'rgba(255,255,255,0.75)',
    backgroundColor: Brand.scheme === 'dark' ? 'rgba(24,24,28,0.42)' : 'rgba(255,255,255,0.50)',
    ...({
      backdropFilter: 'blur(26px) saturate(1.7)',
      WebkitBackdropFilter: 'blur(26px) saturate(1.7)',
      backgroundImage: 'linear-gradient(160deg, rgba(255,255,255,0.20), rgba(255,255,255,0.04) 38%, rgba(255,255,255,0.02) 70%, rgba(255,255,255,0.10))',
      boxShadow: `0 18px 44px ${Brand.scheme === 'dark' ? 'rgba(0,0,0,0.5)' : 'rgba(40,30,60,0.22)'}, inset 0 1px 0 rgba(255,255,255,0.28), inset 0 -1px 0 rgba(255,255,255,0.08)`,
    } as object),
  },
  beads: { flexDirection: 'row', alignItems: 'center', gap: 3, height: 16, marginBottom: 8 },
  item: { width: 60, height: ITEM, alignItems: 'center', justifyContent: 'center' },
  on: { ...StyleSheet.absoluteFill, margin: 2, borderRadius: 20, backgroundColor: ink(Brand.scheme === 'dark' ? 0.13 : 0.09) },
  grow: { alignItems: 'center', gap: 4, ...({ transitionProperty: 'transform', transitionDuration: '120ms', transitionTimingFunction: 'ease-out' } as object) },
  photo: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: 'transparent' },
  photoOn: { borderColor: Brand.saffron },
  badge: { position: 'absolute', top: -6, right: -14, minWidth: 20, height: 20, borderRadius: 10, paddingHorizontal: 5, backgroundColor: Brand.green, alignItems: 'center', justifyContent: 'center' },
  badgeText: { color: Brand.onSaffron, fontSize: 12, fontWeight: '800' },
}));
