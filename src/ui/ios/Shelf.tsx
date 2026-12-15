import { ReactNode } from "react";
import { ScrollView, StyleSheet, View } from "react-native";

import { useAppSettings } from "../../features/settings/SettingsContext";
import { Text } from "../fonts/Text";
import { IconifyIcon } from "../icons/IconifyIcon";
import { Tappable } from "./Tappable";
import { MIN_TOUCH, PAGE_INSET, type } from "./typography";

type Props = {
  title: string;
  subtitle?: string;
  /** "すべて表示" target; shows a chevron button in the header. */
  onSeeAll?: () => void;
  seeAllTestID?: string;
  testID?: string;
  /** Item width + gap, so a flick stops on a card edge. */
  snapInterval?: number;
  children: ReactNode;
};

/** A horizontal row of cards with a bold header, like the shelves in music apps. */
export function Shelf({ title, subtitle, onSeeAll, seeAllTestID, testID, snapInterval, children }: Props) {
  const { palette } = useAppSettings();
  return (
    <View testID={testID} style={styles.root}>
      <View style={styles.header}>
        <View style={styles.headerTexts}>
          <Text accessibilityRole="header" style={[styles.title, { color: palette.textPrimary }]} numberOfLines={1}>
            {title}
          </Text>
          {subtitle ? (
            <Text style={[styles.subtitle, { color: palette.textSecondary }]} numberOfLines={1}>
              {subtitle}
            </Text>
          ) : null}
        </View>
        {onSeeAll ? (
          <Tappable testID={seeAllTestID} accessibilityLabel={`${title}をすべて表示`} style={styles.seeAll} onPress={onSeeAll}>
            <Text style={[styles.seeAllLabel, { color: palette.accent }]}>すべて表示</Text>
            <IconifyIcon name="chevronRight" size={14} color={palette.accent} />
          </Tappable>
        ) : null}
      </View>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        decelerationRate="fast"
        snapToInterval={snapInterval}
        snapToAlignment="start"
        contentContainerStyle={styles.row}
      >
        {children}
      </ScrollView>
    </View>
  );
}

export const SHELF_GAP = 12;

const styles = StyleSheet.create({
  root: {
    marginTop: 26,
  },
  header: {
    alignItems: "flex-end",
    flexDirection: "row",
    justifyContent: "space-between",
    marginBottom: 8,
    paddingLeft: PAGE_INSET + 4,
    paddingRight: PAGE_INSET - 4,
  },
  headerTexts: {
    flex: 1,
    minWidth: 0,
  },
  title: {
    ...type.title2,
  },
  subtitle: {
    ...type.subheadline,
  },
  seeAll: {
    alignItems: "center",
    flexDirection: "row",
    gap: 2,
    minHeight: MIN_TOUCH,
    paddingHorizontal: 8,
  },
  seeAllLabel: {
    ...type.body,
  },
  row: {
    gap: SHELF_GAP,
    paddingHorizontal: PAGE_INSET + 4,
  },
});
