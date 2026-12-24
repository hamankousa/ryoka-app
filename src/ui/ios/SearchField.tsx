import { ComponentRef, useRef } from "react";
import { StyleSheet, TextInput as RNTextInput, View } from "react-native";
import { TextInput } from "../fonts/Text";

import { useAppSettings } from "../../features/settings/SettingsContext";
import { IconifyIcon } from "../icons/IconifyIcon";
import { Tappable } from "./Tappable";
import { MIN_TOUCH, type } from "./typography";

type Props = {
  value: string;
  onChangeText: (text: string) => void;
  placeholder?: string;
  testID?: string;
  autoFocus?: boolean;
};

/** iOS search field. Text is 17pt so mobile Safari does not zoom the page on focus. */
export function SearchField({ value, onChangeText, placeholder = "検索", testID, autoFocus }: Props) {
  const { palette } = useAppSettings();
  const inputRef = useRef<ComponentRef<typeof RNTextInput>>(null);
  return (
    <View style={[styles.field, { backgroundColor: palette.surfaceStrong }]}>
      <IconifyIcon name="tabSearch" size={18} color={palette.textSecondary} />
      <TextInput
        ref={inputRef}
        testID={testID}
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={palette.textSecondary}
        autoFocus={autoFocus}
        autoCorrect={false}
        autoCapitalize="none"
        clearButtonMode="never"
        returnKeyType="search"
        enterKeyHint="search"
        accessibilityLabel={placeholder}
        style={[styles.input, { color: palette.textPrimary }]}
      />
      {value.length > 0 ? (
        <Tappable
          accessibilityLabel="検索語を消す"
          style={styles.clear}
          onPress={() => {
            onChangeText("");
            inputRef.current?.focus();
          }}
        >
          <IconifyIcon name="cancel" size={18} color={palette.textTertiary} />
        </Tappable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  field: {
    alignItems: "center",
    borderRadius: 12,
    flexDirection: "row",
    gap: 6,
    height: MIN_TOUCH,
    paddingLeft: 10,
  },
  input: {
    ...type.body,
    flex: 1,
    // on the web an input has a minimum width, which squeezed the icon next to it
    minWidth: 0,
    height: MIN_TOUCH,
    // remove the web focus ring; the field itself is the affordance
    outlineStyle: "none",
    paddingVertical: 0,
  } as never,
  clear: {
    alignItems: "center",
    height: MIN_TOUCH,
    justifyContent: "center",
    width: MIN_TOUCH,
  },
});
