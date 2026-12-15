import { Children, Fragment, ReactNode, isValidElement } from "react";
import { StyleProp, StyleSheet, View, ViewStyle } from "react-native";
import { Text } from "../fonts/Text";

import { useAppSettings } from "../../features/settings/SettingsContext";
import { PAGE_INSET, type } from "./typography";

type Props = {
  header?: string;
  footer?: ReactNode;
  children: ReactNode;
  /** Left inset of the hairline between rows (align with the row text). */
  separatorInset?: number;
  style?: StyleProp<ViewStyle>;
  testID?: string;
};

/** iOS "inset grouped" list section: a rounded card of rows with an optional header/footer. */
export function GroupedSection({ header, footer, children, separatorInset = PAGE_INSET, style, testID }: Props) {
  const { palette } = useAppSettings();
  const rows = Children.toArray(children).filter((child) => isValidElement(child));
  return (
    <View style={[styles.wrap, style]} testID={testID}>
      {header ? (
        <Text accessibilityRole="header" style={[styles.header, { color: palette.textSecondary }]}>
          {header}
        </Text>
      ) : null}
      {rows.length > 0 ? (
        <View style={[styles.card, { backgroundColor: palette.surfaceBackground }]}>
          {rows.map((row, index) => (
            <Fragment key={(isValidElement(row) && row.key) || index}>
              {index > 0 ? (
                <View style={[styles.separator, { marginLeft: separatorInset, backgroundColor: palette.separator }]} />
              ) : null}
              {row}
            </Fragment>
          ))}
        </View>
      ) : null}
      {footer ? (
        typeof footer === "string" ? (
          <Text style={[styles.footer, { color: palette.textSecondary }]}>{footer}</Text>
        ) : (
          <View style={styles.footerWrap}>{footer}</View>
        )
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    marginHorizontal: PAGE_INSET,
    marginTop: 22,
  },
  header: {
    ...type.footnote,
    paddingBottom: 7,
    paddingHorizontal: PAGE_INSET,
  },
  card: {
    borderRadius: 14,
    overflow: "hidden",
  },
  separator: {
    height: StyleSheet.hairlineWidth,
  },
  footer: {
    ...type.footnote,
    paddingHorizontal: PAGE_INSET,
    paddingTop: 7,
  },
  footerWrap: {
    paddingTop: 7,
  },
});
