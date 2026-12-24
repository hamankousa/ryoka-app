import Constants from "expo-constants";
import * as ExpoRouter from "expo-router";
import { useEffect, useState } from "react";
import { Linking, StyleSheet, Switch, View } from "react-native";
import { Text } from "../../src/ui/fonts/Text";

import {
  APP_THEME_MODES,
  AppThemeMode,
  MIDI_GUIDE_LOOKAHEAD_OPTIONS,
  MidiGuideLookAheadSec,
} from "../../src/domain/appSettings";
import { useAppSettings } from "../../src/features/settings/SettingsContext";
import { loadSongs } from "../../src/features/songs/loadSongs";
import { createManifestRepository } from "../../src/infra/manifestRepository";
import { APP_FONT_DESCRIPTIONS, APP_FONT_KEYS, APP_FONT_LABELS } from "../../src/domain/appFonts";
import { NOTE_NAMINGS, NOTE_NAMING_LABELS, NoteNaming } from "../../src/domain/noteNames";
import { TEXT_SIZES, TEXT_SIZE_LABELS, TextSize } from "../../src/domain/textScale";
import { ActionSheet } from "../../src/ui/ios/ActionSheet";
import { GroupedSection } from "../../src/ui/ios/GroupedSection";
import { ListRow } from "../../src/ui/ios/ListRow";
import { Screen } from "../../src/ui/ios/Screen";
import { SegmentedControl } from "../../src/ui/ios/SegmentedControl";
import { PAGE_INSET, type } from "../../src/ui/ios/typography";
import { LoadingPulse } from "../../src/ui/loading/LoadingPulse";

const manifestRepository = createManifestRepository({});

const THEME_MODE_LABEL: Record<AppThemeMode, string> = {
  // Short label so all three fit one segmented control on a 375pt-wide phone (iOS uses 自動 too).
  system: "自動",
  light: "ライト",
  dark: "ダーク",
};

const REPOSITORIES = [
  { name: "ryoka-app", subtitle: "アプリ本体のプログラム", url: "https://github.com/hamankousa/ryoka-app" },
  {
    name: "ryoka-content",
    subtitle: "曲のデータ（音源・歌詞・楽譜）",
    url: "https://github.com/hamankousa/ryoka-content",
  },
] as const;

const TECH_SPECS = [
  { label: "アーキテクチャ", value: "Expo Router + Domain/Feature/Infra/UI 分割" },
  { label: "対象", value: "iOS / Android / Web" },
  { label: "主要技術", value: "Expo SDK 58, React Native, TypeScript" },
  { label: "歌の再生", value: "expo-audio（画面を消しても再生を続けます）" },
  {
    label: "ピアノの再生",
    value: "Web 版: Web Audio で MIDI を鳴らす / Android 版: 端末内蔵の MIDI 音源",
  },
  { label: "データ配信", value: "ryoka-content" },
] as const;

const appExtra = (Constants.expoConfig?.extra ?? {}) as { appUpdatedAt?: string };
const APP_VERSION = Constants.expoConfig?.version ?? "-";
const APP_UPDATED_AT = appExtra.appUpdatedAt ?? null;

type ContentInfo = { version: string; updatedAt: string | null };

function latestDate(values: string[]) {
  let latestTime: number | null = null;
  let latestValue: string | null = null;
  for (const value of values) {
    const time = new Date(value).getTime();
    if (Number.isNaN(time)) {
      continue;
    }
    if (latestTime === null || time > latestTime) {
      latestTime = time;
      latestValue = value;
    }
  }
  return latestValue;
}

function formatDate(value: string | null) {
  if (!value) {
    return "-";
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return value;
  }
  return new Intl.DateTimeFormat("ja-JP", { year: "numeric", month: "long", day: "numeric" }).format(date);
}

function navigate(href: string) {
  const router = (ExpoRouter as { router?: typeof ExpoRouter.router }).router;
  router?.push(href as never);
}

export default function SettingsScreen() {
  const {
    settings,
    palette,
    loaded,
    setLiquidGlassEnabled,
    setMidiGuideLookAheadSec,
    setNoteNaming,
    setThemeMode,
    setAppFont,
    setLyricsFont,
    setTextSize,
  } = useAppSettings();
  const [fontPicker, setFontPicker] = useState<"app" | "lyrics" | null>(null);
  const [contentInfo, setContentInfo] = useState<ContentInfo | null>(null);

  useEffect(() => {
    let mounted = true;
    loadSongs(manifestRepository)
      .then((result) => {
        if (mounted) {
          // the data's version is the date it was last published, so it counts as an update too
          setContentInfo({
            version: result.version,
            updatedAt: latestDate([result.version, ...result.songs.map((song) => song.updatedAt)]),
          });
        }
      })
      .catch(() => {
        if (mounted) {
          setContentInfo({ version: "-", updatedAt: null });
        }
      });
    return () => {
      mounted = false;
    };
  }, []);

  if (!loaded) {
    return (
      <Screen title="設定" showBack>
        <View style={styles.loading}>
          <LoadingPulse
            label="設定を読み込み中..."
            accentColor={palette.accent}
            textColor={palette.textPrimary}
            hintColor={palette.textSecondary}
          />
        </View>
      </Screen>
    );
  }

  const switchColors = { false: palette.surfaceStrong, true: palette.success ?? palette.accent };
  const pending = "確認中…";

  return (
    <Screen title="設定" showBack>
      <GroupedSection
        header="表示"
        footer="「自動」にすると、スマホの設定に合わせて明るい表示と暗い表示が自動で切り替わります。"
      >
        <View style={styles.controlRow}>
          <Text style={[styles.controlLabel, { color: palette.textPrimary }]}>テーマ</Text>
          <SegmentedControl<AppThemeMode>
            accessibilityLabel="テーマ"
            value={settings.themeMode}
            onChange={setThemeMode}
            options={APP_THEME_MODES.map((mode) => ({
              value: mode,
              label: THEME_MODE_LABEL[mode],
              testID: `settings-theme-${mode}`,
            }))}
          />
        </View>
      </GroupedSection>

      <GroupedSection footer="画面下の再生バーを、うしろが透けて見えるガラスのような見た目にします。">
        <ListRow
          title="すりガラス表示"
          testID="settings-liquid-glass-row"
          onPress={() => setLiquidGlassEnabled(!settings.liquidGlassEnabled)}
          accessory={
            <Switch
              testID="settings-liquid-glass-switch"
              accessibilityLabel="すりガラス表示"
              value={settings.liquidGlassEnabled}
              onValueChange={setLiquidGlassEnabled}
              trackColor={switchColors}
            />
          }
        />
      </GroupedSection>

      <GroupedSection
        header="文字"
        footer="「自動」は、スマホのアプリでは標準の大きさ、パソコンなどのブラウザでは少し小さめにします。文字の種類は、アプリに入っているものから選べます。「端末の標準」は、iPhone ではヒラギノ、Windows ではメイリオ UI など、その端末の文字を使います。"
      >
        <View style={styles.controlRow}>
          <Text style={[styles.controlLabel, { color: palette.textPrimary }]}>文字の大きさ</Text>
          <SegmentedControl<TextSize>
            accessibilityLabel="文字の大きさ"
            value={settings.textSize}
            onChange={setTextSize}
            options={TEXT_SIZES.map((size) => ({
              value: size,
              label: TEXT_SIZE_LABELS[size],
              testID: `settings-text-size-${size}`,
            }))}
          />
        </View>
        <ListRow
          testID="settings-app-font"
          title="アプリの文字"
          value={APP_FONT_LABELS[settings.appFont]}
          onPress={() => setFontPicker("app")}
        />
        <ListRow
          testID="settings-lyrics-font"
          title="歌詞の文字"
          value={APP_FONT_LABELS[settings.lyricsFont]}
          onPress={() => setFontPicker("lyrics")}
        />
      </GroupedSection>

      <ActionSheet
        visible={fontPicker !== null}
        onClose={() => setFontPicker(null)}
        testID="settings-font-sheet"
        title={fontPicker === "lyrics" ? "歌詞の文字" : "アプリの文字"}
        cancelLabel="閉じる"
        groups={[
          APP_FONT_KEYS.map((font) => {
            const current = fontPicker === "lyrics" ? settings.lyricsFont : settings.appFont;
            return {
              key: font,
              label: APP_FONT_LABELS[font],
              detail: APP_FONT_DESCRIPTIONS[font],
              icon: current === font ? ("checkCircle" as const) : ("musicNote" as const),
              testID: `settings-font-option-${font}`,
              onPress: () => (fontPicker === "lyrics" ? setLyricsFont(font) : setAppFont(font)),
            };
          }),
        ]}
      />

      <GroupedSection
        header="再生"
        footer="ピアノで再生したときに出る音の高さの目安（MIDIガイド）を、何秒先まで表示するかを選びます。長いほど先まで見えます。「音の名前」は、プレイヤーの「音程」に出る音の名前の書き方です。"
      >
        <View style={styles.controlRow}>
          <Text style={[styles.controlLabel, { color: palette.textPrimary }]}>MIDIガイドの先読み</Text>
          <SegmentedControl<MidiGuideLookAheadSec>
            accessibilityLabel="MIDIガイドの先読み"
            value={settings.midiGuideLookAheadSec}
            onChange={setMidiGuideLookAheadSec}
            options={MIDI_GUIDE_LOOKAHEAD_OPTIONS.map((seconds) => ({
              value: seconds,
              label: `${seconds}秒`,
              testID: `settings-lookahead-${seconds}`,
            }))}
          />
        </View>
        <View style={styles.controlRow}>
          <Text style={[styles.controlLabel, { color: palette.textPrimary }]}>音の名前</Text>
          <SegmentedControl<NoteNaming>
            accessibilityLabel="音の名前"
            value={settings.noteNaming}
            onChange={setNoteNaming}
            options={NOTE_NAMINGS.map((naming) => ({
              value: naming,
              label: NOTE_NAMING_LABELS[naming],
              testID: `settings-note-naming-${naming}`,
            }))}
          />
        </View>
      </GroupedSection>

      <GroupedSection
        header="このアプリについて"
        footer="設定はこの端末に保存され、次に開いたときもそのまま使われます。"
      >
        <ListRow title="バージョン" value={APP_VERSION} testID="settings-app-version" />
        <ListRow title="アプリの更新日" value={formatDate(APP_UPDATED_AT)} />
        <ListRow
          title="曲データの版"
          value={contentInfo ? contentInfo.version : pending}
          testID="settings-content-version"
        />
        <ListRow title="曲データの更新日" value={contentInfo ? formatDate(contentInfo.updatedAt) : pending} />
      </GroupedSection>

      <GroupedSection header="ソースコード（GitHub）" footer="押すとブラウザで開きます。">
        {REPOSITORIES.map((repo) => (
          <ListRow
            key={repo.name}
            title={repo.name}
            subtitle={repo.subtitle}
            accessory="chevron"
            accessibilityLabel={`${repo.name}をブラウザで開く`}
            testID={`settings-repo-${repo.name}`}
            onPress={() => {
              void Linking.openURL(repo.url).catch(() => {});
            }}
          />
        ))}
      </GroupedSection>

      <GroupedSection header="技術情報">
        {TECH_SPECS.map((spec) => (
          <ListRow key={spec.label} title={spec.label} subtitle={spec.value} />
        ))}
      </GroupedSection>

      <GroupedSection>
        <ListRow title="法務情報" accessory="chevron" testID="settings-legal" onPress={() => navigate("/legal")} />
      </GroupedSection>
    </Screen>
  );
}

const styles = StyleSheet.create({
  loading: {
    alignItems: "center",
    paddingTop: 48,
  },
  controlRow: {
    gap: 6,
    paddingBottom: 8,
    paddingHorizontal: PAGE_INSET,
    paddingTop: 12,
  },
  controlLabel: {
    ...type.body,
  },
});
