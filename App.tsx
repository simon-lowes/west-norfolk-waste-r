import React, { useEffect, useRef } from 'react';
import { Platform, Pressable, StyleSheet, Text } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { NavigationContainer } from '@react-navigation/native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { useFonts, Nunito_700Bold } from '@expo-google-fonts/nunito';
import * as SplashScreen from 'expo-splash-screen';
import {
  Home,
  Calendar,
  Search,
  MapPin,
  MoreHorizontal,
  ChevronLeft,
} from 'lucide-react-native';

import { ThemeProvider, useTheme, setFontsLoaded } from './src/theme';
import { DevModeProvider } from './src/context/DevModeContext';
import { PropertyProvider } from './src/context/PropertyContext';
import { DismissedAlertsProvider } from './src/context/DismissedAlertsContext';
import type { RootTabParamList, MoreStackParamList } from './src/types';
import {
  HomeScreen,
  FindBinDayScreen,
  WhatGoesWhereScreen,
  RecyclingCentresScreen,
  ServiceAlertsScreen,
  ReportIssueScreen,
  SettingsScreen,
} from './src/screens';
import { MoreScreen } from './src/screens/MoreScreen';

// Keep the splash screen visible while we fetch fonts
SplashScreen.preventAutoHideAsync().catch(() => {
  // Ignore errors - splash may already be hidden
});

// Show notifications when app is in foreground
if (Platform.OS !== 'web') {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const Notifications = require('expo-notifications');
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });
}

const Tab = createBottomTabNavigator<RootTabParamList>();
const Stack = createNativeStackNavigator<MoreStackParamList>();

const MORE_RESET_TIMEOUT_MS = 30_000;

// Stack navigator for More section
function MoreStack() {
  const { colors } = useTheme();

  return (
    <Stack.Navigator
      initialRouteName="MoreHome"
      screenOptions={({ navigation }) => ({
        headerShown: true,
        headerTitle: '',
        headerShadowVisible: false,
        headerStyle: {
          backgroundColor: colors.background,
        },
        headerTintColor: colors.primary,
        headerBackVisible: false,
        headerLeft: () => (
          <Pressable
            onPress={() => {
              if (navigation.canGoBack()) {
                navigation.goBack();
              } else {
                navigation.navigate('MoreHome');
              }
            }}
            accessibilityRole="button"
            accessibilityLabel="Go back"
            hitSlop={8}
            style={({ pressed }) => [
              styles.backButton,
              { opacity: pressed ? 0.6 : 1 },
            ]}
          >
            <ChevronLeft size={22} color={colors.primary} strokeWidth={2} />
            <Text style={[styles.backButtonText, { color: colors.primary }]}>
              Back
            </Text>
          </Pressable>
        ),
      })}
    >
      <Stack.Screen
        name="MoreHome"
        component={MoreScreen}
        options={{ headerShown: false }}
      />
      <Stack.Screen
        name="Settings"
        component={SettingsScreen}
        options={{ title: 'Settings' }}
      />
      <Stack.Screen
        name="Alerts"
        component={ServiceAlertsScreen}
        options={{ title: 'Service Alerts' }}
      />
      <Stack.Screen
        name="Report"
        component={ReportIssueScreen}
        options={{ title: 'Report an Issue' }}
      />
    </Stack.Navigator>
  );
}

function AppNavigator() {
  const { colors, layout, isDark } = useTheme();
  const moreResetTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (moreResetTimeoutRef.current) {
        clearTimeout(moreResetTimeoutRef.current);
        moreResetTimeoutRef.current = null;
      }
    };
  }, []);

  return (
    <NavigationContainer>
      <StatusBar style={isDark ? 'light' : 'dark'} />
      <Tab.Navigator
        screenOptions={{
          headerShown: false,
          tabBarStyle: {
            backgroundColor: colors.surface,
            borderTopColor: colors.border,
            borderTopWidth: 1,
            height: layout.tabBarHeight,
            paddingTop: layout.tabBarPadding,
            paddingBottom: 24,
          },
          tabBarActiveTintColor: colors.primary,
          tabBarInactiveTintColor: colors.textTertiary,
          tabBarLabelStyle: {
            fontSize: 11,
            fontWeight: '500',
            marginTop: 4,
          },
        }}
      >
        <Tab.Screen
          name="Home"
          component={HomeScreen}
          options={{
            tabBarIcon: ({ color, size }) => (
              <Home size={size} color={color} strokeWidth={2} />
            ),
          }}
        />
        <Tab.Screen
          name="Schedule"
          component={FindBinDayScreen}
          options={{
            tabBarLabel: 'Schedule',
            tabBarIcon: ({ color, size }) => (
              <Calendar size={size} color={color} strokeWidth={2} />
            ),
          }}
        />
        <Tab.Screen
          name="WhatGoesWhere"
          component={WhatGoesWhereScreen}
          options={{
            tabBarLabel: 'Search',
            tabBarIcon: ({ color, size }) => (
              <Search size={size} color={color} strokeWidth={2} />
            ),
          }}
        />
        <Tab.Screen
          name="Centres"
          component={RecyclingCentresScreen}
          options={{
            tabBarLabel: 'Centres',
            tabBarIcon: ({ color, size }) => (
              <MapPin size={size} color={color} strokeWidth={2} />
            ),
          }}
        />
        <Tab.Screen
          name="More"
          component={MoreStack}
          options={{
            tabBarLabel: 'More',
            tabBarIcon: ({ color, size }) => (
              <MoreHorizontal size={size} color={color} strokeWidth={2} />
            ),
          }}
          listeners={({ navigation }) => ({
            blur: () => {
              if (moreResetTimeoutRef.current) {
                clearTimeout(moreResetTimeoutRef.current);
              }
              moreResetTimeoutRef.current = setTimeout(() => {
                const state = navigation.getState();
                const routes = state.routes.map((route) =>
                  route.name === 'More'
                    ? { ...route, state: { routes: [{ name: 'MoreHome' }], index: 0 } }
                    : route
                );
                navigation.reset({ ...state, routes });
                moreResetTimeoutRef.current = null;
              }, MORE_RESET_TIMEOUT_MS);
            },
            focus: () => {
              if (moreResetTimeoutRef.current) {
                clearTimeout(moreResetTimeoutRef.current);
                moreResetTimeoutRef.current = null;
              }
            },
          })}
        />
      </Tab.Navigator>
    </NavigationContainer>
  );
}

export default function App() {
  const [fontsLoaded, fontError] = useFonts({
    Nunito_700Bold,
  });

  useEffect(() => {
    if (fontsLoaded || fontError) {
      setFontsLoaded(fontsLoaded && !fontError);
      SplashScreen.hideAsync().catch(() => {
        // Ignore errors - splash may already be hidden
      });
    }
  }, [fontsLoaded, fontError]);

  if (!fontsLoaded && !fontError) {
    return null;
  }

  return (
    <SafeAreaProvider>
      <DevModeProvider>
        <PropertyProvider>
          <DismissedAlertsProvider>
            <ThemeProvider>
              <AppNavigator />
            </ThemeProvider>
          </DismissedAlertsProvider>
        </PropertyProvider>
      </DevModeProvider>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  backButton: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 4,
    paddingRight: 8,
  },
  backButtonText: {
    fontSize: 16,
    fontWeight: '500',
    marginLeft: 2,
  },
});
