import { useEffect, useMemo, useState } from "react";

import { audioEngine, PlaybackSnapshot } from "../../features/player/audioEngine";
import {
  cycleLoopModeGlobal,
  getGlobalPlayerState,
  nextGlobal,
  playPauseGlobal,
  playQueueIndexGlobal,
  playSongWithQueue,
  prevGlobal,
  selectSourceGlobal,
  subscribeGlobalPlayer,
  toggleShuffleGlobal,
} from "../../features/player/globalPlayer";
import { useAppSettings } from "../../features/settings/SettingsContext";
import { MidiTimbre } from "../../features/player/webMidiEngine";
import { upcomingQueue } from "../../domain/queue";
import { getAvailableAudioSources } from "../../domain/manifest";
import { recentlyPlayedRepository } from "../../features/history/recentlyPlayed";
import { useSongLibraryState } from "../../features/songs/useSongLibraryState";
import { useUsableOfflineFiles } from "../../features/download/useUsableOfflineFiles";
import { resolveScorePages, resolveScoreSource } from "../../features/score/resolveScoreSource";
import { escapeHtmlText } from "../../features/lyrics/sanitizeLyricsInlineHtml";
import { useLyricsHtml } from "../../features/lyrics/useLyricsHtml";
import { describePlaybackError } from "../../domain/playbackError";
import { SongActionSheet } from "../songs/SongActionSheet";
import { MiniPlayer } from "./MiniPlayer";

type Props = {
  liquidGlassEnabled?: boolean;
  midiGuideLookAheadSec?: number;
};

export function GlobalMiniPlayer({ liquidGlassEnabled = false, midiGuideLookAheadSec = 5 }: Props) {
  const { palette, resolvedTheme, settings, setNoteNaming } = useAppSettings();
  const [playbackSnapshot, setPlaybackSnapshot] = useState<PlaybackSnapshot>(audioEngine.getSnapshot());
  const [playerState, setPlayerState] = useState(getGlobalPlayerState());
  const [isExpanded, setIsExpanded] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const library = useSongLibraryState();
  const currentSongId = playerState.currentSong?.id;

  // "最近再生した曲": remember each song once it becomes the current one.
  useEffect(() => {
    if (currentSongId) {
      void recentlyPlayedRepository.record(currentSongId);
    }
  }, [currentSongId]);

  const upNext = useMemo(
    () =>
      upcomingQueue(playerState.queue ?? [], playerState.queueIndex ?? -1, {
        wrap: playerState.loopMode === "playlist",
      }).map(({ item, index }) => ({ song: item, index })),
    [playerState.loopMode, playerState.queue, playerState.queueIndex],
  );

  useEffect(() => {
    return audioEngine.subscribe((snapshot) => {
      setPlaybackSnapshot(snapshot);
    });
  }, []);

  useEffect(() => {
    return subscribeGlobalPlayer((snapshot) => {
      setPlayerState(snapshot);
    });
  }, []);

  const currentCreditsText = useMemo(
    () =>
      playerState.currentSong?.credits && playerState.currentSong.credits.length > 0
        ? playerState.currentSong.credits.join(" / ")
        : "-",
    [playerState.currentSong],
  );

  // Lyrics for the sheet: the downloaded copy when there is one (so they show offline), else online.
  const currentOfflineEntry = currentSongId ? library.offlineEntries[currentSongId] : undefined;
  const hasOfflineEntry = Boolean(currentOfflineEntry);
  // Only ever this song's lyrics: while the next song's lyrics load, the sheet says "loading" instead
  // of keeping the previous song's. hasOfflineEntry: read again from the saved copy once downloaded.
  const lyrics = useLyricsHtml(playerState.currentSong, hasOfflineEntry);
  const lyricsHtml =
    lyrics.status === "ready" ? lyrics.html : lyrics.status === "error" ? `<p>${escapeHtmlText(lyrics.message)}</p>` : "";

  // Score for the 歌詞｜楽譜 switch: page images (the saved ones once downloaded). The PDF is only
  // for a downloaded song without page images, and only iOS can show it. Saved files count only
  // when they are really on the phone.
  const usableFiles = useUsableOfflineFiles(currentSongId, currentOfflineEntry?.downloadedAt);
  const scorePages = useMemo(
    () =>
      playerState.currentSong
        ? resolveScorePages(
            playerState.currentSong,
            usableFiles ? { songId: usableFiles.songId, scoreImagePaths: usableFiles.scoreImagePaths } : null,
          )
        : [],
    [usableFiles, playerState.currentSong],
  );
  const scoreOfflinePdf =
    playerState.currentSong && usableFiles?.scorePath && scorePages.length === 0
      ? resolveScoreSource(playerState.currentSong, {
          songId: playerState.currentSong.id,
          scorePath: usableFiles.scorePath,
        })
      : undefined;

  // Nothing loaded yet: keep the bottom of the screen free (no empty "未選択" bar).
  if (!playerState.currentSong) {
    return null;
  }

  const currentSong = playerState.currentSong;

  return (
    <>
      <MiniPlayer
        songId={playerState.currentSong.id}
        title={playerState.currentSong?.title}
        sourceLabel={playerState.sourceLabel}
        loopMode={playerState.loopMode}
        shuffleEnabled={playerState.shuffleEnabled}
        isPlaying={playbackSnapshot.isPlaying}
        positionSec={playbackSnapshot.positionSec}
        durationSec={playbackSnapshot.durationSec}
        midiNotes={playbackSnapshot.midiNotes}
        midiHarmony={playbackSnapshot.midiHarmony}
        subscribeMidiPosition={audioEngine.subscribePosition}
        tempoRate={playbackSnapshot.tempoRate}
        timbre={playbackSnapshot.timbre}
        octaveShift={playbackSnapshot.octaveShift}
        loopEnabled={playbackSnapshot.loopEnabled}
        canSeek={playbackSnapshot.canSeek}
        canLoop={playbackSnapshot.canLoop}
        canControlTempo={playbackSnapshot.canControlTempo}
        canControlTimbre={playbackSnapshot.canControlTimbre}
        canControlOctave={playbackSnapshot.canControlOctave}
        isExpanded={isExpanded}
        liquidGlassEnabled={liquidGlassEnabled}
        midiGuideLookAheadSec={midiGuideLookAheadSec}
        palette={palette}
        resolvedTheme={resolvedTheme}
        onExpand={() => setIsExpanded(true)}
        onCollapse={() => setIsExpanded(false)}
        onPlayPause={() => {
          void playPauseGlobal();
        }}
        onSeek={(seconds) => {
          void audioEngine.seek(seconds);
        }}
        onTempoChange={(rate) => {
          void audioEngine.setTempo(rate);
        }}
        onTimbreChange={(timbre: MidiTimbre) => {
          void audioEngine.setTimbre(timbre);
        }}
        onOctaveShiftChange={(shift) => {
          void audioEngine.setOctaveShift(shift);
        }}
        onLoopToggle={(enabled) => {
          void audioEngine.setLoopEnabled(enabled);
        }}
        onCycleLoopMode={() => {
          cycleLoopModeGlobal();
        }}
        onToggleShuffle={() => {
          toggleShuffleGlobal();
        }}
        onPrev={() => {
          void prevGlobal();
        }}
        onNext={() => {
          void nextGlobal();
        }}
        yearLabel={playerState.currentSong?.yearLabel}
        creditsText={currentCreditsText}
        errorMessage={describePlaybackError(playbackSnapshot.error, playbackSnapshot.uri)}
        noticeMessage={playerState.notice}
        lyricsHtml={lyricsHtml}
        scorePages={scorePages}
        scoreOfflinePdf={scoreOfflinePdf}
        onSelectSource={(source) => {
          void selectSourceGlobal(source);
        }}
        availableSources={playerState.currentSong ? getAvailableAudioSources(playerState.currentSong) : undefined}
        transcribedConfidence={playerState.currentSong?.audio.transcribedConfidence}
        drumMode={playbackSnapshot.drumMode}
        hasDrums={playbackSnapshot.hasDrums}
        canControlDrums={playbackSnapshot.canControlDrums}
        chordsEnabled={playbackSnapshot.chordsEnabled}
        onChordsEnabledChange={(enabled) => {
          void audioEngine.setChordsEnabled(enabled);
        }}
        chordVoice={playbackSnapshot.chordVoice}
        onChordVoiceChange={(voice) => {
          void audioEngine.setChordVoice(voice);
        }}
        noteNaming={settings.noteNaming}
        onNoteNamingChange={setNoteNaming}
        onDrumModeChange={(mode) => {
          void audioEngine.setDrumMode(mode);
        }}
        queue={upNext}
        onPlayQueueIndex={(index) => {
          void playQueueIndexGlobal(index);
        }}
        onMore={() => setMenuOpen(true)}
      />
      <SongActionSheet
        song={menuOpen ? currentSong : null}
        onClose={() => setMenuOpen(false)}
        downloadState={library.getDownloadState(currentSong)}
        onNavigate={() => setIsExpanded(false)}
        onPlay={(song, source) => {
          const queue = playerState.queue && playerState.queue.length > 0 ? playerState.queue : [song];
          void playSongWithQueue(queue, song, source, false);
        }}
      />
    </>
  );
}
