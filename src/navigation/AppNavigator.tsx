import React, { useEffect } from 'react';
import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { Text, Platform } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useSelector, useDispatch } from 'react-redux';
import { RootState, AppDispatch } from '../store';
import { refreshSession } from '../store/slices/authSlice';
import { fcmService } from '../services/fcmService';
import { COLORS } from '../constants';
import { useLanguage } from '../i18n';

import LoginScreen from '../screens/auth/LoginScreen';

import DashboardScreen from '../screens/DashboardScreen';
import CounterSaleScreen from '../screens/CounterSaleScreen';
import InvoiceListScreen from '../screens/InvoiceListScreen';
import InvoiceDetailScreen from '../screens/InvoiceDetailScreen';
import ProductCatalogScreen from '../screens/ProductCatalogScreen';
import AnalyticsScreen from '../screens/AnalyticsScreen';
import PnLReportScreen from '../screens/PnLReportScreen';
import InventoryManagementScreen from '../screens/InventoryManagementScreen';
import ExpenseTrackerScreen from '../screens/ExpenseTrackerScreen';
import WastageLogScreen from '../screens/WastageLogScreen';
import EmployeesScreen from '../screens/EmployeesScreen';
import AttendanceScreen from '../screens/AttendanceScreen';
import PayrollScreen from '../screens/PayrollScreen';
import ShopManagementScreen from '../screens/ShopManagementScreen';
import NotificationsScreen from '../screens/NotificationsScreen';
import PurchasesScreen from '../screens/PurchasesScreen';
import DayCloseScreen from '../screens/DayCloseScreen';
import CustomerLedgerScreen from '../screens/CustomerLedgerScreen';
import CustomerBillsScreen from '../screens/CustomerBillsScreen';
import GstReturnScreen from '../screens/GstReturnScreen';
import ReorderListScreen from '../screens/ReorderListScreen';
import SettingsScreen from '../screens/SettingsScreen';

const Stack = createNativeStackNavigator();
const Tab = createBottomTabNavigator();

function TabIcon({ icon, focused }: { icon: string; focused: boolean }) {
  return <Text style={{ fontSize: 22, opacity: focused ? 1 : 0.45 }}>{icon}</Text>;
}

function useTabBarScreenOptions() {
  const insets = useSafeAreaInsets();
  const bottomPad = Platform.OS === 'android' ? Math.max(insets.bottom, 0) + 10 : 8;
  return {
    tabBarStyle: {
      backgroundColor: COLORS.white,
      borderTopWidth: 1,
      borderTopColor: COLORS.borderLight,
      height: 56 + bottomPad,
      paddingBottom: bottomPad,
      paddingTop: 4,
    },
    tabBarActiveTintColor: COLORS.primary,
    tabBarInactiveTintColor: COLORS.muted,
    headerShown: false,
  };
}

const headerOpts = { headerShown: true, headerTintColor: COLORS.primary, headerBackTitle: '' };

// ─── Tabs ─────────────────────────────────────────────────────────────────────
// One set of tabs. Everyone who signs in has the same access, so there is no
// second navigator to keep in step with this one.
function MainTabs() {
  const { t } = useLanguage();
  const tabBarScreenOptions = useTabBarScreenOptions();
  return (
    <Tab.Navigator screenOptions={tabBarScreenOptions}>
      <Tab.Screen
        name="Dashboard"
        component={DashboardScreen}
        options={{ title: t('tabDashboard'), tabBarIcon: ({ focused }) => <TabIcon icon="📊" focused={focused} /> }}
      />
      <Tab.Screen
        name="CounterSale"
        component={CounterSaleScreen}
        options={{ title: t('tabSell'), tabBarIcon: ({ focused }) => <TabIcon icon="🧾" focused={focused} /> }}
      />
      <Tab.Screen
        name="InvoiceList"
        component={InvoiceListScreen}
        options={{ title: t('tabBills'), tabBarIcon: ({ focused }) => <TabIcon icon="📒" focused={focused} /> }}
      />
      <Tab.Screen
        name="ProductCatalog"
        component={ProductCatalogScreen}
        options={{ title: t('tabCatalogue'), tabBarIcon: ({ focused }) => <TabIcon icon="🔩" focused={focused} /> }}
      />
      <Tab.Screen
        name="Settings"
        component={SettingsScreen}
        options={{ title: t('tabSettings'), tabBarIcon: ({ focused }) => <TabIcon icon="⚙️" focused={focused} /> }}
      />
    </Tab.Navigator>
  );
}

function AuthStack() {
  return (
    <Stack.Navigator screenOptions={{ headerShown: false }}>
      <Stack.Screen name="Login" component={LoginScreen} />
    </Stack.Navigator>
  );
}

function MainStack() {
  const { t } = useLanguage();
  return (
    <Stack.Navigator screenOptions={{ headerShown: false }}>
      <Stack.Screen name="MainTabs" component={MainTabs} />
      <Stack.Screen name="InvoiceDetail" component={InvoiceDetailScreen} />
      <Stack.Screen name="Analytics" component={AnalyticsScreen} options={{ ...headerOpts, title: t('screenAnalytics') }} />
      <Stack.Screen name="PnLReport" component={PnLReportScreen} options={{ ...headerOpts, title: t('screenPnL') }} />
      <Stack.Screen name="InventoryManagement" component={InventoryManagementScreen} options={{ ...headerOpts, title: t('screenInventory') }} />
      <Stack.Screen name="ExpenseTracker" component={ExpenseTrackerScreen} options={{ ...headerOpts, title: t('screenExpenses') }} />
      <Stack.Screen name="WastageLog" component={WastageLogScreen} options={{ ...headerOpts, title: t('screenWastage') }} />
      <Stack.Screen name="Employees" component={EmployeesScreen} options={{ ...headerOpts, title: t('screenEmployees') }} />
      <Stack.Screen name="Attendance" component={AttendanceScreen} options={{ ...headerOpts, title: t('screenAttendance') }} />
      <Stack.Screen name="Payroll" component={PayrollScreen} options={{ ...headerOpts, title: t('screenPayroll') }} />
      <Stack.Screen name="ShopManagement" component={ShopManagementScreen} options={{ ...headerOpts, title: t('screenShopDetails') }} />
      <Stack.Screen name="Notifications" component={NotificationsScreen} options={{ ...headerOpts, title: t('screenNotifications') }} />
      <Stack.Screen name="Purchases" component={PurchasesScreen} />
      <Stack.Screen name="DayClose" component={DayCloseScreen} />
      <Stack.Screen name="CustomerLedger" component={CustomerLedgerScreen} />
      <Stack.Screen name="CustomerBills" component={CustomerBillsScreen} />
      <Stack.Screen name="GstReturn" component={GstReturnScreen} />
      <Stack.Screen name="ReorderList" component={ReorderListScreen} />
    </Stack.Navigator>
  );
}

// ─── Root Navigator ───────────────────────────────────────────────────────────
export default function AppNavigator() {
  const { isAuthenticated } = useSelector((s: RootState) => s.auth);
  const dispatch = useDispatch<AppDispatch>();

  useEffect(() => {
    dispatch(refreshSession());
  }, [dispatch]);

  useEffect(() => {
    if (isAuthenticated) {
      fcmService.registerToken().catch(() => {});
    }
  }, [isAuthenticated]);

  return (
    <NavigationContainer>
      {isAuthenticated ? <MainStack /> : <AuthStack />}
    </NavigationContainer>
  );
}
