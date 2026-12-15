import { StyleSheet, View } from "react-native";
import { Text } from "../../src/ui/fonts/Text";

import { useAppSettings } from "../../src/features/settings/SettingsContext";
import { GroupedSection } from "../../src/ui/ios/GroupedSection";
import { Screen } from "../../src/ui/ios/Screen";
import { PAGE_INSET, type } from "../../src/ui/ios/typography";

const SECTIONS = [
  {
    header: "プライバシーポリシー（要約）",
    items: [
      "このアプリは、名前やメールアドレスなどの個人情報を集めていません。",
      "設定やダウンロードした曲のデータは、お使いの端末の中にだけ保存されます。",
      "くわしい内容は、あとで追記します。",
    ],
  },
  {
    header: "著作権・利用上の注意（要約）",
    items: [
      "歌詞・楽譜・音源などの権利は、それぞれの権利者にあります。",
      "個人で楽しむためのアプリです。無断での転載や再配布はしないでください。",
      "くわしい条件は、あとで追記します。",
    ],
  },
] as const;

function Bullets({ items }: { items: readonly string[] }) {
  const { palette } = useAppSettings();
  return (
    <View style={styles.card}>
      {items.map((item) => (
        <View key={item} style={styles.bulletRow}>
          <Text style={[styles.bullet, { color: palette.textSecondary }]}>・</Text>
          <Text style={[styles.body, { color: palette.textPrimary }]}>{item}</Text>
        </View>
      ))}
    </View>
  );
}

export default function LegalScreen() {
  const { palette } = useAppSettings();

  return (
    <Screen title="法務情報" showBack>
      <GroupedSection footer="ここに表示している内容は下書きです。正式な内容ができしだい差し替えます。">
        <View style={styles.card}>
          <Text style={[styles.body, { color: palette.textPrimary }]}>
            このアプリでの個人情報の扱いと、歌詞・楽譜・音源を使うときの注意をまとめています。
          </Text>
        </View>
      </GroupedSection>

      {SECTIONS.map((section) => (
        <GroupedSection key={section.header} header={section.header}>
          <Bullets items={section.items} />
        </GroupedSection>
      ))}
    </Screen>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: 10,
    paddingHorizontal: PAGE_INSET,
    paddingVertical: 14,
  },
  bulletRow: {
    flexDirection: "row",
  },
  bullet: {
    ...type.body,
    lineHeight: 26,
    width: 18,
  },
  body: {
    ...type.body,
    flex: 1,
    lineHeight: 26,
  },
});
