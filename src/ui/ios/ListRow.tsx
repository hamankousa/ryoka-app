import { ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { Text } from "../fonts/Text";

import { useAppSettings } from "../../features/settings/SettingsContext";
import { IconifyIcon } from "../icons/IconifyIcon";
import { IconifyIconName } from "../icons/iconifyXml";
import { Tappable } from "./Tappable";
import { MIN_TOUCH, PAGE_INSET, type } from "./typography";

type Props = {
  title: string;
  subtitle?: string;
  value?: string;
  icon?: IconifyIconName;
  /** Fill of the rounded icon tile (Settings-app style). Omit for a plain tinted glyph. */
  iconBackground?: string;
  /** "chevron" for rows that navigate, "none" for actions, or any custom node (switch, badge). */
  accessory?: "chevron" | "none" | ReactNode;
  onPress?: () => void;
  destructive?: boolean;
  /** Tinted text, for action rows such as "新規作成". */
  tinted?: boolean;
  disabled?: boolean;
  testID?: string;
  accessibilityLabel?: string;
  subtitleLines?: number;
};

/** One row of a grouped list. Always at least 44pt tall; highlights on touch-down. */
export function ListRow({
  title,
  subtitle,
  value,
  icon,
  iconBackground,
  accessory = "none",
  onPress,
  destructive = false,
  tinted = false,
  disabled = false,
  testID,
  accessibilityLabel,
  subtitleLines = 2,
}: Props) {
  const { palette } = useAppSettings();
  const titleColor = destructive ? palette.danger : tinted ? palette.accent : palette.textPrimary;
  const content = (
    <View style={[styles.row, disabled && styles.disabled]}>
      {icon ? (
        iconBackground ? (
          <View style={[styles.iconTile, { backgroundColor: iconBackground }]}>
            <IconifyIcon name={icon} size={18} color="#FFFFFF" />
          </View>
        ) : (
          <View style={styles.iconPlain}>
            <IconifyIcon name={icon} size={22} color={destructive ? palette.danger : palette.accent} />
          </View>
        )
      ) : null}
      <View style={styles.texts}>
        <Text style={[styles.title, { color: titleColor }]} numberOfLines={2}>
          {title}
        </Text>
        {subtitle ? (
          <Text style={[styles.subtitle, { color: palette.textSecondary }]} numberOfLines={subtitleLines}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      {value ? (
        <Text style={[styles.value, { color: palette.textSecondary }]} numberOfLines={1}>
          {value}
        </Text>
      ) : null}
      {accessory === "chevron" ? (
        <IconifyIcon name="chevronRight" size={15} color={palette.textTertiary} />
      ) : accessory === "none" ? null : (
        accessory
      )}
    </View>
  );

  if (!onPress) {
    return (
      <View testID={testID} accessibilityLabel={accessibilityLabel}>
        {content}
      </View>
    );
  }
  return (
    <Tappable
      testID={testID}
      accessibilityLabel={accessibilityLabel ?? title}
      feedback="highlight"
      highlightColor={palette.pressedBackground}
      disabled={disabled}
      onPress={onPress}
    >
      {content}
    </Tappable>
  );
}

/** Left inset for separators when rows carry an icon. */
export const ICON_ROW_SEPARATOR_INSET = PAGE_INSET + 30 + 14;

const styles = StyleSheet.create({
  row: {
    alignItems: "center",
    flexDirection: "row",
    gap: 14,
    minHeight: MIN_TOUCH + 6,
    paddingHorizontal: PAGE_INSET,
    paddingVertical: 10,
  },
  disabled: {
    opacity: 0.4,
  },
  iconTile: {
    alignItems: "center",
    borderRadius: 8,
    height: 30,
    justifyContent: "center",
    width: 30,
  },
  iconPlain: {
    alignItems: "center",
    height: 30,
    justifyContent: "center",
    width: 30,
  },
  texts: {
    flex: 1,
    gap: 2,
    minWidth: 0,
  },
  title: {
    ...type.body,
  },
  subtitle: {
    ...type.footnote,
  },
  value: {
    ...type.body,
    flexShrink: 0,
    maxWidth: "50%",
  },
});
