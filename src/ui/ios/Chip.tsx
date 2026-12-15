import { StyleSheet, View } from "react-native";
import { Text } from "../fonts/Text";

import { useAppSettings } from "../../features/settings/SettingsContext";
import { Tappable } from "./Tappable";
import { MIN_TOUCH, type } from "./typography";

type Props = {
  label: string;
  selected?: boolean;
  onPress: () => void;
  testID?: string;
  accessibilityLabel?: string;
};

/** Filter capsule. The pill is 34pt tall; the touch area around it is the full 44pt. */
export function Chip({ label, selected = false, onPress, testID, accessibilityLabel }: Props) {
  const { palette } = useAppSettings();
  return (
    <Tappable
      testID={testID}
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ selected }}
      feedback="scale"
      style={styles.touch}
      onPress={onPress}
    >
      <View style={[styles.pill, { backgroundColor: selected ? palette.textPrimary : palette.surfaceStrong }]}>
        <Text
          numberOfLines={1}
          style={[styles.label, { color: selected ? palette.screenBackground : palette.textPrimary }]}
        >
          {label}
        </Text>
      </View>
    </Tappable>
  );
}

const styles = StyleSheet.create({
  touch: {
    justifyContent: "center",
    minHeight: MIN_TOUCH,
    minWidth: MIN_TOUCH,
  },
  pill: {
    alignItems: "center",
    borderRadius: 17,
    height: 34,
    justifyContent: "center",
    paddingHorizontal: 14,
  },
  label: {
    ...type.subheadline,
    fontWeight: "600",
  },
});
