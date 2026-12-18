import * as ExpoRouter from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import { Text, TextInput } from "../../src/ui/fonts/Text";

import { Playlist } from "../../src/domain/playlist";
import { playlistRepository } from "../../src/features/playlists/playlistRepository";
import { decodePlaylistFromYaml } from "../../src/features/playlists/playlistShareCodec";
import { usePlaylistRefresh } from "../../src/features/playlists/usePlaylistRefresh";
import { useAppSettings } from "../../src/features/settings/SettingsContext";
import { IconifyIcon } from "../../src/ui/icons/IconifyIcon";
import { ActionSheet } from "../../src/ui/ios/ActionSheet";
import { GroupedSection } from "../../src/ui/ios/GroupedSection";
import { ICON_ROW_SEPARATOR_INSET, ListRow } from "../../src/ui/ios/ListRow";
import { HeaderButton, Screen } from "../../src/ui/ios/Screen";
import { Tappable } from "../../src/ui/ios/Tappable";
import { MIN_TOUCH, PAGE_INSET, type } from "../../src/ui/ios/typography";
import { LoadingPulse } from "../../src/ui/loading/LoadingPulse";
import { useSingleFlight } from "../../src/ui/hooks/useSingleFlight";

/** Reads the router lazily so the screen still renders in tests that mock expo-router. */
function navigate(href: string) {
  (ExpoRouter as { router?: typeof ExpoRouter.router }).router?.push(href as never);
}

/** After making a playlist, taps within this time do not make another (a double tap). */
const CREATE_AGAIN_AFTER_MS = 1000;

export default function PlaylistsScreen() {
  const { palette } = useAppSettings();
  const [playlists, setPlaylists] = useState<Playlist[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [newName, setNewName] = useState("");
  const [importOpen, setImportOpen] = useState(false);
  const [importText, setImportText] = useState("");
  const [editing, setEditing] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Playlist | null>(null);
  // a quick double tap must not make (or import) the playlist twice
  const saving = useSingleFlight();

  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // Read again each time the screen comes back into view and after any playlist change,
  // so counts and new playlists made elsewhere show up (only the first read shows "読み込み中").
  const refresh = useCallback(async () => {
    try {
      const next = await playlistRepository.listPlaylists();
      if (!mountedRef.current) {
        return;
      }
      setPlaylists(next);
      setLoadError(null);
    } catch (error) {
      if (!mountedRef.current) {
        return;
      }
      setLoadError(error instanceof Error ? error.message : "プレイリストの読み込みに失敗しました。");
    } finally {
      if (mountedRef.current) {
        setIsLoading(false);
      }
    }
  }, []);
  usePlaylistRefresh(() => void refresh());

  // The second tap of a quick double tap can arrive just after the first has made the playlist
  // and emptied the name box; it would then make a second one named 「新しいプレイリスト」.
  const lastCreatedAtRef = useRef(0);
  const createPlaylist = () => {
    if (Date.now() - lastCreatedAtRef.current < CREATE_AGAIN_AFTER_MS) {
      return Promise.resolve();
    }
    return saving.run(async () => {
      try {
        const name = newName.trim().length > 0 ? newName : "新しいプレイリスト";
        await playlistRepository.createPlaylist(name);
        lastCreatedAtRef.current = Date.now();
        setNewName("");
        setMessage(`プレイリスト「${name.trim()}」を作りました。`);
        setErrorMessage(null);
        await refresh();
      } catch (error) {
        setErrorMessage(error instanceof Error ? error.message : "作成に失敗しました。");
      }
    });
  };

  const deletePlaylist = (playlistId: string) => saving.run(async () => {
    try {
      await playlistRepository.deletePlaylist(playlistId);
      setMessage("プレイリストを削除しました。");
      setErrorMessage(null);
      await refresh();
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "削除に失敗しました。");
    }
  });

  const importYaml = () => saving.run(async () => {
    try {
      const decoded = decodePlaylistFromYaml(importText);
      // one save for the whole playlist: a failure leaves nothing half made
      const created = await playlistRepository.importPlaylist(decoded.name, decoded.songIds);
      setImportText("");
      setImportOpen(false);
      setMessage(`プレイリスト「${created.name}」を取り込みました。`);
      setErrorMessage(null);
      await refresh();
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "取り込みに失敗しました。");
    }
  });

  return (
    <Screen
      title="プレイリスト"
      subtitle="好きな曲をまとめて、順番に再生できます"
      showBack
      headerRight={
        playlists.length > 0 ? (
          <HeaderButton
            testID="playlist-edit-toggle"
            label={editing ? "完了" : "編集"}
            accessibilityLabel={editing ? "編集を終える" : "プレイリストを編集"}
            onPress={() => setEditing((value) => !value)}
          />
        ) : null
      }
    >
      {isLoading ? (
        <LoadingPulse
          label="プレイリストを読み込み中..."
          accentColor={palette.accent}
          textColor={palette.textPrimary}
          hintColor={palette.textSecondary}
        />
      ) : null}
      {errorMessage ?? loadError ? (
        <Text style={[styles.message, { color: palette.danger }]} accessibilityLiveRegion="polite">
          {errorMessage ?? loadError}
        </Text>
      ) : null}
      {message && !errorMessage && !loadError ? (
        <Text style={[styles.message, { color: palette.textSecondary }]} accessibilityLiveRegion="polite">
          {message}
        </Text>
      ) : null}

      {!isLoading ? (
        playlists.length > 0 ? (
          <GroupedSection
            header="マイプレイリスト"
            footer={editing ? "「削除」を押すと確認が出ます。" : "右上の「編集」から削除できます。"}
            separatorInset={ICON_ROW_SEPARATOR_INSET}
          >
            {playlists.map((playlist) => (
              <ListRow
                key={playlist.id}
                testID={`playlist-open-${playlist.id}`}
                title={playlist.name}
                subtitle={`${playlist.items.length}曲`}
                icon="playlist"
                iconBackground={palette.accent}
                accessory={
                  editing ? (
                    <Tappable
                      testID={`playlist-delete-${playlist.id}`}
                      accessibilityLabel={`${playlist.name}を削除`}
                      style={styles.inlineButton}
                      onPress={() => setDeleteTarget(playlist)}
                    >
                      <Text style={[styles.inlineButtonLabel, { color: palette.danger }]}>削除</Text>
                    </Tappable>
                  ) : (
                    "chevron"
                  )
                }
                onPress={() => navigate(`/playlist/${playlist.id}`)}
              />
            ))}
          </GroupedSection>
        ) : (
          <View style={styles.empty}>
            <IconifyIcon name="playlist" size={40} color={palette.textTertiary} />
            <Text style={[styles.emptyTitle, { color: palette.textPrimary }]}>まだプレイリストがありません</Text>
            <Text style={[styles.emptyBody, { color: palette.textSecondary }]}>
              下で名前を付けて作ってから、「一覧」や「検索」で曲の「…」→「プレイリストに追加」で曲を入れられます。
            </Text>
          </View>
        )
      ) : null}

      <GroupedSection header="新しいプレイリスト">
        <View style={styles.inputRow}>
          <TextInput
            testID="playlist-create-name-input"
            value={newName}
            onChangeText={setNewName}
            placeholder="名前（例: 応援練習用）"
            placeholderTextColor={palette.textTertiary}
            returnKeyType="done"
            onSubmitEditing={() => void createPlaylist()}
            accessibilityLabel="新しいプレイリストの名前"
            style={[styles.input, { color: palette.textPrimary }]}
          />
        </View>
        <ListRow
          testID="playlist-create-submit"
          title="作成"
          icon="plus"
          tinted
          disabled={saving.busy}
          onPress={() => void createPlaylist()}
        />
      </GroupedSection>

      <GroupedSection
        header="もらったプレイリストを取り込む"
        footer="ほかの人が「共有」で送ってくれた文字を、そのまま貼り付けてください。"
      >
        <ListRow
          testID="playlist-import-open"
          title={importOpen ? "取り込みをやめる" : "共有された文字から取り込む"}
          icon={importOpen ? "close" : "importDoc"}
          tinted
          onPress={() => {
            setImportOpen((value) => !value);
            setErrorMessage(null);
          }}
        />
        {importOpen ? (
          <View style={styles.inputRow}>
            <TextInput
              testID="playlist-import-input"
              value={importText}
              onChangeText={setImportText}
              multiline
              autoCapitalize="none"
              autoCorrect={false}
              textAlignVertical="top"
              placeholder={"schema: ryoka-playlist/v1\nname: …"}
              placeholderTextColor={palette.textTertiary}
              accessibilityLabel="共有された文字"
              style={[styles.multiline, { color: palette.textPrimary }]}
            />
          </View>
        ) : null}
        {importOpen ? (
          <ListRow
            testID="playlist-import-submit"
            title="取り込む"
            icon="check"
            tinted
            disabled={importText.trim().length === 0 || saving.busy}
            onPress={() => void importYaml()}
          />
        ) : null}
      </GroupedSection>

      <ActionSheet
        visible={deleteTarget !== null}
        onClose={() => setDeleteTarget(null)}
        testID="playlist-delete-sheet"
        title={deleteTarget ? `「${deleteTarget.name}」を削除しますか？` : undefined}
        subtitle="プレイリストだけが消えます。曲やダウンロードはそのまま残ります。"
        groups={[
          [
            {
              key: "delete",
              label: "プレイリストを削除",
              icon: "delete",
              destructive: true,
              testID: "playlist-delete-confirm",
              onPress: () => {
                if (deleteTarget) {
                  void deletePlaylist(deleteTarget.id);
                }
              },
            },
          ],
        ]}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  message: {
    ...type.subheadline,
    marginHorizontal: PAGE_INSET + 4,
    marginTop: 12,
  },
  inputRow: {
    justifyContent: "center",
    minHeight: MIN_TOUCH + 6,
    paddingHorizontal: PAGE_INSET,
  },
  input: {
    ...type.body,
    minHeight: MIN_TOUCH + 6,
    outlineStyle: "none",
  } as never,
  multiline: {
    ...type.callout,
    minHeight: 140,
    outlineStyle: "none",
    paddingVertical: 12,
  } as never,
  inlineButton: {
    alignItems: "center",
    justifyContent: "center",
    marginRight: -8,
    minHeight: MIN_TOUCH,
    minWidth: MIN_TOUCH + 12,
    paddingHorizontal: 8,
  },
  inlineButtonLabel: {
    ...type.body,
    fontWeight: "600",
  },
  empty: {
    alignItems: "center",
    gap: 8,
    paddingHorizontal: PAGE_INSET * 2,
    paddingTop: 28,
  },
  emptyTitle: {
    ...type.headline,
    textAlign: "center",
  },
  emptyBody: {
    ...type.subheadline,
    textAlign: "center",
  },
});
