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
import { recentlyPlayedRepository } from "../../features/history/recentlyPlayed";
import { useSongLibraryState } from "../../features/songs/useSongLibraryState";
import { downloadService } from "../../features/download/downloadService";
import { resolveScoreSource } from "../../features/score/resolveScoreSource";
import { SongActionSheet } from "../songs/SongActionSheet";
import { MiniPlayer } from "./MiniPlayer";

type Props = {
  liquidGlassEnabled?: boolean;
  midiGuideLookAheadSec?: number;
};

export function GlobalMiniPlayer({ liquidGlassEnabled = false, midiGuideLookAheadSec = 5 }: Props) {
  const { palette, resolvedTheme } = useAppSettings();
  const [playbackSnapshot, setPlaybackSnapshot] = useState<PlaybackSnapshot>(audioEngine.getSnapshot());
  const [playerState, setPlayerState] = useState(getGlobalPlayerState());
  const [isExpanded, setIsExpanded] = useState(false);
  const [lyricsHtml, setLyricsHtml] = useState<string>("");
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

  useEffect(() => {
    let mounted = true;
    async function run() {
      const song = playerState.currentSong;
      if (!song) {
        setLyricsHtml("");
        return;
      }
      try {
        const response = await fetch(song.lyrics.htmlUrl);
        const html = await response.text();
        if (mounted) {
          setLyricsHtml(html);
        }
      } catch {
        if (mounted) {
          setLyricsHtml("<p>歌詞の読み込みに失敗しました。</p>");
        }
      }
    }
    void run();
    return () => {
      mounted = false;
    };
  }, [playerState.currentSong]);

  // Score for the 歌詞｜楽譜 switch: page images, or the downloaded PDF when there is one.
  const [scoreOfflinePdf, setScoreOfflinePdf] = useState<string | undefined>(undefined);
  useEffect(() => {
    let mounted = true;
    const song = playerState.currentSong;
    setScoreOfflinePdf(undefined);
    if (song) {
      downloadService
        .getOfflineEntry(song.id)
        .then((entry) => {
          if (mounted && entry?.files.scorePath) {
            setScoreOfflinePdf(resolveScoreSource(song, { songId: song.id, scorePath: entry.files.scorePath }));
          }
        })
        .catch(() => {});
    }
    return () => {
      mounted = false;
    };
  }, [playerState.currentSong]);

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
        lyricsHtml={lyricsHtml}
        scorePages={playerState.currentSong.score?.imageUrls}
        scoreOfflinePdf={scoreOfflinePdf}
        onSelectSource={(source) => {
          void selectSourceGlobal(source);
        }}
        drumMode={playbackSnapshot.drumMode}
        hasDrums={playbackSnapshot.hasDrums}
        canControlDrums={playbackSnapshot.canControlDrums}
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
