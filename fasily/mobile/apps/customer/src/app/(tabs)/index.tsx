import { Image, View } from "react-native";
import { router } from "expo-router";
import { Appear, Button, Logo, Screen, SeamTimeline, T, color, radius } from "@fasily/ui";
import { useSession } from "@fasily/api";

const HOW = [
  { title: "اختر متجرك وقماشك", body: "متاجر تفصيل راجعنا سجلاتها وحساباتها قبل أن تظهر لك.", at: "" },
  { title: "خذ مقاساتك", body: "بالكاميرا من بيتك، أو بزيارة مفصّل معتمد إلى بابك.", at: "" },
  { title: "يصلك ثوبك جاهزاً", body: "تتابع كل مرحلة من القص إلى التسليم.", at: "" },
];

export default function Home() {
  const { token } = useSession();
  return (
    <Screen edges={["top"]}>
      <Appear order={0}>
        <Logo />
      </Appear>
      <Appear order={1} style={{ gap: 12, marginTop: 8 }}>
        <T variant="display">ثوبك على مقاسك،{"\n"}من أول قياس إلى آخر غرزة.</T>
        <T tone={color.thread}>تصفّح متاجر التفصيل المعتمدة بلا تسجيل. الحساب يلزمك عند الطلب فقط.</T>
      </Appear>
      <Appear order={2}>
        <View style={{ borderRadius: radius.card, overflow: "hidden", backgroundColor: color.linen }}>
          <Image source={require("../../../assets/home-cuff.jpg")} style={{ width: "100%", aspectRatio: 720 / 827 }} resizeMode="cover" accessibilityLabel="كمّ ثوب أبيض مفصّل" />
          <View style={{ position: "absolute", bottom: 14, right: 14, paddingHorizontal: 12, paddingVertical: 5, borderRadius: radius.pill, backgroundColor: color.paper }}>
            <T variant="small" tone={color.ink}>كبك مفصّل على المقاس</T>
          </View>
        </View>
      </Appear>
      <Appear order={3} style={{ gap: 10 }}>
        <Button label="تصفّح المتاجر" size="lg" block onPress={() => router.navigate("/stores")} />
        {token ? null : <Button label="إنشاء حساب" variant="secondary" size="lg" block onPress={() => router.navigate("/account")} />}
      </Appear>
      <Appear order={4} style={{ gap: 16, marginTop: 12, paddingTop: 20, borderTopWidth: 1, borderTopColor: color.seam }}>
        <T variant="head">كيف تعمل فَصْلِي</T>
        <SeamTimeline items={HOW} />
        <View style={{ backgroundColor: color.linen, borderRadius: 14, padding: 14 }}>
          <T variant="small">الطلب والقياس يفتحان في التحديث القادم. المتاجر المعتمدة متاحة للتصفّح الآن.</T>
        </View>
      </Appear>
    </Screen>
  );
}
