import { Tabs } from "expo-router";
import { Icon, color, font, type IconName } from "@fasily/ui";

const tab = (title: string, icon: IconName) => ({
  title,
  tabBarIcon: ({ focused }: { focused: boolean }) => <Icon name={icon} tone={focused ? color.ink : color.chalk} strokeWidth={focused ? 2.2 : 1.8} />,
});

export default function TabsLayout() {
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: color.ink,
        tabBarInactiveTintColor: color.chalk,
        tabBarLabelStyle: { fontFamily: font.bodySemi, fontSize: 12 },
        tabBarStyle: { borderTopColor: color.seam, backgroundColor: color.paper, height: 64, paddingTop: 6 },
        animation: "shift",
      }}
    >
      <Tabs.Screen name="index" options={tab("الرئيسية", "home")} />
      <Tabs.Screen name="stores" options={tab("المتاجر", "store")} />
      <Tabs.Screen name="account" options={tab("حسابي", "user")} />
    </Tabs>
  );
}
