import { MaterialCommunityIcons } from '@expo/vector-icons';
import { router, Tabs } from 'expo-router';
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useAppTheme } from '@/theme/ThemeContext';

interface TabPillIconProps {
  focused: boolean;
  iconFocused: React.ComponentProps<typeof MaterialCommunityIcons>['name'];
  iconUnfocused: React.ComponentProps<typeof MaterialCommunityIcons>['name'];
  label: string;
}

function TabPillIcon({ focused, iconFocused, iconUnfocused, label }: TabPillIconProps) {
  const { colors } = useAppTheme();
  return (
    <View style={styles.tabItem}>
      <View
        style={[
          styles.pill,
          focused && {
            backgroundColor: colors.primaryContainer,
            borderColor: colors.primary + '55',
            borderWidth: 1,
          },
        ]}
      >
        <MaterialCommunityIcons
          name={focused ? iconFocused : iconUnfocused}
          size={22}
          color={focused ? colors.primary : colors.textMuted}
        />
      </View>
      <Text
        numberOfLines={1}
        style={[
          styles.label,
          {
            color: focused ? colors.primary : colors.textMuted,
            fontWeight: focused ? '800' : '600',
          },
        ]}
      >
        {label}
      </Text>
    </View>
  );
}

/**
 * Botón Central Destacado (walk-trigger):
 * FAB circular (#FF763B) sobresaliendo levemente de la barra inferior,
 * con ícono de huella blanca en el centro y líneas de velocidad punteadas hacia la izquierda.
 */
function WalkTriggerFabIcon({ focused }: { focused: boolean }) {
  const { colors } = useAppTheme();
  return (
    <View style={styles.centerTabItem}>
      <View
        style={[
          styles.centerFab,
          {
            backgroundColor: '#FF763B',
            borderColor: colors.tabBarBg,
            shadowColor: '#FF763B',
          },
        ]}
      >
        <View style={styles.fabGraphicRow}>
          {/* Líneas de velocidad punteadas hacia la izquierda simulando movimiento */}
          <View style={styles.speedLinesCol}>
            <View style={styles.speedLineRow}>
              <View style={[styles.speedDot, { width: 3 }]} />
              <View style={[styles.speedDash, { width: 6 }]} />
            </View>
            <View style={[styles.speedLineRow, { marginLeft: -3 }]}>
              <View style={[styles.speedDot, { width: 2.5 }]} />
              <View style={[styles.speedDash, { width: 8 }]} />
            </View>
            <View style={styles.speedLineRow}>
              <View style={[styles.speedDot, { width: 3 }]} />
              <View style={[styles.speedDash, { width: 5 }]} />
            </View>
          </View>
          <MaterialCommunityIcons name="paw" size={24} color="#FFFFFF" />
        </View>
      </View>
      <Text
        numberOfLines={1}
        style={[
          styles.label,
          {
            color: focused ? '#FF763B' : colors.textMuted,
            fontWeight: '800',
            marginTop: 3,
          },
        ]}
      >
        Paseo
      </Text>
    </View>
  );
}

export default function TabsLayout() {
  const { colors } = useAppTheme();
  const insets = useSafeAreaInsets();

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarShowLabel: false,
        tabBarStyle: {
          backgroundColor: colors.tabBarBg,
          borderTopColor: colors.border,
          borderTopWidth: 1,
          height: 68 + insets.bottom,
          paddingTop: 6,
          paddingBottom: Math.max(8, insets.bottom),
        },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: 'Inicio',
          tabBarIcon: ({ focused }) => (
            <TabPillIcon
              focused={focused}
              iconFocused="home"
              iconUnfocused="home-outline"
              label="Inicio"
            />
          ),
        }}
      />
      <Tabs.Screen
        name="map"
        options={{
          title: 'Mapa',
          tabBarIcon: ({ focused }) => (
            <TabPillIcon
              focused={focused}
              iconFocused="compass"
              iconUnfocused="compass-outline"
              label="Mapa"
            />
          ),
        }}
      />
      <Tabs.Screen
        name="walk-trigger"
        options={{
          title: 'Paseo',
          tabBarIcon: ({ focused }) => <WalkTriggerFabIcon focused={focused} />,
          tabBarButton: (props) => (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Iniciar o ver Paseo en Vivo"
              onPress={() => router.push('/walk/live')}
              style={[props.style, styles.fabTabButton]}
            >
              <WalkTriggerFabIcon focused={false} />
            </Pressable>
          ),
        }}
      />
      <Tabs.Screen
        name="paseo"
        options={{
          href: null,
        }}
      />
      <Tabs.Screen
        name="profile"
        options={{
          title: 'Perfil',
          tabBarIcon: ({ focused }) => (
            <TabPillIcon
              focused={focused}
              iconFocused="account-circle"
              iconUnfocused="account-circle-outline"
              label="Perfil"
            />
          ),
        }}
      />
      <Tabs.Screen
        name="settings"
        options={{
          title: 'Ajustes',
          tabBarIcon: ({ focused }) => (
            <TabPillIcon
              focused={focused}
              iconFocused="cog"
              iconUnfocused="cog-outline"
              label="Ajustes"
            />
          ),
        }}
      />
    </Tabs>
  );
}

const styles = StyleSheet.create({
  tabItem: {
    alignItems: 'center',
    justifyContent: 'center',
    minWidth: 64,
  },
  fabTabButton: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  centerTabItem: {
    alignItems: 'center',
    justifyContent: 'center',
    minWidth: 68,
    marginTop: -18,
  },
  centerFab: {
    width: 56,
    height: 56,
    borderRadius: 28,
    borderWidth: 3,
    alignItems: 'center',
    justifyContent: 'center',
    shadowOpacity: 0.45,
    shadowRadius: 10,
    elevation: 8,
  },
  fabGraphicRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
    marginLeft: -2,
  },
  speedLinesCol: {
    justifyContent: 'center',
    gap: 3,
  },
  speedLineRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  speedDot: {
    height: 2,
    borderRadius: 1,
    backgroundColor: 'rgba(255,255,255,0.85)',
  },
  speedDash: {
    height: 2,
    borderRadius: 1,
    backgroundColor: '#FFFFFF',
  },
  pill: {
    width: 52,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 3,
  },
  label: {
    fontSize: 10,
    letterSpacing: 0.2,
  },
});
